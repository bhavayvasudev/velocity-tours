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

async function bookingOverview({ now = new Date(), timeZone = 'UTC' } = {}) {
  // Only timezone names accepted by Intl reach the database expression.
  new Intl.DateTimeFormat('en', { timeZone }).format(now);
  const day = { $dateTrunc: { date: now, unit: 'day', timezone: timeZone } };
  const tomorrow = { $dateAdd: { startDate: day, unit: 'day', amount: 1, timezone: timeZone } };
  const month = (field) => ({ year: { $year: { date: field, timezone: timeZone } }, month: { $month: { date: field, timezone: timeZone } } });
  const [bookingRows, expenseRows] = await Promise.all([
    Booking.aggregate([
      { $project: { name: 1, clientName: 1, totalClientPayment: 1, clientPaidAmount: 1, date: 1, invoiceNumber: 1, paymentStatus: 1,
        accountingRevenue: { $toDouble: inclusiveBase('$totalClientPayment') } } },
      { $set: { pending: outstanding('$totalClientPayment', '$clientPaidAmount') } },
      { $facet: {
        totals: pendingTotals,
        top: pendingTop({ clientName: 1, pending: 1 }),
        recent: [{ $sort: { date: -1, _id: -1 } }, { $limit: 6 }, { $project: { accountingRevenue: 0 } }],
        months: [{ $group: { _id: month('$date'), revenue: { $sum: '$totalClientPayment' }, accountingRevenue: { $sum: '$accountingRevenue' } } }],
        upcoming: [{ $match: { $expr: { $gte: ['$date', day] } } }, { $count: 'count' }],
        today: [{ $match: { $expr: { $and: [{ $gte: ['$date', day] }, { $lt: ['$date', tomorrow] }] } } }, { $count: 'count' }],
        needsInvoice: [{ $match: { invoiceNumber: { $in: ['', null] }, clientPaidAmount: { $gt: 0 }, date: { $gte: new Date(+now - 30 * 86400000) } } }, { $count: 'count' }],
      } },
    ]),
    Expense.aggregate([
      { $project: { vendorName: 1, amount: 1, paidAmount: 1, bookingId: 1, date: 1,
        accountingExpenses: { $subtract: ['$amount', { $add: [{ $ifNull: ['$inputGst', 0] }, { $ifNull: ['$tdsAmount', 0] }] }] } } },
      { $set: { pending: outstanding('$amount', '$paidAmount') } },
      { $facet: {
        totals: pendingTotals,
        top: pendingTop({ vendorName: 1, pending: 1 }),
        months: [
          // Collapse repeated costs before the indexed booking join. Grouping
          // by expense month also preserves the orphan-cost fallback rule.
          { $group: { _id: { bookingId: '$bookingId', period: month('$date') }, amount: { $sum: '$amount' }, vendorCost: { $sum: { $toDecimal: '$amount' } }, accountingExpenses: { $sum: '$accountingExpenses' }, expenseDate: { $first: '$date' } } },
          { $lookup: { from: Booking.collection.name, localField: '_id.bookingId', foreignField: '_id', as: 'booking' } },
          { $set: { earnedDate: { $ifNull: [{ $arrayElemAt: ['$booking.date', 0] }, '$expenseDate'] } } },
          // Combine all bill months for each live booking before rounding
          // margin GST once. Orphans retain their own expense-month buckets.
          { $group: { _id: { bookingId: { $arrayElemAt: ['$booking._id', 0] }, period: month('$earnedDate') },
            amount: { $sum: '$amount' }, vendorCost: { $sum: '$vendorCost' }, accountingExpenses: { $sum: '$accountingExpenses' },
            bookingValue: { $first: { $arrayElemAt: ['$booking.totalClientPayment', 0] } } } },
          { $set: { outputGstReduction: { $cond: [{ $ifNull: ['$_id.bookingId', false] },
            { $subtract: [inclusiveTax('$bookingValue'), inclusiveTax({ $subtract: [{ $toDecimal: '$bookingValue' }, '$vendorCost'] })] }, 0] } } },
          { $group: { _id: '$_id.period', expenses: { $sum: '$amount' }, accountingExpenses: { $sum: '$accountingExpenses' }, outputGstReduction: { $sum: { $toDouble: '$outputGstReduction' } } } },
        ],
      } },
    ]),
  ]);
  const b = bookingRows[0], e = expenseRows[0];
  const months = new Map();
  for (const row of [...b.months, ...e.months]) {
    const key = `${row._id.year}-${row._id.month - 1}`;
    const entry = months.get(key) || { key, date: new Date(Date.UTC(row._id.year, row._id.month - 1)), revenue: 0, expenses: 0, accountingRevenue: 0, accountingExpenses: 0 };
    entry.revenue += row.revenue || 0;
    entry.expenses += row.expenses || 0;
    entry.accountingRevenue += (row.accountingRevenue || 0) + (row.outputGstReduction || 0);
    entry.accountingExpenses += row.accountingExpenses || 0;
    months.set(key, entry);
  }
  return {
    recent: b.recent, customers: summarize(b), vendors: summarize(e),
    upcoming: b.upcoming[0]?.count || 0, departuresToday: b.today[0]?.count || 0, needsInvoice: b.needsInvoice[0]?.count || 0,
    trend: [...months.values()].sort((a, c) => a.date - c.date).slice(-6).map((m) => ({ ...m, revenue: money(m.revenue), expenses: money(m.expenses), accountingRevenue: money(m.accountingRevenue), accountingExpenses: money(m.accountingExpenses), profit: money(m.revenue - m.expenses), accountingProfit: money(m.accountingRevenue - m.accountingExpenses) })),
  };
}
module.exports = { bookingOverview };
