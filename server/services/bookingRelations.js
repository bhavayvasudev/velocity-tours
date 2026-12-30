const CashEntry = require('../models/CashEntry');

const key = (value) => String(value || '');
function paymentChange(row, bookingIds, expenseIds) {
  const matches = (link) => bookingIds.has(key(link.bookingId)) || expenseIds.has(key(link.expenseId));
  const allocations = row.allocations || [];
  if (!matches(row) && !allocations.some(matches)) return null;
  const prune = (link) => Object.fromEntries(['_id', 'bookingId', 'expenseId', 'amount']
    .filter((field) => link[field] !== undefined && !(field === 'bookingId' && bookingIds.has(key(link[field]))) &&
      !(field === 'expenseId' && expenseIds.has(key(link[field])))).map((field) => [field, link[field]]));
  // Prune references individually: legacy entries can contain an unrelated
  // expense/booking link alongside the deleted reference.
  const remaining = allocations.map(prune).filter((link) => link.bookingId || link.expenseId);
  const top = prune(row);
  const keptLinks = top.bookingId || top.expenseId || remaining.length;
  const fullyAllocated = Math.round(Number(row.amount) * 100) === allocations.reduce((n, a) => n + Math.round(Number(a.amount) * 100), 0);
  if (!keptLinks && (!allocations.length || fullyAllocated)) return { collection: 'cashentries', id: key(row._id), action: 'delete' };
  // Preserve shared source amounts, including any unallocated remainder.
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
