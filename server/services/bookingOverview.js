const Booking = require('../models/Booking');
const Expense = require('../models/Expense');

const money = (number) => Math.round((number + Number.EPSILON) * 100) / 100;
const outstanding = (total, paid) => ({ $max: [{ $subtract: [{ $ifNull: [total, 0] }, { $ifNull: [paid, 0] }] }, 0] });
const pendingTotals = [{ $match: { pending: { $gt: 0 } } }, { $group: { _id: null, total: { $sum: '$pending' }, count: { $sum: 1 } } }];
const pendingTop = (fields) => [{ $match: { pending: { $gt: 0 } } }, { $sort: { pending: -1, _id: 1 } }, { $limit: 1 }, { $project: fields }];
const summarize = (facet) => ({ total: money(facet.totals[0]?.total || 0), count: facet.totals[0]?.count || 0, top: facet.top });

// Match money.taxComponents with decimal arithmetic on stored paise
// amounts, keeping tax calculation inside the existing aggregation.
const inclusiveBase = (value) => ({ $round: [{ $divide: [{ $toDecimal: value }, { $toDecimal: '1.18' }] }, 2] });
const inclusiveTax = (value) => ({ $subtract: [{ $toDecimal: value }, inclusiveBase(value)] });
// Match taxComponents' CGST half-paise rounding, including negative margins.
const cgst = (tax) => ({ $divide: [{ $floor: { $add: [{ $multiply: [tax, 50] }, { $toDecimal: '0.5' }] } }, 100] });
const outputSums = { output: { $sum: { $toDouble: '$output' } }, outputCgst: { $sum: { $toDouble: '$outputCgst' } } };

