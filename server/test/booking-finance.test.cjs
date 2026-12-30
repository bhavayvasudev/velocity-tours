const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const express = require('express');
const { MongoMemoryReplSet, MongoMemoryServer } = require('mongodb-memory-server');
const Booking = require('../models/Booking');
const Expense = require('../models/Expense');
const Vendor = require('../models/Vendor');
const CashEntry = require('../models/CashEntry');
const CleanupLog = require('../models/CleanupLog');
const GstSettings = require('../models/GstSettings');
const GstFiling = require('../models/GstFiling');
const finance = require('../services/bookingFinance');
const { reconcile } = require('../services/bookingReconciliation');
let repl, server, request;

before(async () => {
  // Isolated disposable replica set only; never use MONGO_URI or production data.
  repl = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' }, instanceOpts: [{ args: ['--setParameter', 'enableTestCommands=1'] }] });
  await mongoose.connect(repl.getUri(), { dbName: 'booking_finance_test', autoIndex: false });
  await Promise.all([Booking.createCollection(), Expense.createCollection(), Vendor.createCollection(), CashEntry.createCollection(), GstSettings.createCollection(), GstFiling.createCollection()]);
  await GstFiling.createIndexes();
  await Vendor.createIndexes();
  const app = express();
  app.use(express.json());
  // Route fixture supplies an authenticated user; production auth is untouched.
  app.use((req, res, next) => { req.user = { role: 'admin' }; next(); });
  app.use('/bookings', require('../routes/bookings'));
  app.use('/expenses', require('../routes/expenses'));
  app.use('/vendors', require('../routes/vendors'));
  app.use('/customers', require('../routes/customers'));
  app.use('/gst', require('../routes/gst'));
  app.use('/cash', require('../routes/cash'));
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  request = async (path, method = 'GET', body) => {
    const res = await fetch(`http://127.0.0.1:${server.address().port}${path}`, { method,
      headers: { 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
    return { status: res.status, data: await res.json() };
  };
});
after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  await mongoose.disconnect();
  await repl?.stop();
});
beforeEach(async () => {
  await Promise.all([Booking.deleteMany({}), Expense.deleteMany({}), Vendor.deleteMany({}), CashEntry.deleteMany({}), GstSettings.deleteMany({}), GstFiling.deleteMany({})]);
});
const booking = (data = {}) => finance.saveBooking(null, { name: 'Hotel booking', clientName: 'Customer', totalClientPayment: 11800, date: '2026-12-15', ...data });
const cost = (b, data = {}) => finance.saveExpense(null, { bookingId: b._id, vendorName: 'Shared Vendor', amount: 5900, date: '2026-12-15', ...data }, 'booking-generated');
const remove = async (b) => finance.deleteBooking(b._id);
const json = (doc) => JSON.parse(JSON.stringify(doc));

test('₹50,000 booking and ₹49,500 vendor expense use original inclusive margin GST across details, dashboard and reports', async () => {
  const b = await booking({ totalClientPayment: 50000 });
  const e = await cost(b, { baseAmount: 48000, inputCgst: 250, inputSgst: 250, tdsAmount: 1000, paidAmount: 20000 });
  assert.equal(e.amount, 49500);
  const before = json(await Expense.findById(e._id));
  const detail = (await request(`/bookings/${b._id}`)).data;
  const bills = (await request(`/expenses/booking/${b._id}`)).data;
  const { bookingTaxRows, taxComponents } = await import('../../client/src/lib/gst.js');
  const { financialSummary } = await import('../../client/src/lib/financialSummary.js');
  const { gstCenterData, categoryProfitBreakdown } = await import('../../client/src/lib/reportInsights.js');
  const { buildTrendData } = await import('../../client/src/lib/analytics.js');
  const serverMoney = require('../services/money');
  const [row] = bookingTaxRows([detail], bills);
  assert.equal(row.margin, 500);
  assert.deepEqual(row.tax, { base: 423.73, totalTax: 76.27, cgst: 38.14, sgst: 38.13 });
  assert.deepEqual(serverMoney.bookingTaxRows([detail], bills)[0].tax, row.tax);
  assert.equal(taxComponents(50000).totalTax, 7627.12, 'Old booking-value formula reproduces the reported bug');
  const summary = financialSummary([detail], bills);
  assert.equal(summary.outputGst, 76.27);
  assert.equal(summary.inputGst, 500);
  assert.equal(summary.tds, 1000);
  assert.equal(summary.wholeAmount, 49500);
  assert.equal(summary.wholeAmountMargin, 500);
  assert.equal('accountingProfit' in summary, false);
  const gst = gstCenterData([detail], bills);
  assert.equal(gst.output, 76.27);
  assert.equal(gst.input, 500);
  for (const field of ['netGst', 'payable', 'credit']) assert.equal(field in gst, false);
  assert.equal(gst.inputCgst, 250);
  assert.equal(gst.inputSgst, 250);
  assert.equal(gst.inputIgst, 0);
  assert.equal(categoryProfitBreakdown([detail], bills)[0].profit, summary.wholeAmountMargin);
  const overview = (await request('/bookings/overview')).data;
  assert.equal(overview.trend[0].revenue, 50000);
  assert.equal(overview.trend[0].expenses, 49500);
  assert.equal(overview.trend[0].profit, 500);
  assert.equal('accountingProfit' in overview.trend[0], false);
  assert.equal(overview.trend[0].profit, summary.wholeAmountMargin);
  const { key: _key, date: _date, ...dashboardGst } = overview.gstTrend[0];
  assert.deepEqual(dashboardGst, gst);
  assert.equal(buildTrendData([detail], bills)[0].profit, summary.wholeAmountMargin);
  assert.equal((await finance.deletionImpact(b._id)).outputGst, 76.27);
  assert.equal((await request('/vendors')).data[0].totalBilled, 49500);
  assert.equal((await request('/vendors')).data[0].totalPending, 29500);
  assert.deepEqual(json(await Expense.findById(e._id)), before, 'GST derivation never mutates vendor/Input GST/TDS/payment records');
});

test('dashboard aggregates margin GST once per booking across bill months, with zero/loss margins and orphan costs', async (t) => {
  const b = await booking({ totalClientPayment: 50000 });
  await cost(b, { baseAmount: 19500, inputIgst: 500, date: '2026-11-01', billDate: '2026-12-02' });
  await cost(b, { baseAmount: 28900, inputCgst: 300, inputSgst: 300, date: '2027-01-01' });
  const loss = await booking({ totalClientPayment: 50000, date: '2026-11-15' });
  await cost(loss, { amount: 50500, date: '2026-12-01' });
  const zero = await booking({ totalClientPayment: 118, date: '2026-10-01' });
  await cost(zero, { amount: 118 });
  await booking({ totalClientPayment: 1.77, date: '2026-10-01' }); // small no-cost booking
  for (let i = 0; i < 2; i++) {
    const tiny = await booking({ totalClientPayment: 1, date: '2026-10-01' });
    await cost(tiny, { amount: 0.01, date: '2026-09-01' });
    await cost(tiny, { amount: 0.01, date: '2026-11-01' });
  }
  const orphan = new mongoose.Types.ObjectId();
  await Expense.create([
    { bookingId: orphan, vendorName: 'Missing booking', amount: 0.10, date: '2026-10-01' },
    { bookingId: orphan, vendorName: 'Missing booking', amount: 0.20, date: '2026-11-01' },
    { vendorName: 'General expense', amount: 118, inputGst: 18, date: '2026-12-01' },
  ]);
  const bookings = (await request('/bookings')).data;
  const expenses = (await request('/expenses')).data;
  const { buildTrendData } = await import('../../client/src/lib/analytics.js');
  const { gstCenterData } = await import('../../client/src/lib/reportInsights.js');
  const { bookingTaxRows } = require('../services/money');
  const clientTrend = buildTrendData(bookings, expenses);
  // Keep the optimized two-aggregation overview and its bounded response;
  // calculating margin tax must not fetch full ledgers into the dashboard.
  const bookingAggregate = t.mock.method(Booking, 'aggregate');
  const expenseAggregate = t.mock.method(Expense, 'aggregate');
  t.mock.method(Booking, 'find', () => { throw new Error('Unexpected full booking read'); });
  t.mock.method(Expense, 'find', () => { throw new Error('Unexpected full expense read'); });
  const response = await request('/bookings/overview?timeZone=Asia%2FKolkata');
  assert.equal(response.status, 200);
  assert.equal(bookingAggregate.mock.calls.length, 1);
  assert.equal(expenseAggregate.mock.calls.length, 1);
  assert.equal(response.data.recent.length, 6);
  for (const month of clientTrend) {
    const serverMonth = response.data.trend.find((row) => row.key === month.key);
    assert.equal(serverMonth.revenue, month.revenue);
    assert.equal(serverMonth.expenses, month.expenses);
    assert.equal(serverMonth.profit, month.profit, month.key);
  }
  for (const month of response.data.gstTrend) {
    const inMonth = (date) => {
      const d = new Date(date);
      return `${d.getFullYear()}-${d.getMonth()}` === month.key;
    };
    const expected = gstCenterData(bookings.filter((row) => inMonth(row.date)), expenses.filter((row) => inMonth(row.billDate || row.date)), expenses);
    const { key: _key, date: _date, ...actual } = month;
    assert.deepEqual(actual, expected, month.key);
  }
  const december = bookings.filter((row) => row.date.startsWith('2026-12'));
  const decemberInput = expenses.filter((row) => (row.billDate || row.date).startsWith('2026-12'));
  const gst = gstCenterData(december, decemberInput, expenses);
  assert.equal(gst.output, 76.27, 'Bills outside the input period still reduce the booking margin');
  assert.equal(gst.input, 518, 'Recorded Input GST retains its own bill-date period');
  assert.equal(bookingTaxRows(december, expenses)[0].tax.totalTax, 76.27);
});

test('create booking with one cost; one DELETE removes both without review and a repeat has no second effect', async () => {
  const b = await booking();
  await cost(b);
  const result = await request(`/bookings/${b._id}`, 'DELETE');
  assert.equal(result.status, 200);
  assert.equal(await Booking.countDocuments(), 0);
  assert.equal(await Expense.countDocuments(), 0);
  assert.equal((await request(`/bookings/${b._id}`, 'DELETE')).status, 404);
  assert.equal(await Expense.countDocuments(), 0);
});

test('multiple derived costs are deleted by booking ID while same-vendor booking, independent costs and cash survive', async () => {
  const first = await booking();
  const other = await booking({ name: 'Other booking' });
  await cost(first);
  await cost(first, { amount: 1000 });
  const keep = await cost(other);
  const independent = await finance.saveExpense(null, { bookingId: other._id, vendorName: 'Shared Vendor', amount: 123 });
  const cash = await CashEntry.create({ type: 'received', amount: 500 });
  const snapshot = json(await Expense.find({ bookingId: other._id }));
  await remove(first);
  assert.equal(await Expense.countDocuments({ bookingId: first._id }), 0);
  assert.deepEqual(json(await Expense.find({ bookingId: other._id })), snapshot);
  assert.ok(await Expense.findById(keep._id));
  assert.ok(await Expense.findById(independent._id));
  assert.ok(await CashEntry.findById(cash._id));
  assert.ok(await Booking.findById(other._id));
  const vendors = await request('/vendors');
  assert.equal(vendors.data[0].totalPending, 6023);
});

test('booking value edit recalculates customer balances and can be deleted without a financial review', async () => {
  const b = await booking();
  const result = await request(`/bookings/${b._id}`, 'PUT', { totalClientPayment: 23600, paymentStatus: 'paid', financeRevision: b.financeRevision });
  assert.equal(result.status, 200);
  assert.equal(result.data.paymentStatus, 'pending');
  assert.equal((await request('/customers')).data[0].totalPending, 23600);
  assert.equal((await Booking.findById(b._id)).totalClientPayment, 23600);
  assert.equal((await request(`/bookings/${b._id}`, 'DELETE')).status, 200);
  assert.equal(await Booking.findById(b._id), null);
});

test('vendor base/GST edit recalculates total, GST, vendor outstanding and profit', async () => {
  const b = await booking();
  const e = await cost(b, { baseAmount: 5000, inputCgst: 450, inputSgst: 450 });
  const updated = await request(`/expenses/${e._id}`, 'PUT', { baseAmount: 6000, inputCgst: 540, inputSgst: 540, amount: 1, inputGst: 1 });
  assert.equal(updated.status, 200);
  assert.equal(updated.data.amount, 7080);
  assert.equal(updated.data.inputGst, 1080);
  const impact = await finance.deletionImpact(b._id);
  assert.equal(impact.vendorOutstanding, 7080);
  assert.equal(impact.profit, 4720);
  assert.equal((await request('/vendors')).data[0].totalPending, 7080);
  await remove(b);
  assert.equal(await Expense.countDocuments(), 0);
});

test('decimal booking edits persist and recalculate GST, dashboard, reports and ledgers without changing vendor costs or receipts', async () => {
  const b = await booking({ clientPaidAmount: 1180.25, invoiceNumber: 'INV-KEPT', paymentReference: 'RECEIPT-KEPT', remarks: 'Keep these details' });
  await cost(b, { baseAmount: 5000, inputCgst: 450, inputSgst: 450, paidAmount: 123.25 });
  const beforeCosts = json(await Expense.find());
  const result = await request(`/bookings/${b._id}`, 'PUT', { totalClientPayment: '23600.75', financeRevision: (await Booking.findById(b._id)).financeRevision });
  assert.equal(result.status, 200);
  const refreshed = (await request(`/bookings/${b._id}`)).data;
  assert.equal(refreshed.totalClientPayment, 23600.75);
  assert.equal(refreshed.clientPaidAmount, 1180.25);
  assert.equal(refreshed.paymentStatus, 'partial');
  assert.equal(refreshed.invoiceNumber, 'INV-KEPT');
  assert.equal(refreshed.paymentReference, 'RECEIPT-KEPT');
  assert.equal(refreshed.remarks, 'Keep these details');
  assert.deepEqual(json(await Expense.find()), beforeCosts);
  const overview = await request('/bookings/overview');
  assert.equal(overview.status, 200);
  assert.equal(overview.data.customers.total, 22420.50);
  assert.equal(overview.data.vendors.total, 5776.75);
  assert.equal(overview.data.trend[0].revenue, 23600.75);
  assert.equal(overview.data.trend[0].profit, 17700.75);
  const { buildTrendData } = await import('../../client/src/lib/analytics.js');
  const { bookingTaxRows } = await import('../../client/src/lib/gst.js');
  const trend = buildTrendData((await request('/bookings')).data, (await request('/expenses')).data);
  assert.equal(trend[0].profit, overview.data.trend[0].profit);
  assert.equal(bookingTaxRows([refreshed], beforeCosts)[0].tax.totalTax, 2700.11); // Round the inclusive margin split to paise.
  assert.equal((await request('/customers')).data[0].totalPending, 22420.50);
  assert.equal((await request('/vendors')).data[0].totalPending, 5776.75);
  const fullyPaid = await request(`/bookings/${b._id}`, 'PUT', { totalClientPayment: 1180.25 });
  assert.equal(fullyPaid.data.paymentStatus, 'paid');
  assert.equal((await request('/bookings/overview')).data.customers.total, 0);
});

test('invalid booking money is rejected without modifying any record and stale forms cannot overwrite concurrent edits', async () => {
  const b = await booking({ clientPaidAmount: 100.25 });
  const original = json(await Booking.findById(b._id));
  for (const value of [null, '', ' ', true, false, [], {}, -1, 0, 'NaN', 'Infinity', '1e3', '10.001', 1.005, 1000000000000]) {
    const result = await request(`/bookings/${b._id}`, 'PUT', { totalClientPayment: value });
    assert.equal(result.status, 400, JSON.stringify(value));
    assert.equal(result.data.code, 'INVALID_AMOUNT');
    assert.deepEqual(json(await Booking.findById(b._id)), original);
  }
  assert.equal((await request(`/bookings/${b._id}`, 'PUT', { totalClientPayment: 100.24 })).data.code, 'OVERPAYMENT');
  await finance.saveBooking(b._id, { totalClientPayment: 13000.25 });
  const stale = await request(`/bookings/${b._id}`, 'PUT', { totalClientPayment: 14000, financeRevision: b.financeRevision });
  assert.equal(stale.status, 409);
  assert.equal(stale.data.code, 'BOOKING_CHANGED');
  assert.equal((await Booking.findById(b._id)).totalClientPayment, 13000.25);
});

test('concurrent value reductions and customer receipts cannot commit an overpayment', async () => {
  const b = await booking({ totalClientPayment: 1000, clientPaidAmount: 100 });
  const results = await Promise.allSettled([
    finance.saveBooking(b._id, { totalClientPayment: 200 }),
    finance.saveBooking(b._id, { clientPaidAmount: 300 }),
  ]);
  assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1);
  const saved = await Booking.findById(b._id);
  assert.ok(saved.totalClientPayment >= saved.clientPaidAmount);
});

