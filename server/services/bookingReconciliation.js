// Pure, read-only reconciliation. Candidate adjustments are never accounting decisions.
const cents = (value) => Math.round((Number(value) || 0) * 100);
const sum = (rows, field) => rows.reduce((total, row) => total + cents(row[field]), 0) / 100;
const key = (value) => String(value ?? '');
const month = (value) => {
  const date = new Date(value);
  return Number.isNaN(+date) ? 'unknown' : date.toISOString().slice(0, 7);
};

function reconcile({ bookings, expenses, vendors = [], otherEntries = [] }) {
  const bookingById = new Map(bookings.map((b) => [key(b._id), b]));
  const vendorById = new Map(vendors.map((v) => [key(v._id), v]));
  const describe = (e) => ({
    id: key(e._id), bookingId: key(e.bookingId), vendorId: key(e.vendorId), vendorName: e.vendorName,
    source: e.source || 'legacy', date: e.date, amount: e.amount || 0, paidAmount: e.paidAmount || 0,
    outstanding: (cents(e.amount) - cents(e.paidAmount)) / 100, inputGst: e.inputGst || 0,
    billNumber: e.billNumber || '',
    protected: Boolean(e.hasFinancialActivity || cents(e.paidAmount) || e.billNumber || e.billDate || e.paymentDate || e.transactionRef || ['paid', 'partial'].includes(e.paymentStatus)),
  });
  const orphans = expenses.filter((e) => e.bookingId && !bookingById.has(key(e.bookingId)));
  const fingerprints = new Map();
  for (const e of expenses) {
    // Matching values only flag possible duplicates; multiple genuine costs per
    // booking/vendor are valid. Never use this fingerprint for deletion.
    const fingerprint = JSON.stringify([key(e.bookingId), key(e.vendorId), e.source || 'legacy',
      e.amount, e.paidAmount || 0, e.baseAmount || 0, e.inputGst || 0, e.billNumber || '', month(e.date), e.description || '']);
    if (!fingerprints.has(fingerprint)) fingerprints.set(fingerprint, []);
    fingerprints.get(fingerprint).push(e);
  }
  const duplicateCandidates = [...fingerprints.values()].filter((rows) => rows.length > 1).map((rows) => ({
    classification: 'unconfirmed; compare source documents before any adjustment',
    records: rows.map(describe), possibleExcessCost: sum(rows.slice(1), 'amount'),
  }));
  const vendorIds = [...new Set(orphans.map((e) => key(e.vendorId)))];
  const vendorImpact = vendorIds.map((vendorId) => {
    const all = expenses.filter((e) => key(e.vendorId) === vendorId);
    const affected = orphans.filter((e) => key(e.vendorId) === vendorId);
    const pending = (sum(all, 'amount') * 100 - sum(all, 'paidAmount') * 100) / 100;
    const candidatePending = (sum(affected, 'amount') * 100 - sum(affected, 'paidAmount') * 100) / 100;
    return { vendorId, vendorName: vendorById.get(vendorId)?.name || affected[0]?.vendorName || 'Unassigned',
      currentBilled: sum(all, 'amount'), currentPaid: sum(all, 'paidAmount'), currentOutstanding: pending,
      orphanCost: sum(affected, 'amount'), orphanPaymentsToPreserve: sum(affected, 'paidAmount'),
      candidateOutstandingOverstatement: Math.round(candidatePending * 100) / 100,
      candidateOutstandingAfterReview: Math.round((pending - candidatePending) * 100) / 100,
      expenseIds: affected.map((e) => key(e._id)) };
  });
  const months = [...new Set([...bookings.map((b) => month(b.date)), ...expenses.map((e) => month(bookingById.get(key(e.bookingId))?.date || e.date))])].sort();
  const historicalProfitImpact = months.map((period) => {
    const revenue = sum(bookings.filter((b) => month(b.date) === period), 'totalClientPayment');
    const costs = sum(expenses.filter((e) => month(bookingById.get(key(e.bookingId))?.date || e.date) === period), 'amount');
    const orphanRows = orphans.filter((e) => month(e.date) === period);
    const candidate = sum(orphanRows, 'amount');
    return { period, currentRevenue: revenue, currentCost: costs, currentProfit: Math.round((revenue - costs) * 100) / 100,
      orphanCostIncluded: candidate, candidateProfitIfOrphanCostsReversed: Math.round((revenue - costs + candidate) * 100) / 100,
      orphanInputGstIncluded: sum(orphanRows, 'inputGst') };
  });
  return {
    mode: 'READ_ONLY_DRY_RUN', requiresApprovalForAnyReconciliation: true,
    limitations: [
      'A missing booking reference proves a broken link, not that a financial transaction may be deleted.',
      'Legacy records lack provenance. Original deleted booking values, receipts, dates and issued documents cannot be reconstructed from surviving costs.',
      'Candidate impacts assume orphan charges are confirmed reversible. Payments/documents must be preserved and handled through an approved reversal/refund workflow.',
      'Duplicate candidates are not confirmed duplicates; legitimate multiple costs may share these values. Duplicate and orphan candidate impacts overlap and must not be added.',
      'Historical periods follow the dashboard booking-date/expense-date fallback. Original deleted booking periods are unknown; report bill-date filters may allocate them differently.',
      'Cash entries without stable booking IDs cannot safely be associated by name or amount.',
    ],
    inventory: { bookings: bookings.length, expenses: expenses.length, vendors: vendors.length,
      legacyCostsWithoutProvenance: expenses.filter((e) => !e.source || e.source === 'legacy').length },
    summary: { orphanCount: orphans.length, orphanCost: sum(orphans, 'amount'),
      orphanVendorPaymentsToPreserve: sum(orphans, 'paidAmount'), orphanInputGst: sum(orphans, 'inputGst'),
      duplicateCandidateGroups: duplicateCandidates.length,
      currentRevenue: sum(bookings, 'totalClientPayment'), currentCost: sum(expenses, 'amount'),
      currentProfit: Math.round((sum(bookings, 'totalClientPayment') - sum(expenses, 'amount')) * 100) / 100,
      candidateProfitUnderstatement: sum(orphans, 'amount') },
    danglingVendorReferences: expenses.filter((e) => e.vendorId && !vendorById.has(key(e.vendorId))).map((e) => ({
      id: key(e._id), vendorId: key(e.vendorId), amount: e.amount || 0, paidAmount: e.paidAmount || 0,
      consequence: 'Bill omitted from vendor directory aggregation because its Vendor record is missing. Expense totals still include it.',
    })),
    orphanCosts: orphans.map(describe),
    danglingFinancialReferences: [
      ...orphans.map((e) => ({ collection: 'expenses', id: key(e._id), bookingId: key(e.bookingId) })),
      ...otherEntries.filter((e) => e.bookingId && !bookingById.has(key(e.bookingId))).map((e) => ({ collection: e.collection, id: key(e._id), bookingId: key(e.bookingId), amount: e.amount })),
    ],
    duplicateCandidates, vendorImpact, historicalProfitImpact,
  };
}
module.exports = { reconcile };