async function bookingOverview({ now = new Date(), timeZone = 'UTC' } = {}) {
  // Only timezone names accepted by Intl reach the database expression.
  new Intl.DateTimeFormat('en', { timeZone }).format(now);
  const day = { $dateTrunc: { date: now, unit: 'day', timezone: timeZone } };
  const tomorrow = { $dateAdd: { startDate: day, unit: 'day', amount: 1, timezone: timeZone } };
  const month = (field) => ({ year: { $year: { date: field, timezone: timeZone } }, month: { $month: { date: field, timezone: timeZone } } });
  const [bookingRows, expenseRows] = await Promise.all([
    Booking.aggregate([
      { $project: { name: 1, clientName: 1, totalClientPayment: 1, clientPaidAmount: 1, date: 1, invoiceNumber: 1, paymentStatus: 1 } },
      { $set: { pending: outstanding('$totalClientPayment', '$clientPaidAmount') } },
      { $facet: {
        totals: pendingTotals,
        top: pendingTop({ clientName: 1, pending: 1 }),
        recent: [{ $sort: { date: -1, _id: -1 } }, { $limit: 6 }],
        months: [
          { $set: { output: inclusiveTax('$totalClientPayment') } },
          { $set: { outputCgst: cgst('$output') } },
          { $group: { _id: month('$date'), revenue: { $sum: '$totalClientPayment' }, ...outputSums } },
        ],
        upcoming: [{ $match: { $expr: { $gte: ['$date', day] } } }, { $count: 'count' }],
        today: [{ $match: { $expr: { $and: [{ $gte: ['$date', day] }, { $lt: ['$date', tomorrow] }] } } }, { $count: 'count' }],
        needsInvoice: [{ $match: { invoiceNumber: { $in: ['', null] }, clientPaidAmount: { $gt: 0 }, date: { $gte: new Date(+now - 30 * 86400000) } } }, { $count: 'count' }],
      } },
    ]),
    Expense.aggregate([
      { $project: { vendorName: 1, amount: 1, paidAmount: 1, bookingId: 1, date: 1, billDate: 1, inputGst: 1, inputCgst: 1, inputSgst: 1, inputIgst: 1 } },
      { $set: { pending: outstanding('$amount', '$paidAmount') } },
      { $facet: {
        totals: pendingTotals,
        top: pendingTop({ vendorName: 1, pending: 1 }),
        inputMonths: [{ $group: { _id: month({ $ifNull: ['$billDate', '$date'] }),
          input: { $sum: '$inputGst' }, inputCgst: { $sum: '$inputCgst' }, inputSgst: { $sum: '$inputSgst' }, inputIgst: { $sum: '$inputIgst' } } }],
        months: [
          // Collapse repeated costs before the indexed booking join. Grouping
          // by expense month also preserves the orphan-cost fallback rule.
          { $group: { _id: { bookingId: '$bookingId', period: month('$date') }, amount: { $sum: '$amount' }, vendorCost: { $sum: { $toDecimal: '$amount' } }, expenseDate: { $first: '$date' } } },
          { $lookup: { from: Booking.collection.name, localField: '_id.bookingId', foreignField: '_id', as: 'booking' } },
          { $set: { earnedDate: { $ifNull: [{ $arrayElemAt: ['$booking.date', 0] }, '$expenseDate'] } } },
          // Combine all bill months for each live booking before rounding
          // margin GST once. Orphans retain their own expense-month buckets.
          { $group: { _id: { bookingId: { $arrayElemAt: ['$booking._id', 0] }, period: month('$earnedDate') },
            amount: { $sum: '$amount' }, vendorCost: { $sum: '$vendorCost' },
            bookingValue: { $first: { $arrayElemAt: ['$booking.totalClientPayment', 0] } } } },
          // Replace the booking-value tax with margin tax. Compute each
          // inclusive split once; Input GST stays in its separate facet.
          { $set: { originalOutput: { $cond: [{ $ifNull: ['$_id.bookingId', false] }, inclusiveTax('$bookingValue'), 0] },
            marginOutput: { $cond: [{ $ifNull: ['$_id.bookingId', false] }, inclusiveTax({ $subtract: [{ $toDecimal: '$bookingValue' }, '$vendorCost'] }), 0] } } },
          { $set: { output: { $subtract: ['$marginOutput', '$originalOutput'] },
            outputCgst: { $subtract: [cgst('$marginOutput'), cgst('$originalOutput')] } } },
          { $group: { _id: '$_id.period', expenses: { $sum: '$amount' }, ...outputSums } },
        ],
      } },
    ]),
  ]);
  const b = bookingRows[0], e = expenseRows[0];
  const months = new Map();
  const gstMonths = new Map();
  const gstFields = ['output', 'outputCgst', 'input', 'inputCgst', 'inputSgst', 'inputIgst'];
  for (const row of [...b.months, ...e.months]) {
    const key = `${row._id.year}-${row._id.month - 1}`;
    const entry = months.get(key) || { key, date: new Date(Date.UTC(row._id.year, row._id.month - 1)), revenue: 0, expenses: 0 };
    entry.revenue += row.revenue || 0;
    entry.expenses += row.expenses || 0;
    months.set(key, entry);
  }
  for (const row of [...b.months, ...e.months, ...e.inputMonths]) {
    const key = `${row._id.year}-${row._id.month - 1}`;
    const entry = gstMonths.get(key) || { key, date: new Date(Date.UTC(row._id.year, row._id.month - 1)), outputIgst: 0,
      ...Object.fromEntries(gstFields.map((field) => [field, 0])) };
    for (const field of gstFields) entry[field] += row[field] || 0;
    gstMonths.set(key, entry);
  }
  return {
    recent: b.recent, customers: summarize(b), vendors: summarize(e),
    upcoming: b.upcoming[0]?.count || 0, departuresToday: b.today[0]?.count || 0, needsInvoice: b.needsInvoice[0]?.count || 0,
    trend: [...months.values()].sort((a, c) => a.date - c.date).slice(-6).map((m) => ({ ...m, revenue: money(m.revenue), expenses: money(m.expenses), profit: money(m.revenue - m.expenses) })),
    gstTrend: [...gstMonths.values()].sort((a, c) => a.date - c.date).slice(-6).map((m) => ({ ...m,
      outputSgst: money(m.output - m.outputCgst), ...Object.fromEntries(gstFields.map((field) => [field, money(m[field])])) })),
  };
}
module.exports = { bookingOverview };