test('bounded overview preserves month attribution, orphan cost fallback, timezone boundaries and empty ledgers', async () => {
  assert.equal((await request('/bookings/overview')).data.customers.total, 0);
  assert.deepEqual((await request('/bookings/overview')).data.trend, []);
  assert.equal((await request('/bookings/overview?timeZone=invalid')).status, 400);
  const b = await booking({ date: '2026-11-30T20:00:00Z' });
  await cost(b, { date: '2026-10-01' });
  await Expense.create({ bookingId: new mongoose.Types.ObjectId(), vendorName: 'Orphan', amount: 50, date: '2026-12-02' });
  const utc = (await request('/bookings/overview?timeZone=UTC')).data;
  const india = (await request('/bookings/overview?timeZone=Asia%2FKolkata')).data;
  assert.equal(utc.trend[0].key, '2026-10');
  assert.equal(utc.trend[0].expenses, 5900);
  assert.equal(india.trend.length, 1);
  assert.equal(india.trend[0].key, '2026-11');
  assert.equal(india.trend[0].expenses, 5950);
  for (let i = 0; i < 7; i++) await booking({ name: `Extra ${i}` });
  assert.equal((await request('/bookings/overview')).data.recent.length, 6);
});

test('booking pagination filters, sorts and exports the complete selection; grouped export costs use one query', async () => {
  const first = await booking({ name: 'Flight [A]', totalClientPayment: 11800.25, date: '2026-12-01' });
  await booking({ name: 'Flight B', totalClientPayment: 23600, clientPaidAmount: 23000, date: '2026-12-02' });
  await booking({ name: 'Hotel', totalClientPayment: 5000, date: '2026-11-15' });
  await cost(first, { amount: 100 }); await cost(first, { amount: 200 });
  const firstPage = await request('/bookings?page=1&limit=1&sort=pending&direction=asc');
  assert.equal(firstPage.status, 200);
  assert.equal(firstPage.data.total, 3);
  assert.equal(firstPage.data.items.length, 1);
  assert.equal(firstPage.data.items[0].name, 'Flight B');
  const next = await request('/bookings?page=2&limit=1&sort=pending&direction=asc');
  assert.equal(next.data.items[0].name, 'Hotel');
  const filtered = await request('/bookings?page=1&limit=10&search=Flight&from=2026-12-01&to=2027-01-01');
  assert.equal(filtered.data.total, 2);
  const exported = await request('/bookings?search=Flight&from=2026-12-01&to=2027-01-01');
  assert.equal(exported.data.length, 2);
  const literal = await request('/bookings?page=1&search=%5BA%5D');
  assert.equal(literal.data.total, 1);
  assert.equal(literal.data.items[0].name, 'Flight [A]');
  const costs = await request('/expenses?groupBy=booking');
  assert.deepEqual(costs.data, [{ _id: String(first._id), totalVendorCost: 300, inputCgst: 0, inputSgst: 0, inputIgst: 0, inputGst: 0, tdsAmount: 0 }]);
  for (const query of ['page=0', 'page=1.5', 'limit=1001', 'sort=unknown', 'direction=up', 'from=bad', 'from=2027-01-01&to=2026-01-01', 'search=%5B']) {
    const response = await request('/bookings?' + query);
    if (query === 'search=%5B') assert.equal(response.status, 200, 'search punctuation is literal');
    else assert.equal(response.status, 400, query);
  }
});

