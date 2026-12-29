const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const mongoose = require('mongoose');
const { MongoMemoryReplSet } = require('mongodb-memory-server');
const Booking = require('../models/Booking');
const Expense = require('../models/Expense');
const CashEntry = require('../models/CashEntry');
const Vendor = require('../models/Vendor');
const CleanupBackup = require('../models/CleanupBackup');
const CleanupLog = require('../models/CleanupLog');
const finance = require('../services/bookingFinance');
const cleanup = require('../services/dataCleanup');
const admin = { _id: new mongoose.Types.ObjectId(), email: 'admin@example.test', role: 'admin' };
const allModels = [Booking, Expense, CashEntry, Vendor, CleanupBackup, CleanupLog];
let repl, server, request;
before(async () => {
  // Explicitly isolated. Never use the developer's database URI.
  repl = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(repl.getUri(), { dbName: 'cleanup_test', autoIndex: false });
  for (const model of allModels) await model.createCollection();
  const app = express();
  app.use(express.json());
  app.use((req, res, next) => { req.user = { ...admin, role: req.headers['x-test-role'] || 'admin' }; next(); });
  app.use('/cleanup', require('../routes/dataCleanup'));
  app.use('/bookings', require('../routes/bookings'));
  app.use('/expenses', require('../routes/expenses'));
  app.use('/customers', require('../routes/customers'));
  app.use('/vendors', require('../routes/vendors'));
  app.use('/cash', require('../routes/cash'));
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  request = async (path, method = 'GET', body, role = 'admin') => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}${path}`, { method,
      headers: { 'Content-Type': 'application/json', 'X-Test-Role': role }, ...(body ? { body: JSON.stringify(body) } : {}) });
    return { status: response.status, headers: response.headers, data: await response.json() };
  };
});
after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  await mongoose.disconnect(); await repl?.stop();
});
beforeEach(async () => { for (const model of allModels) await model.deleteMany({}); });
const booking = (data = {}) => finance.saveBooking(null, { name: 'Trip', clientName: 'Customer', totalClientPayment: 1180, date: '2026-12-15', ...data });
const expense = (b, data = {}) => finance.saveExpense(null, { ...(b ? { bookingId: b._id } : {}), vendorName: 'Vendor', amount: 590, ...data });
const select = (type, row) => ({ type, id: String(row._id) });
const clean = async (selection) => {
  const exported = await cleanup.backup(selection, admin);
  return cleanup.execute({ backupToken: exported.backupToken, confirmed: true }, admin);
};
const json = (v) => JSON.parse(JSON.stringify(v));
const snapshot = async () => {
  const result = {};
  for (const model of allModels) result[model.modelName] = json(await model.find().sort({ _id: 1 }).lean());
  return result;
};

test('read-only scan identifies paid orphans, GST impact, broken references and leaves standalone expenses alone', async () => {
  const b = await booking();
  const valid = await expense(b);
  const independent = await expense(null, { amount: 200 });
  const orphan = await Expense.create({ bookingId: new mongoose.Types.ObjectId(), vendorId: new mongoose.Types.ObjectId(), vendorName: 'Deleted vendor', amount: 118, paidAmount: 118, inputGst: 18 });
  const orphanPayment = await CashEntry.create({ bookingId: new mongoose.Types.ObjectId(), amount: 50, type: 'received' });
  const before = await snapshot();
  const response = await request('/cleanup/scan');
  assert.equal(response.status, 200);
  assert.deepEqual(await snapshot(), before);
  const report = response.data;
  assert.equal(report.summary.orphanVendorCost, 118);
  assert.equal(report.summary.orphanInputGst, 18);
  assert.equal(report.summary.orphanVendorOutstanding, 0);
  assert.equal(report.summary.possibleProfitUnderstatement, 100);
  assert.equal(report.issues.some((r) => r.id === String(independent._id)), false);
  assert.equal(report.issues.some((r) => r.id === String(valid._id)), false);
  assert.equal(report.issues.find((r) => r.id === String(orphan._id)).confirmedOrphan, true);
  await clean([select('vendor-expenses', orphan), select('cashentries', orphanPayment)]);
  assert.equal(await Expense.findById(orphan._id), null);
  assert.equal(await CashEntry.findById(orphanPayment._id), null);
  assert.ok(await Expense.findById(independent._id));
  assert.ok(await Expense.findById(valid._id));
  assert.equal((await cleanup.scan()).summary.confirmedOrphanCount, 0);
});

test('possible duplicates and test records require individual review and are never confirmed orphans', async () => {
  const b = await booking({ name: 'Test trip' });
  await Expense.insertMany([1, 2].map(() => ({ bookingId: b._id, vendorName: 'Vendor', amount: 100, date: new Date('2026-12-15') })));
  const report = await cleanup.scan();
  assert.equal(report.summary.confirmedOrphanCount, 0);
  assert.equal(report.issues.filter((r) => r.issues.some((i) => i.startsWith('Potential duplicate'))).length, 2);
  assert.ok(report.issues.find((r) => r.id === String(b._id)).issues.includes('Possible test record; review required'));
  assert.equal(await Expense.countDocuments(), 2);
});

test('confirmed booking deletion prunes shared cash allocations and preserves every other booking and vendor master', async () => {
  const b = await booking({ clientPaidAmount: 1180, invoiceNumber: 'INV-1' });
  const other = await booking({ name: 'Keep trip' });
  const e = await expense(b, { paidAmount: 590, billNumber: 'BILL-1' });
  const keep = await expense(other);
  const independent = await expense(null);
  const shared = await finance.saveCashEntry(null, { type: 'received', amount: 300,
    allocations: [{ bookingId: b._id, amount: 100 }, { bookingId: other._id, amount: 200 }] });
  const exclusive = await finance.saveCashEntry(null, { type: 'deposited', amount: 50, expenseId: e._id });
  const unrelatedCash = await finance.saveCashEntry(null, { type: 'received', amount: 19 });
  const preview = await finance.deletionImpact(b._id);
  assert.equal(preview.hasPaymentsOrDocuments, true);
  const result = await request(`/bookings/${b._id}`, 'DELETE', { confirmationToken: preview.confirmationToken });
  assert.equal(result.status, 200);
  assert.equal(await Expense.findById(e._id), null);
  assert.equal(await CashEntry.findById(exclusive._id), null);
  assert.ok(await Expense.findById(keep._id));
  assert.ok(await Expense.findById(independent._id));
  assert.ok(await CashEntry.findById(unrelatedCash._id));
  const remaining = await CashEntry.findById(shared._id).lean();
  assert.equal(remaining.amount, 300);
  assert.equal(remaining.allocations.length, 1);
  assert.equal(String(remaining.allocations[0].bookingId), String(other._id));
  assert.equal(remaining.allocations[0].amount, 200);
  assert.equal(await Vendor.countDocuments(), 1);
  const log = await CleanupLog.findOne({ action: 'delete-booking' }).lean();
  assert.equal(log.administrator.id, String(admin._id));
  assert.ok(log.timestamp);
  assert.ok(log.affectedRecords.some((r) => r.id === String(shared._id) && r.action === 'update'));
});

test('shared orphan cleanup removes only broken allocations, retaining the payment and good allocations', async () => {
  const b = await booking();
  const missing = new mongoose.Types.ObjectId();
  const cash = await CashEntry.create({ type: 'received', amount: 300, allocations: [{ bookingId: missing, amount: 100 }, { bookingId: b._id, amount: 200 }] });
  await clean([select('cashentries', cash)]);
  const kept = await CashEntry.findById(cash._id);
  assert.equal(kept.amount, 300);
  assert.equal(kept.allocations.length, 1);
  assert.equal(String(kept.allocations[0].bookingId), String(b._id));
});

test('shared expense allocation backups include the preserved expense and its parent relationship', async () => {
  const b = await booking();
  const other = await booking();
  const e = await expense(b);
  const keep = await expense(other);
  const cash = await finance.saveCashEntry(null, { type: 'deposited', amount: 300,
    allocations: [{ expenseId: e._id, amount: 100 }, { expenseId: keep._id, amount: 200 }] });
  const exported = await cleanup.backup([select('bookings', b)], admin);
  assert.equal(String(exported.relationships.expenses[0]._id), String(keep._id));
  assert.equal(String(exported.relationships.bookings[0]._id), String(other._id));
  await cleanup.execute({ backupToken: exported.backupToken, confirmed: true }, admin);
  const keptCash = await CashEntry.findById(cash._id);
  assert.equal(keptCash.allocations.length, 1);
  assert.equal(String(keptCash.allocations[0].expenseId), String(keep._id));
  assert.equal(keptCash.amount, 300);
});

test('bulk deletion downloads complete cascades and relationships without exporting unknown secret fields', async () => {
  const a = await booking({ clientPaidAmount: 100 });
  const b = await booking({ name: 'Second trip' });
  const other = await booking({ name: 'Keep' });
  const ea = await expense(a, { paidAmount: 10 });
  const eb = await expense(b);
  const unrelated = await expense(other);
  const shared = await finance.saveCashEntry(null, { type: 'received', amount: 300, allocations: [{ bookingId: a._id, amount: 100 }, { bookingId: b._id, amount: 100 }, { bookingId: other._id, amount: 100 }] });
  await Booking.collection.updateOne({ _id: a._id }, { $set: { password: 'secret-marker', accessToken: 'secret-marker' } });
  await CashEntry.collection.updateOne({ _id: shared._id }, { $set: { credentials: 'secret-marker', 'allocations.0.authToken': 'secret-marker', 'allocations.2.authToken': 'secret-marker' } });
  const response = await request('/cleanup/backup', 'POST', { selection: [select('bookings', a), select('bookings', b)] });
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-disposition'), /attachment/);
  const exported = response.data;
  assert.equal(exported.records.bookings.length, 2);
  assert.equal(exported.records.expenses.length, 2);
  assert.equal(exported.records.cashentries.length, 1);
  assert.equal(exported.relationships.bookings.length, 1);
  assert.equal(JSON.stringify(exported).includes('secret-marker'), false);
  assert.equal(await Booking.countDocuments(), 3, 'Backup cannot delete source records');
  const result = await request('/cleanup/execute', 'POST', { backupToken: exported.backupToken, confirmed: true });
  assert.equal(result.status, 200);
  assert.equal(await Booking.countDocuments(), 1);
  assert.equal(await Expense.findById(ea._id), null);
  assert.equal(await Expense.findById(eb._id), null);
  assert.ok(await Expense.findById(unrelated._id));
  assert.equal((await CashEntry.findById(shared._id)).allocations.length, 1);
  assert.equal(result.data.totals.revenue, 1180);
  assert.equal(result.data.totals.expenses, 590);
  assert.equal(await CleanupBackup.countDocuments(), 0);
  assert.equal((await request('/cleanup/execute', 'POST', { backupToken: exported.backupToken, confirmed: true })).status, 409);
});

test('embedded customer and vendor payments can be removed without deleting valid source charges or documents', async () => {
  const b = await booking({ clientPaidAmount: 100, paymentReference: 'REF', invoiceNumber: 'INV', paymentDate: '2026-12-01' });
  const e = await expense(b, { paidAmount: 50, transactionRef: 'UTR', billNumber: 'BILL' });
  await clean([select('customer-payments', b), select('vendor-payments', e)]);
  const keptBooking = await Booking.findById(b._id);
  const keptExpense = await Expense.findById(e._id);
  assert.equal(keptBooking.clientPaidAmount, 0);
  assert.equal(keptBooking.totalClientPayment, 1180);
  assert.equal(keptBooking.paymentReference, '');
  assert.equal(keptBooking.paymentDate, undefined);
  assert.equal(keptBooking.invoiceNumber, 'INV');
  assert.equal(keptExpense.amount, 590);
  assert.equal(keptExpense.paidAmount, 0);
  assert.equal(keptExpense.billNumber, 'BILL');
  assert.equal((await request('/customers')).data[0].totalPending, 1180);
  assert.equal((await request('/vendors')).data[0].totalPending, 590);
});

test('multiple selected payment corrections remove all selected shared allocations, keeping other bookings', async () => {
  const a = await booking({ clientPaidAmount: 100 });
  const b = await booking({ clientPaidAmount: 100 });
  const other = await booking();
  const cash = await finance.saveCashEntry(null, { type: 'received', amount: 300,
    allocations: [a, b, other].map((row) => ({ bookingId: row._id, amount: 100 })) });
  await clean([select('customer-payments', a), select('customer-payments', b)]);
  const remaining = await CashEntry.findById(cash._id);
  assert.equal(remaining.allocations.length, 1);
  assert.equal(String(remaining.allocations[0].bookingId), String(other._id));
});

test('selecting one shared orphan payment never modifies another payment with the same broken booking link', async () => {
  const b = await booking();
  const missing = new mongoose.Types.ObjectId();
  const rows = await CashEntry.insertMany([1, 2].map(() => ({ type: 'received', amount: 300,
    allocations: [{ bookingId: missing, amount: 100 }, { bookingId: b._id, amount: 200 }] })));
  const untouched = json(await CashEntry.findById(rows[1]._id));
  const exported = await cleanup.backup([select('cashentries', rows[0])], admin);
  assert.equal(exported.operations.length, 1);
  await cleanup.execute({ backupToken: exported.backupToken, confirmed: true }, admin);
  assert.equal((await CashEntry.findById(rows[0]._id)).allocations.length, 1);
  assert.deepEqual(json(await CashEntry.findById(rows[1]._id)), untouched);
});

test('customer receipt corrections preserve separately linked vendor cash payments on the same booking', async () => {
  const b = await booking({ clientPaidAmount: 100 });
  const e = await expense(b, { paidAmount: 100 });
  const received = await finance.saveCashEntry(null, { type: 'received', amount: 100, bookingId: b._id });
  const vendorCash = await finance.saveCashEntry(null, { type: 'deposited', amount: 100, bookingId: b._id, expenseId: e._id });
  const keep = json(await CashEntry.findById(vendorCash._id));
  await clean([select('customer-payments', b)]);
  assert.equal(await CashEntry.findById(received._id), null);
  assert.deepEqual(json(await CashEntry.findById(vendorCash._id)), keep);
  assert.equal((await Expense.findById(e._id)).paidAmount, 100);
});

test('malformed historical source amounts are reported without crashing the scan or rewriting source amounts', async () => {
  const b = await booking();
  await Booking.collection.updateOne({ _id: b._id }, { $set: { totalClientPayment: 'bad-data' } });
  const before = json(await Booking.collection.findOne({ _id: b._id }));
  const report = await cleanup.scan();
  assert.ok(report.issues.find((r) => r.id === String(b._id)).issues.some((i) => i.startsWith('Invalid source')));
  assert.equal(report.totals.excludedInvalidSourceRecords, 1);
  await cleanup.recalculate(admin);
  assert.deepEqual(json(await Booking.collection.findOne({ _id: b._id })), before);
});

test('manual bulk deletion handles standalone general expenses and linked vendor expenses safely', async () => {
  const b = await booking();
  const linked = await expense(b, { paidAmount: 200 });
  const general = await expense(null, { billNumber: 'OLD' });
  const keep = await expense(null, { amount: 11 });
  await clean([select('vendor-expenses', linked), select('general-expenses', general)]);
  assert.equal(await Expense.countDocuments(), 1);
  assert.ok(await Expense.findById(keep._id));
  assert.ok(await Booking.findById(b._id));
  assert.equal(await Vendor.countDocuments(), 1);
});

test('backup, explicit confirmation, current snapshot, matching administrator and expiry are enforced', async () => {
  const b = await booking();
  assert.equal((await request('/cleanup/execute', 'POST', { confirmed: true })).data.code, 'BACKUP_REQUIRED');
  const exported = await cleanup.backup([select('bookings', b)], admin);
  await assert.rejects(cleanup.execute({ backupToken: exported.backupToken }, admin), { code: 'CONFIRMATION_REQUIRED' });
  await assert.rejects(cleanup.execute({ backupToken: exported.backupToken, confirmed: true }, { id: new mongoose.Types.ObjectId() }), { code: 'BACKUP_REQUIRED' });
  await expense(b);
  await assert.rejects(cleanup.execute({ backupToken: exported.backupToken, confirmed: true }, admin), { code: 'RECORDS_CHANGED' });
  const latest = await cleanup.backup([select('bookings', b)], admin);
  await CleanupBackup.updateOne({ _id: latest.backupToken }, { $set: { expiresAt: new Date(0) } });
  await assert.rejects(cleanup.execute({ backupToken: latest.backupToken, confirmed: true }, admin), { code: 'BACKUP_REQUIRED' });
  assert.ok(await Booking.findById(b._id));
  for (const selection of [[], [{ type: 'vendors', id: String(b._id) }], [{ type: 'bookings', id: { $ne: null } }]]) {
    await assert.rejects(cleanup.backup(selection, admin), { code: 'INVALID_SELECTION' });
  }
});

test('bulk failure rolls back source deletion, allocation updates, receipt consumption and administrative log', async (t) => {
  const b = await booking({ clientPaidAmount: 10 });
  const e = await expense(b);
  const cash = await finance.saveCashEntry(null, { type: 'received', amount: 10, bookingId: b._id });
  const exported = await cleanup.backup([select('bookings', b)], admin);
  const before = await snapshot();
  t.mock.method(CleanupLog, 'create', () => { throw new Error('injected log write failure'); });
  const response = await request('/cleanup/execute', 'POST', { backupToken: exported.backupToken, confirmed: true });
  assert.equal(response.status, 500);
  assert.deepEqual(await snapshot(), before);
  assert.ok(await Expense.findById(e._id));
  assert.ok(await CashEntry.findById(cash._id));
});

test('recalculate repairs GST and statuses while preserving valid source amounts, legacy GST, TDS and financial report agreement', async () => {
  const b = await booking({ clientPaidAmount: 100 });
  const e = await expense(b, { baseAmount: 500, inputCgst: 45, inputSgst: 45, tdsAmount: 10, paidAmount: 200 });
  const legacy = await Expense.create({ vendorName: 'Legacy vendor', amount: 118, inputGst: 18, source: 'independent' });
  await Booking.updateOne({ _id: b._id }, { $set: { paymentStatus: 'paid' } });
  await Expense.updateOne({ _id: e._id }, { $set: { inputGst: 1, paymentStatus: 'paid' } });
  const beforeAmount = (await Expense.findById(e._id)).amount;
  const response = await request('/cleanup/recalculate', 'POST', {});
  assert.equal(response.status, 200);
  assert.equal(response.data.updatedRecords, 2);
  assert.equal((await Booking.findById(b._id)).paymentStatus, 'partial');
  const repaired = await Expense.findById(e._id);
  assert.equal(repaired.inputGst, 90);
  assert.equal(repaired.amount, beforeAmount);
  assert.equal(repaired.baseAmount, 500);
  assert.equal(repaired.tdsAmount, 10);
  assert.equal(repaired.paidAmount, 200);
  assert.equal((await Expense.findById(legacy._id)).inputGst, 18);
  const { financialSummary } = await import('../../client/src/lib/financialSummary.js');
  const { buildTrendData } = await import('../../client/src/lib/analytics.js');
  const bookings = await Booking.find().lean(), expenses = await Expense.find().lean();
  const summary = financialSummary(bookings, expenses);
  assert.equal(response.data.totals.inputGst, summary.inputGst);
  assert.equal(response.data.totals.outputGst, summary.outputGst);
  assert.equal(response.data.totals.tds, summary.tds);
  assert.equal(response.data.totals.accountingProfit, summary.accountingProfit);
  assert.equal((await request('/bookings/overview')).data.trend.reduce((s, row) => s + row.accountingProfit, 0), summary.accountingProfit);
  assert.equal(buildTrendData(bookings, expenses).reduce((s, row) => s + row.accountingProfit, 0), summary.accountingProfit);
  assert.equal((await request('/customers')).data[0].totalPending, response.data.totals.customerOutstanding);
  assert.equal((await cleanup.recalculate(admin)).updatedRecords, 0, 'Recalculation is idempotent');
});

test('staff cannot scan, export, clean, recalculate, preview deletion or delete bookings', async () => {
  const b = await booking();
  const preview = await finance.deletionImpact(b._id);
  for (const [path, method, body] of [
    ['/cleanup/scan', 'GET'], ['/cleanup/backup', 'POST', { selection: [select('bookings', b)] }],
    ['/cleanup/execute', 'POST', { confirmed: true }], ['/cleanup/recalculate', 'POST', {}],
    [`/bookings/${b._id}/deletion-impact`, 'GET'], [`/bookings/${b._id}`, 'DELETE', { confirmationToken: preview.confirmationToken }],
  ]) assert.equal((await request(path, method, body, 'staff')).status, 403, path);
  assert.ok(await Booking.findById(b._id));
  assert.equal(await CleanupLog.countDocuments(), 0);
});

test('cash payment writers reject broken links and cannot race booking deletion into orphaned records', async () => {
  const b = await booking();
  const preview = await finance.deletionImpact(b._id);
  const outcomes = await Promise.allSettled([
    finance.deleteBooking(b._id, preview.confirmationToken, admin),
    finance.saveCashEntry(null, { type: 'received', amount: 10, bookingId: b._id }),
  ]);
  assert.ok(outcomes.some((r) => r.status === 'fulfilled'));
  if (!await Booking.exists({ _id: b._id })) assert.equal(await CashEntry.countDocuments({ bookingId: b._id }), 0);
  const missing = new mongoose.Types.ObjectId();
  await assert.rejects(finance.saveCashEntry(null, { type: 'received', amount: 1, bookingId: missing }), { code: 'BOOKING_NOT_FOUND' });
  await assert.rejects(finance.saveCashEntry(null, { type: 'received', amount: 1, allocations: [{ expenseId: missing, amount: 1 }] }), { code: 'EXPENSE_NOT_FOUND' });
});
