const Booking = require('../models/Booking');

function listOptions(input) {
  const invalid = (message) => { throw Object.assign(new Error(message), { status: 400 }); };
  const paginated = input.page !== undefined || input.limit !== undefined;
  const page = Number(input.page ?? 1), limit = Number(input.limit ?? 10);
  if (!Number.isSafeInteger(page) || page < 1 || page > 100000 || !Number.isSafeInteger(limit) || limit < 1 || limit > 100) invalid('Page must be positive and page size must be between 1 and 100.');
  const match = {};
  if (input.search) {
    if (typeof input.search !== 'string' || input.search.length > 100) invalid('Search must contain at most 100 characters.');
    const regex = new RegExp(input.search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    match.$or = [{ name: regex }, { clientName: regex }];
  }
  if (input.from || input.to) {
    match.date = {};
    for (const [key, operator] of [['from', '$gte'], ['to', '$lt']]) {
      if (!input[key]) continue;
      const date = new Date(input[key]);
      if (!Number.isFinite(+date)) invalid('A valid date range is required.');
      match.date[operator] = date;
    }
    if (match.date.$gte && match.date.$lt && match.date.$gte >= match.date.$lt) invalid('The end date must follow the start date.');
  }
  const sortField = input.sort || 'date';
  if (!['date', 'name', 'totalClientPayment', 'pending', 'paymentStatus'].includes(sortField)) invalid('Unsupported booking sort field.');
  if (input.direction && !['asc', 'desc'].includes(input.direction)) invalid('Sort direction must be asc or desc.');
  const sort = { [sortField]: input.direction === 'asc' ? 1 : -1, _id: -1 };
  return { match, page, limit, paginated, sort };
}

async function bookingList(input) {
  const { match, page, limit, paginated, sort } = listOptions(input);
  const pipeline = [{ $match: match }];
  if (Object.hasOwn(sort, 'pending')) pipeline.push({ $set: { pending: { $subtract: ['$totalClientPayment', { $ifNull: ['$clientPaidAmount', 0] }] } } });
  // Sort before the facet so an approved date/name index can serve the order.
  pipeline.push({ $sort: sort });
  const rows = [];
  if (paginated) rows.push({ $skip: (page - 1) * limit }, { $limit: limit });
  rows.push({ $unset: 'pending' });
  if (!paginated) return Booking.aggregate([...pipeline, ...rows]);
  const [result] = await Booking.aggregate([...pipeline, { $facet: { items: rows, totals: [{ $count: 'count' }] } }]);
  return { items: result.items, total: result.totals[0]?.count || 0, page, limit };
}
module.exports = { bookingList, listOptions };