test('direct vendor cost edits retain directly entered amounts', async () => {
  const b = await booking();
  const e = await cost(b);
  const updated = await finance.saveExpense(e._id, { amount: 6500, baseAmount: 0 });
  assert.equal(updated.amount, 6500);
  assert.equal((await finance.deletionImpact(b._id)).profit, 5300);
});

test('administrators can delete paid bookings after confirmation; ordinary edits retain payment safeguards', async () => {
  for (const kind of ['customer', 'vendor']) {
    const b = await booking(kind === 'customer' ? { clientPaidAmount: 100 } : {});
    const e = await cost(b, kind === 'vendor' ? { paidAmount: 100 } : {});
    if (kind === 'customer') {
      await assert.rejects(finance.saveBooking(b._id, { clientPaidAmount: 0, hasFinancialActivity: false }), { code: 'PAYMENT_REVERSAL_REQUIRED' });
      assert.equal((await Booking.findById(b._id)).clientPaidAmount, 100);
    } else {
      await assert.rejects(finance.saveExpense(e._id, { paidAmount: 0, hasFinancialActivity: false, source: 'independent' }), { code: 'PAYMENT_REVERSAL_REQUIRED' });
      assert.equal((await Expense.findById(e._id)).paidAmount, 100);
    }
    assert.equal((await finance.deletionImpact(b._id)).hasPaymentsOrDocuments, true);
    assert.equal((await request(`/bookings/${b._id}`, 'DELETE')).status, 200);
    assert.equal(await Booking.findById(b._id), null);
    assert.equal(await Expense.findById(e._id), null);
  }
});

