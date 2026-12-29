const CashEntry = require('../models/CashEntry');

const key = (value) => String(value || '');
function paymentChange(row, bookingIds, expenseIds) {
  const matches = (link) => bookingIds.has(key(link.bookingId)) || expenseIds.has(key(link.expenseId));
  const allocations = row.allocations || [];
  const remaining = allocations.filter((allocation) => !matches(allocation)).map((allocation) =>
    Object.fromEntries(['_id', 'bookingId', 'expenseId', 'amount'].filter((field) => allocation[field] !== undefined).map((field) => [field, allocation[field]])));
  if (!matches(row) && remaining.length === allocations.length) return null;
  // An allocation list identifies a shared payment. Keep its source amount and
  // all other allocations, even when removing the last booking allocation.
  if (!allocations.length) return { collection: 'cashentries', id: key(row._id), action: 'delete' };
  const unset = {};
  if (bookingIds.has(key(row.bookingId))) unset.bookingId = '';
  if (expenseIds.has(key(row.expenseId))) unset.expenseId = '';
  return { collection: 'cashentries', id: key(row._id), action: 'update', set: { allocations: remaining }, unset };
}

async function linkedPayments(bookingIds, expenseIds, session) {
  if (!bookingIds.length && !expenseIds.length) return [];
  return CashEntry.find({ $or: [
    { bookingId: { $in: bookingIds } }, { expenseId: { $in: expenseIds } },
    { 'allocations.bookingId': { $in: bookingIds } }, { 'allocations.expenseId': { $in: expenseIds } },
  ] }).session(session).lean();
}

module.exports = { paymentChange, linkedPayments };