test('invoices and vendor documents do not block administrator deletion; edit safeguards remain', async () => {
  const b = await booking();
  assert.equal((await request(`/bookings/${b._id}/issue-invoice`, 'POST')).status, 200);
  await finance.saveBooking(b._id, { invoiceIssuedAt: null, hasFinancialActivity: false });
  assert.ok((await Booking.findById(b._id)).invoiceIssuedAt);
  assert.equal((await finance.deletionImpact(b._id)).hasPaymentsOrDocuments, true);
  await remove(b);
  for (const data of [{ billNumber: 'BILL-1' }, { transactionRef: 'UTR-1' }, { billDate: '2026-12-01' }]) {
    const other = await booking();
    const e = await cost(other, data);
    await assert.rejects(finance.deleteExpense(e._id), { code: 'CANCELLATION_REQUIRED' });
    await remove(other);
    assert.equal(await Expense.findById(e._id), null);
  }
});

test('explicit booking links identify independent and legacy costs for complete deletion', async () => {
  for (const source of ['independent', 'legacy']) {
    const b = await booking();
    const e = await finance.saveExpense(null, { bookingId: b._id, vendorName: 'Vendor', amount: 100 }, source);
    const preview = await finance.deletionImpact(b._id);
    assert.equal(preview.canDelete, true);
    await finance.deleteBooking(b._id);
    assert.equal(await Expense.findById(e._id), null);
  }
});

test('deletion removes exclusive allocations, prunes legacy mixed links, and preserves unrelated payments and unallocated cash', async () => {
  const b = await booking();
  const keep = await booking({ name: 'Unrelated trip' });
  const keepExpense = await cost(keep);
  const exclusive = await finance.saveCashEntry(null, { type: 'received', amount: .30, allocations: [
    { bookingId: b._id, amount: .10 }, { bookingId: b._id, amount: .20 },
  ] });
  const remainder = await finance.saveCashEntry(null, { type: 'received', amount: .30, allocations: [{ bookingId: b._id, amount: .10 }] });
  // Legacy data may predate the writer's matching-link validation.
  const mixed = await CashEntry.create({ type: 'received', amount: 10, bookingId: b._id, expenseId: keepExpense._id });
  const shared = await CashEntry.create({ type: 'received', amount: 10, allocations: [
    { bookingId: b._id, expenseId: keepExpense._id, amount: 10 },
  ] });
  const snapshot = json(await Expense.findById(keepExpense._id));
  assert.equal((await request(`/bookings/${b._id}`, 'DELETE')).status, 200);
  assert.equal(await CashEntry.findById(exclusive._id), null);
  const remaining = await CashEntry.findById(remainder._id).lean();
  assert.equal(remaining.amount, .30);
  assert.deepEqual(remaining.allocations, []);
  const mixedKept = await CashEntry.findById(mixed._id).lean();
  assert.equal(mixedKept.bookingId, undefined);
  assert.equal(String(mixedKept.expenseId), String(keepExpense._id));
  const sharedKept = await CashEntry.findById(shared._id).lean();
  assert.equal(sharedKept.allocations[0].bookingId, undefined);
  assert.equal(String(sharedKept.allocations[0].expenseId), String(keepExpense._id));
  assert.equal(sharedKept.allocations[0].amount, 10);
  assert.deepEqual(json(await Expense.findById(keepExpense._id)), snapshot);
  assert.ok(await Booking.findById(keep._id));
  assert.equal(await CashEntry.countDocuments({ $or: [{ bookingId: b._id }, { 'allocations.bookingId': b._id }] }), 0);
});

test('cannot attach to missing booking, move costs, forge ownership/history or submit update operators', async () => {
  const missing = new mongoose.Types.ObjectId();
  await assert.rejects(finance.saveExpense(null, { bookingId: missing, vendorName: 'Vendor', amount: 1 }), { code: 'BOOKING_NOT_FOUND' });
  assert.equal(await Vendor.countDocuments(), 0);
  const b = await booking();
  const e = await cost(b);
  await assert.rejects(finance.saveExpense(e._id, { bookingId: missing }), { code: 'IMMUTABLE_LINK' });
  await finance.saveExpense(e._id, { source: 'independent', $set: { paidAmount: 500 } });
  assert.equal((await Expense.findById(e._id)).source, 'booking-generated');
  assert.equal((await Expense.findById(e._id)).paidAmount, 0);
  const res = await request('/expenses', 'POST', { bookingId: b._id, vendorName: 'Vendor', amount: 1, source: 'booking-generated' });
  assert.equal(res.data.source, 'independent');
});

test('late audit failure rolls back the booking, expenses, payments and shared allocations', async (t) => {
  const b = await booking();
  const e = await cost(b);
  const other = await booking({ name: 'Keep booking' });
  await finance.saveCashEntry(null, { type: 'received', amount: 25, expenseId: e._id });
  await finance.saveCashEntry(null, { type: 'received', amount: 30, allocations: [
    { bookingId: b._id, amount: 10 }, { bookingId: other._id, amount: 20 },
  ] });
  const snapshot = json(await Booking.findById(b._id));
  const expenses = json(await Expense.find());
  const payments = json(await CashEntry.find());
  t.mock.method(CleanupLog, 'create', () => { throw new Error('injected database failure'); });
  const result = await request(`/bookings/${b._id}`, 'DELETE');
  assert.equal(result.status, 500);
  assert.deepEqual(json(await Booking.findById(b._id)), snapshot);
  assert.deepEqual(json(await Expense.find()), expenses);
  assert.deepEqual(json(await CashEntry.find()), payments);
});

test('concurrent child creation or payment and deletion serialize without leaving orphans', async () => {
  for (const operation of ['new-cost', 'customer-payment', 'vendor-payment']) {
    const b = await booking();
    const e = await cost(b);
    const mutation = () => operation === 'new-cost' ? cost(b, { amount: 150 }) : operation === 'customer-payment'
      ? finance.saveBooking(b._id, { clientPaidAmount: 100 }) : finance.saveExpense(e._id, { paidAmount: 100 });
    const outcomes = await Promise.allSettled([finance.deleteBooking(b._id), mutation()]);
    assert.ok(outcomes.some((o) => o.status === 'fulfilled'));
    const exists = await Booking.exists({ _id: b._id });
    if (!exists) {
      assert.equal(outcomes[0].status, 'fulfilled');
      assert.equal(await Expense.countDocuments({ bookingId: b._id }), 0);
    } else {
      assert.equal(outcomes[0].status, 'rejected');
      assert.equal(outcomes[1].status, 'fulfilled');
    }
  }
});

test('an uncertain commit is reported as uncertain rather than claiming no changes were saved', async (t) => {
  const b = await booking();
  const failure = Object.assign(new Error('commit result unavailable'), { hasErrorLabel: (label) => label === 'UnknownTransactionCommitResult' });
  t.mock.method(mongoose, 'startSession', async () => ({ withTransaction: async () => { throw failure; }, endSession: async () => {} }));
  const result = await request(`/bookings/${b._id}`, 'DELETE');
  assert.equal(result.status, 503);
  assert.equal(result.data.code, 'FINANCIAL_RESULT_UNKNOWN');
  assert.match(result.data.message, /may already have committed/);
});

test('concurrent repeated deletes remove one set of records, with no reversal duplication', async () => {
  const b = await booking();
  await cost(b);
  const results = await Promise.allSettled([finance.deleteBooking(b._id), finance.deleteBooking(b._id)]);
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  assert.equal(await Booking.countDocuments(), 0);
  assert.equal(await Expense.countDocuments(), 0);
});

test('dashboard trends, GST, reports and both ledgers agree after deletion', async () => {
  const b = await booking();
  await cost(b, { baseAmount: 5000, inputCgst: 450, inputSgst: 450 });
  const keep = await booking({ totalClientPayment: 23600 });
  await cost(keep, { baseAmount: 10000, inputCgst: 900, inputSgst: 900 });
  await remove(b);
  const bookings = (await request('/bookings')).data;
  const expenses = (await request('/expenses')).data;
  const { buildTrendData } = await import('../../client/src/lib/analytics.js');
  const { bookingTaxRows } = await import('../../client/src/lib/gst.js');
  const trend = buildTrendData(bookings, expenses);
  assert.equal(trend[0].revenue, 23600);
  assert.equal(trend[0].expenses, 11800);
  assert.equal(trend[0].profit, 11800);
  assert.equal(bookingTaxRows(bookings, expenses).reduce((s, row) => s + row.tax.totalTax, 0), 1800);
  assert.equal(expenses.reduce((s, row) => s + row.inputGst, 0), 1800);
  assert.equal((await request('/customers')).data[0].totalPending, 23600);
  const vendors = (await request('/vendors')).data;
  assert.equal(vendors[0].totalBilled, 11800);
  assert.equal(vendors[0].totalPending, 11800);
  const ledger = await request(`/vendors/${vendors[0]._id}`);
  assert.equal(ledger.data.bills.length, 1);
  assert.equal(ledger.data.bills[0].booking._id, String(keep._id));
});

test('reconciliation reports orphans, protected payments, duplicates and period impacts without mutating input', () => {
  const rows = [
    { _id: 'e1', bookingId: 'missing', vendorId: 'v1', amount: 118, paidAmount: 50, inputGst: 18, date: '2026-12-01' },
    { _id: 'e2', bookingId: 'missing', vendorId: 'v1', amount: 118, paidAmount: 50, inputGst: 18, date: '2026-12-01' },
  ];
  const original = json(rows);
  const report = reconcile({ bookings: [], expenses: rows, otherEntries: [{ _id: 'p1', bookingId: 'missing', collection: 'payments', amount: 1 }] });
  assert.equal(report.summary.orphanCount, 2);
  assert.equal(report.summary.orphanCost, 236);
  assert.equal(report.summary.orphanVendorPaymentsToPreserve, 100);
  assert.equal(report.summary.duplicateCandidateGroups, 1);
  assert.equal(report.danglingFinancialReferences.length, 3);
  assert.equal(report.vendorImpact[0].candidateOutstandingOverstatement, 136);
  assert.equal(report.historicalProfitImpact[0].currentProfit, -236);
  assert.deepEqual(rows, original);
});

test('invalid amounts reject atomically; bulk reset cannot bypass protected records', async () => {
  const b = await booking({ clientPaidAmount: 100 });
  await cost(b);
  await assert.rejects(finance.saveBooking(b._id, { totalClientPayment: 50 }), { code: 'OVERPAYMENT' });
  await assert.rejects(cost(b, { amount: -1 }), { code: 'INVALID_AMOUNT' });
  const reset = await request('/bookings/database/reset', 'DELETE');
  assert.equal(reset.status, 409);
  assert.equal(await Booking.countDocuments(), 1);
  assert.equal(await Expense.countDocuments(), 1);
});

test('single-document creation is atomic on standalone MongoDB; cascading deletion still requires transactions', async () => {
  await mongoose.disconnect();
  const standalone = await MongoMemoryServer.create();
  try {
    await mongoose.connect(standalone.getUri(), { dbName: 'standalone_finance_test', autoIndex: false });
    await Booking.createCollection();
    const b = await booking();
    assert.equal(await Booking.countDocuments(), 1);
    await assert.rejects(finance.deleteBooking(b._id), { code: 'TRANSACTIONS_REQUIRED' });
    assert.ok(await Booking.findById(b._id));
  } finally {
    await mongoose.disconnect();
    await standalone.stop();
    await mongoose.connect(repl.getUri(), { dbName: 'booking_finance_test', autoIndex: false });
  }
});


test('itemized expenses persist paise, add TDS and derive GST through create, edit, deletion and financial reports', async () => {
  const b = await booking({ totalClientPayment: 23600.75 });
  const created = await request(`/expenses/booking/${b._id}`, 'POST', { vendorName: '  RIYA  ', baseAmount: 10000.10, inputCgst: 900.20, inputSgst: 900.30, inputIgst: 0, tdsAmount: 200.40, amount: 1, inputGst: 1 });
  assert.equal(created.status, 201);
  const e = created.data;
  assert.equal(e.amount, 12001);
  assert.equal(e.inputGst, 1800.50);
  assert.equal(e.tdsAmount, 200.40);
  assert.equal(e.vendorName, 'RIYA');
  const persisted = await Expense.findById(e._id).lean();
  assert.equal(persisted.baseAmount, 10000.10);
  const overview = (await request('/bookings/overview')).data;
  const { financialSummary } = await import('../../client/src/lib/financialSummary.js');
  const { buildTrendData } = await import('../../client/src/lib/analytics.js');
  const { gstCenterData } = await import('../../client/src/lib/reportInsights.js');
  const bookings = (await request('/bookings')).data;
  const expenses = (await request('/expenses')).data;
  assert.equal(overview.trend[0].profit, financialSummary(bookings, expenses).wholeAmountMargin);
  assert.equal(overview.trend[0].profit, buildTrendData(bookings, expenses)[0].profit);
  assert.equal((await request('/vendors')).data[0].totalBilled, 12001);
  assert.equal(gstCenterData(bookings, expenses).input, 1800.50);
  const edited = await request(`/expenses/${e._id}`, 'PUT', { baseAmount: 10000.10, inputCgst: 0, inputSgst: 0, inputIgst: 1800.60, tdsAmount: 200.40 });
  assert.equal(edited.data.amount, 12001.10);
  assert.equal(edited.data.inputGst, 1800.60);
  assert.equal(await Expense.countDocuments(), 1);
  assert.equal((await request(`/expenses/${e._id}`, 'DELETE')).status, 200);
  assert.equal(gstCenterData(bookings, (await request('/expenses')).data).input, 0);
  const zeroTax = await cost(b, { baseAmount: 0.10, inputCgst: 0, inputSgst: 0, inputIgst: 0, tdsAmount: 0.20 });
  assert.equal(zeroTax.amount, 0.30);
  assert.equal(zeroTax.inputGst, 0);
  await remove(b);
  assert.equal(await Expense.countDocuments(), 0);
});

test('invalid or overprecise expense amounts fail atomically, including optional tax and TDS fields', async () => {
  const b = await booking();
  const e = await cost(b, { baseAmount: 100, inputIgst: 18, tdsAmount: 2 });
  const beforeExpense = json(await Expense.findById(e._id));
  const beforeBooking = json(await Booking.findById(b._id));
  for (const field of ['baseAmount', 'inputCgst', 'inputSgst', 'inputIgst', 'tdsAmount', 'paidAmount']) {
    for (const value of [-1, '1.005', null, true, '', '1e2', 1000000000000]) {
      const result = await request(`/expenses/${e._id}`, 'PUT', { [field]: value });
      assert.equal(result.status, 400, `${field}: ${value}`);
      assert.deepEqual(json(await Expense.findById(e._id)), beforeExpense);
      assert.deepEqual(json(await Booking.findById(b._id)), beforeBooking);
    }
  }
  assert.equal((await request(`/expenses/${e._id}`, 'PUT', { paidAmount: 120.01 })).data.code, 'OVERPAYMENT');
});

test('registered vendor autocomplete IDs survive booking and expense saves without duplicate directory records', async () => {
  const vendor = await Vendor.create({ name: 'RIYA' });
  const b = await booking({ vendorName: 'riya', vendorId: String(vendor._id) });
  assert.equal(String(b.vendorId), String(vendor._id));
  assert.equal(b.vendorName, 'RIYA');
  const directory = await request('/vendors?directory=1');
  assert.deepEqual(Object.keys(directory.data[0]).sort(), ['_id', 'name']);
  const e = await cost(b, { vendorName: ' riya ', vendorId: String(vendor._id), baseAmount: 10.25 });
  assert.equal(String(e.vendorId), String(vendor._id));
  await cost(b, { vendorName: 'Riya', baseAmount: 0.25 });
  assert.equal(await Vendor.countDocuments(), 1);
  await assert.rejects(cost(b, { vendorName: 'Different', vendorId: String(vendor._id) }), { code: 'VENDOR_CHANGED' });
  const duplicate = await request('/vendors', 'POST', { name: '  riya ' });
  assert.equal(duplicate.status, 400);
  const unknownBooking = await booking({ vendorName: 'New payee' });
  assert.equal(unknownBooking.vendorName, 'New payee');
  assert.equal(await Vendor.countDocuments(), 1, 'Optional booking vendor does not auto-register a payee');
  await finance.saveBooking(b._id, { vendorName: '' });
  assert.equal((await Booking.findById(b._id)).vendorId, undefined);
});

test('shared editor payments produce identical booking expenses, vendor ledgers and balances for either entry point', async () => {
  const { expenseSchema } = await import('../../client/src/lib/expenseForm.js');
  const { expenseToForm, expenseTotals } = await import('../../client/src/lib/expenseAmounts.js');
  const { financialSummary } = await import('../../client/src/lib/financialSummary.js');
  const b = await booking({ totalClientPayment: 500 });
  const values = { bookingId: String(b._id), vendorName: 'Shared Vendor', date: '2026-12-15',
    baseAmount: 100.25, inputCgst: 9.02, inputSgst: 9.03, inputIgst: 0, tdsAmount: 2.01, paidAmount: 10.25 };
  const fromBooking = await request(`/expenses/booking/${b._id}`, 'POST', values);
  const fromExpenses = await request('/expenses', 'POST', values);
  assert.equal(fromBooking.status, 201);
  assert.equal(fromExpenses.status, 201);
  const records = [fromBooking.data, fromExpenses.data];
  const payment = await finance.saveCashEntry(null, { type: 'received', amount: 1.25, expenseId: records[0]._id });
  const paymentBefore = json(payment);
  const initialSummary = financialSummary([json(b)], records);
  for (const paidAmount of [25.75, 25.75, 120.31]) {
    const results = await Promise.all(records.map((expense) => {
      const parsed = expenseSchema.parse({ ...expenseToForm(expense), paidAmount: String(paidAmount) });
      return request(`/expenses/${expense._id}`, 'PUT', { ...parsed, amountBasis: 'base-gst', ...expenseTotals(parsed) });
    }));
    for (const result of results) assert.equal(result.status, 200, JSON.stringify(result.data));
    const bookingRows = (await request(`/expenses/booking/${b._id}`)).data;
    const allRows = (await request('/expenses')).data;
    assert.equal(bookingRows.length, 2);
    const vendor = (await request('/vendors')).data[0];
    assert.equal(vendor.totalBilled, 240.62);
    assert.equal(vendor.totalPaid, Math.round(paidAmount * 200) / 100);
    assert.equal(vendor.totalPending, Math.round((240.62 - vendor.totalPaid) * 100) / 100);
    const ledger = (await request(`/vendors/${vendor._id}`)).data.bills;
    for (const original of records) {
      const saved = bookingRows.find((row) => row._id === original._id);
      assert.deepEqual(allRows.find((row) => row._id === original._id), saved);
      const { booking: linkedBooking, ...bill } = ledger.find((row) => row._id === original._id);
      assert.equal(linkedBooking._id, String(b._id));
      assert.deepEqual(bill, saved);
      assert.equal(saved.source, original.source);
      assert.equal(saved.paidAmount, paidAmount);
      assert.equal(saved.paymentStatus, paidAmount === 120.31 ? 'paid' : 'partial');
      for (const field of ['baseAmount', 'inputCgst', 'inputSgst', 'inputIgst', 'tdsAmount', 'inputGst', 'amount']) {
        assert.equal(saved[field], original[field], field);
      }
    }
    const summary = financialSummary([json(b)], bookingRows);
    for (const field of ['wholeAmount', 'wholeAmountMargin', 'inputGst', 'outputGst', 'tds']) assert.equal(summary[field], initialSummary[field], field);
    assert.equal(await CashEntry.countDocuments(), 1);
    assert.deepEqual(json(await CashEntry.findById(payment._id)), paymentBefore);
    assert.equal(await Expense.countDocuments(), 2);
  }
  const samePayment = { paidAmount: 120.31 };
  const retries = await Promise.all(Array.from({ length: 4 }, () => request(`/expenses/${records[0]._id}`, 'PUT', samePayment)));
  assert.ok(retries.every((response) => response.status === 200));
  assert.equal((await Expense.findById(records[0]._id)).paidAmount, 120.31);
  assert.equal(await Expense.countDocuments(), 2);
  assert.equal(await CashEntry.countDocuments(), 1);
  const reduction = await request(`/expenses/${records[0]._id}`, 'PUT', { paidAmount: 25.75 });
  assert.equal(reduction.status, 409);
  assert.equal(reduction.data.code, 'PAYMENT_REVERSAL_REQUIRED');
});

test('legacy bills retain direct totals, and unallocated legacy GST cannot be silently erased during itemization', async () => {
  const b = await booking();
  const legacy = await Expense.create({ bookingId: b._id, vendorName: 'Old payee', amount: 118.25, inputGst: 18.25 });
  const edited = await finance.saveExpense(legacy._id, { amount: 120.25 });
  assert.equal(edited.amount, 120.25);
  assert.equal(edited.inputGst, 18.25);
  await assert.rejects(finance.saveExpense(legacy._id, { baseAmount: 102, inputCgst: 0, inputSgst: 0, inputIgst: 0, tdsAmount: 0 }), { code: 'GST_BREAKDOWN_REQUIRED' });
  const itemized = await finance.saveExpense(legacy._id, { baseAmount: 102, inputCgst: 0, inputSgst: 0, inputIgst: 18.25, tdsAmount: 0.25 });
  assert.equal(itemized.amount, 120.50);
  assert.equal(itemized.inputGst, 18.25);
});

test('GST settings, deadline overrides and filing confirmations persist independently and never touch financial records', async () => {
  const initial = await request('/gst/filings');
  assert.equal(initial.status, 200);
  assert.equal(initial.data.settings.stateCode, '07');
  const config = { frequency: 'quarterly', stateCode: '07', startPeriod: '2026-10', overrides: { 'GSTR-1:2026-10-Q': '2027-01-30' } };
  assert.equal((await request('/gst/settings', 'PUT', config)).status, 200);
  const row = (await request('/gst/filings')).data.filings.find((entry) => entry.key === 'GSTR-1:2026-10-Q');
  assert.equal(row.dueDate, '2027-01-30');
  const responses = await Promise.all(Array.from({ length: 4 }, () => request('/gst/filings/GSTR-1/2026-10-Q', 'PUT', { filed: true })));
  for (const response of responses) assert.equal(response.status, 200);
  assert.equal(await GstFiling.countDocuments(), 1);
  const marked = (await request('/gst/filings')).data.filings;
  assert.equal(marked.find((entry) => entry.key === row.key).status, 'filed');
  assert.equal(marked.find((entry) => entry.key === 'GSTR-3B:2026-10-Q').filedAt, null);
  assert.equal((await request('/gst/filings/GSTR-1/2026-10-Q', 'PUT', { filed: false })).status, 200);
  assert.equal(await GstFiling.countDocuments(), 0);
  assert.equal((await request('/gst/filings/GSTR-9/2026-10-Q', 'PUT', { filed: true })).status, 400);
  assert.equal((await request('/gst/settings', 'PUT', { ...config, stateCode: 'invalid' })).status, 400);
  assert.equal(await Expense.countDocuments(), 0);
  assert.equal(await Booking.countDocuments(), 0);
});

test('cash entry creation and editing preserve paise and reject overprecision', async () => {
  const created = await request('/cash', 'POST', { type: 'received', amount: '0.25' });
  assert.equal(created.status, 201);
  assert.equal(created.data.amount, 0.25);
  assert.equal((await request(`/cash/${created.data._id}`, 'PUT', { amount: 0.35 })).data.amount, 0.35);
  assert.equal((await request(`/cash/${created.data._id}`, 'PUT', { amount: '0.351' })).status, 400);
  await request('/cash', 'POST', { type: 'received', amount: 0.10 });
  assert.equal((await request('/cash/summary')).data.netCashInHand, 0.45);
});


test('simultaneous new vendor names with different casing share one directory record', async () => {
  const first = await booking();
  const second = await booking();
  const [a, b] = await Promise.all([
    finance.saveExpense(null, { bookingId: first._id, vendorName: 'Concurrent Payee', baseAmount: 0.10 }),
    finance.saveExpense(null, { bookingId: second._id, vendorName: 'concurrent payee', baseAmount: 0.20 }),
  ]);
  assert.equal(String(a.vendorId), String(b.vendorId));
  assert.equal(await Vendor.countDocuments(), 1);
  assert.equal(await Expense.countDocuments(), 2);
  const legacyId = new mongoose.Types.ObjectId();
  await Vendor.collection.insertOne({ _id: legacyId, name: 'Legacy Directory Payee' });
  const legacy = await finance.saveExpense(null, { bookingId: first._id, vendorName: 'legacy directory payee', baseAmount: 0.25 });
  assert.equal(String(legacy.vendorId), String(legacyId));
  assert.equal(await Vendor.countDocuments(), 2);
});
