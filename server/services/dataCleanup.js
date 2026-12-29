const mongoose = require('mongoose');
const { createHash } = require('node:crypto');
const Booking = require('../models/Booking');
const Expense = require('../models/Expense');
const CashEntry = require('../models/CashEntry');
const Vendor = require('../models/Vendor');
const CleanupBackup = require('../models/CleanupBackup');
const CleanupLog = require('../models/CleanupLog');
const { atomic, lockBooking } = require('./bookingFinance');
const { paymentChange } = require('./bookingRelations');
const { sumMoney, taxComponents } = require('./money');

const models = { bookings: Booking, expenses: Expense, cashentries: CashEntry };
const key = (value) => String(value || '');
const fail = (status, code, message) => { throw Object.assign(new Error(message), { status, code }); };
const paymentStatus = (total, paid) => paid >= total && total > 0 ? 'paid' : paid > 0 ? 'partial' : 'pending';
const administratorId = (user) => key(user._id || user.id);
const administrator = (user) => ({ id: administratorId(user), email: user.email || '' });
const hash = (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex');

// Export only known business fields. Unknown legacy fields (including secrets)
// never enter a backup. No user, session or auth collection is read here.
function safeRecord(collection, row) {
  const fields = Object.keys(models[collection].schema.paths).filter((field) => !field.includes('.'));
  const result = Object.fromEntries(fields.filter((field) => row[field] !== undefined).map((field) => [field, row[field]]));
  if (row.allocations) result.allocations = row.allocations.map((a) => Object.fromEntries(
    ['_id', 'bookingId', 'expenseId', 'amount'].filter((field) => a[field] !== undefined).map((field) => [field, a[field]])));
  return result;
}

async function inventory(session) {
  // Sequential reads: MongoDB does not support parallel work in a transaction.
  const data = {};
  for (const [collection, model] of Object.entries(models)) data[collection] = await model.find().sort({ _id: 1 }).session(session).lean();
  data.vendors = await Vendor.find().select('_id').session(session).lean();
  return data;
}

function derivedChange(collection, row) {
  const booking = collection === 'bookings';
  const total = booking ? row.totalClientPayment : row.amount;
  const paid = (booking ? row.clientPaidAmount : row.paidAmount) || 0;
  if (!Number.isFinite(total) || total < 0 || !Number.isFinite(paid) || paid < 0 || paid > total) return {};
  const set = {};
  const expectedStatus = paymentStatus(total, paid);
  if (row.paymentStatus !== expectedStatus) set.paymentStatus = expectedStatus;
  if (!booking) {
    const components = [row.inputCgst || 0, row.inputSgst || 0, row.inputIgst || 0];
    // Legacy unallocated GST is a source value; never replace it with zero.
    if ((row.amountBasis === 'base-gst' || components.some((v) => v > 0)) && components.every((v) => Number.isFinite(v) && v >= 0)) {
      const gst = sumMoney(...components);
      if (gst <= total && gst !== (row.inputGst || 0)) set.inputGst = gst;
    }
  }
  return set;
}

function totals(data) {
  const valid = (value) => Number.isFinite(value) && value >= 0;
  const bookings = data.bookings.filter((b) => valid(b.totalClientPayment));
  const expensesWithAmounts = data.expenses.filter((e) => valid(e.amount));
  const sourceNumber = (v) => valid(v) ? v : 0;
  const revenue = sumMoney(...bookings.map((b) => b.totalClientPayment));
  const expenses = sumMoney(...expensesWithAmounts.map((e) => e.amount));
  const outputGst = sumMoney(...bookings.map((b) => taxComponents(b.totalClientPayment).totalTax));
  const inputGst = sumMoney(...expensesWithAmounts.map((e) => sourceNumber(e.inputGst)));
  const tds = sumMoney(...expensesWithAmounts.map((e) => sourceNumber(e.tdsAmount)));
  return { revenue, expenses, outputGst, inputGst, tds,
    excludedInvalidSourceRecords: data.bookings.length + data.expenses.length - bookings.length - expensesWithAmounts.length,
    customerOutstanding: sumMoney(...bookings.map((b) => sumMoney(b.totalClientPayment, -sourceNumber(b.clientPaidAmount)))),
    vendorOutstanding: sumMoney(...expensesWithAmounts.map((e) => sumMoney(e.amount, -sourceNumber(e.paidAmount)))),
    wholeAmountMargin: sumMoney(revenue, -expenses), accountingProfit: sumMoney(revenue, -outputGst, -expenses, inputGst, tds) };
}

function inspect(data) {
  const bookingIds = new Set(data.bookings.map((b) => key(b._id)));
  const expenseIds = new Set(data.expenses.map((e) => key(e._id)));
  const vendorIds = new Set(data.vendors.map((v) => key(v._id)));
  const records = [];
  const add = (type, row, label, amount, issues = [], confirmedOrphan = false) => {
    records.push({ key: `${type}:${row._id}`, type, id: key(row._id), label, amount: amount || 0,
      bookingId: key(row.bookingId), date: row.date, issues, confirmedOrphan });
  };
  for (const b of data.bookings) add('bookings', b, `${b.name} · ${b.clientName}`, b.totalClientPayment);
  for (const e of data.expenses) {
    const orphan = Boolean(e.bookingId && !bookingIds.has(key(e.bookingId)));
    const issues = orphan ? ['Vendor expense references a deleted booking'] : [];
    if (e.source === 'booking-generated' && !e.bookingId) issues.push('Booking cost has no booking reference; review required');
    if (e.vendorId && !vendorIds.has(key(e.vendorId))) issues.push('Vendor reference is broken; review required');
    add(e.bookingId || e.source === 'booking-generated' ? 'vendor-expenses' : 'general-expenses', e,
      `${e.vendorName} · ${e.description || e.billNumber || 'Expense'}`, e.amount, issues, orphan);
  }
  for (const [collection, rows] of [['bookings', data.bookings], ['expenses', data.expenses]]) {
    for (const row of rows) {
      const record = records.find((r) => r.id === key(row._id));
      if (Object.keys(derivedChange(collection, row)).length) record.issues.push('Derived payment status or input GST is inconsistent; recalculate totals');
      const total = collection === 'bookings' ? row.totalClientPayment : row.amount;
      const paid = (collection === 'bookings' ? row.clientPaidAmount : row.paidAmount) || 0;
      if (!Number.isFinite(total) || total < 0 || !Number.isFinite(paid) || paid < 0 || paid > total) record.issues.push('Invalid source amount or overpayment; review required');
      if (collection === 'expenses') {
        const taxes = [row.inputCgst || 0, row.inputSgst || 0, row.inputIgst || 0, row.inputGst || 0, row.tdsAmount || 0];
        if (taxes.some((v) => !Number.isFinite(v) || v < 0) || (row.inputGst || 0) > total) record.issues.push('Invalid GST or TDS source value; review required');
        if (row.amountBasis === 'base-gst' && sumMoney(row.baseAmount, row.inputCgst, row.inputSgst, row.inputIgst, row.tdsAmount) !== total) record.issues.push('Itemized components differ from the recorded whole amount; review required');
      }
      if (paid || row.paymentReference || row.transactionRef || row.paymentDate) add(collection === 'bookings' ? 'customer-payments' : 'vendor-payments', row,
        `${collection === 'bookings' ? row.clientName : row.vendorName} · recorded payment`, paid,
        collection === 'expenses' && record.confirmedOrphan ? ['Vendor payment references a deleted booking'] : [], record.confirmedOrphan);
    }
  }
  for (const row of data.cashentries) {
    const broken = (link) => Boolean((link.bookingId && !bookingIds.has(key(link.bookingId))) || (link.expenseId && !expenseIds.has(key(link.expenseId))));
    const orphan = broken(row) || (row.allocations || []).some(broken);
    const affectedAmount = row.allocations?.length ? sumMoney(...row.allocations.filter(broken).map((a) => a.amount)) : row.amount;
    add('cashentries', row, `${row.receivedFrom || row.depositedTo || row.bank || 'Cash'} · ${row.type}`, orphan ? affectedAmount : row.amount,
      orphan ? ['Payment has a broken booking or expense reference'] : [], orphan);
  }
  // Similar values flag candidates only. Never select candidates automatically.
  for (const [collection, rows] of Object.entries(models).map(([c]) => [c, data[c]])) {
    const groups = new Map();
    for (const row of rows) {
      const fingerprint = JSON.stringify(collection === 'bookings'
        ? [row.name, row.clientName, row.totalClientPayment, row.clientPaidAmount, row.date, row.invoiceNumber]
        : collection === 'expenses' ? [key(row.bookingId), key(row.vendorId), row.vendorName, row.amount, row.paidAmount, row.date, row.billNumber, row.description, row.inputGst, row.tdsAmount]
          : [row.type, row.amount, row.date, row.bank, row.receivedFrom, row.depositedTo, row.bookingId, row.expenseId, row.allocations]);
      if (!groups.has(fingerprint)) groups.set(fingerprint, []);
      groups.get(fingerprint).push(key(row._id));
    }
    for (const ids of groups.values()) if (ids.length > 1) for (const record of records) {
      if (ids.includes(record.id) && !['customer-payments', 'vendor-payments'].includes(record.type)) record.issues.push('Potential duplicate; review required');
    }
  }
  for (const record of records) {
    if (/\b(test|dummy|sample)\b/i.test(record.label)) record.issues.push('Possible test record; review required');
  }
  const issues = records.filter((r) => r.issues.length);
  // Use source rows only so embedded payments and GST are not double counted.
  const orphanExpenses = data.expenses.filter((e) => e.bookingId && !bookingIds.has(key(e.bookingId)));
  return { records, issues, summary: { affectedRecordCount: new Set(issues.map((r) => r.id)).size,
    confirmedOrphanCount: new Set(issues.filter((r) => r.confirmedOrphan).map((r) => r.id)).size,
    orphanVendorCost: sumMoney(...orphanExpenses.map((e) => e.amount)),
    orphanInputGst: sumMoney(...orphanExpenses.map((e) => e.inputGst)),
    orphanVendorOutstanding: sumMoney(...orphanExpenses.map((e) => sumMoney(e.amount, -(e.paidAmount || 0)))),
    possibleProfitUnderstatement: sumMoney(...orphanExpenses.map((e) => sumMoney(e.amount, -(e.inputGst || 0), -(e.tdsAmount || 0)))),
  }, totals: totals(data) };
}

function normalizeSelection(selection) {
  if (!Array.isArray(selection) || !selection.length || selection.length > 500) fail(400, 'INVALID_SELECTION', 'Select between 1 and 500 records.');
  const types = new Set(['bookings', 'vendor-expenses', 'general-expenses', 'customer-payments', 'vendor-payments', 'cashentries']);
  const unique = new Map();
  for (const item of selection) {
    if (!types.has(item?.type) || !mongoose.isObjectIdOrHexString(item?.id)) fail(400, 'INVALID_SELECTION', 'Select valid financial records.');
    unique.set(`${item.type}:${item.id}`, { type: item.type, id: key(item.id) });
  }
  return [...unique.values()].sort((a, b) => `${a.type}:${a.id}`.localeCompare(`${b.type}:${b.id}`));
}

function makePlan(data, selection) {
  const report = inspect(data);
  const available = new Map(report.records.map((r) => [r.key, r]));
  const deletedBookings = new Set(selection.filter((s) => s.type === 'bookings').map((s) => s.id));
  const deletedExpenses = new Set(selection.filter((s) => ['vendor-expenses', 'general-expenses'].includes(s.type)).map((s) => s.id));
  for (const e of data.expenses) if (deletedBookings.has(key(e.bookingId))) deletedExpenses.add(key(e._id));
  const operations = new Map();
  const customerPaymentIds = new Set();
  const vendorPaymentIds = new Set();
  const orphanPaymentLinks = new Map();
  const add = (op) => {
    const id = `${op.collection}:${op.id}`;
    const old = operations.get(id);
    if (old?.action === 'delete') return;
    operations.set(id, old && op.action !== 'delete' ? { ...op, set: { ...old.set, ...op.set }, unset: { ...old.unset, ...op.unset } } : op);
  };
  for (const s of selection) {
    if (!available.has(`${s.type}:${s.id}`)) fail(409, 'RECORDS_CHANGED', 'Selected records changed. Scan again.');
    if (s.type === 'customer-payments' || s.type === 'vendor-payments') {
      const customer = s.type === 'customer-payments';
      const row = (customer ? data.bookings : data.expenses).find((r) => key(r._id) === s.id);
      add({ collection: customer ? 'bookings' : 'expenses', id: s.id, action: 'update',
        set: { [customer ? 'clientPaidAmount' : 'paidAmount']: 0, paymentStatus: 'pending', paymentMode: '', bankName: '', [customer ? 'paymentReference' : 'transactionRef']: '' }, unset: { paymentDate: '' } });
      // Apply all link removals together so selecting multiple allocations
      // cannot accidentally reintroduce one removed by an earlier selection.
      (customer ? customerPaymentIds : vendorPaymentIds).add(key(row._id));
    } else if (s.type === 'cashentries') {
      const row = data.cashentries.find((r) => key(r._id) === s.id);
      if (available.get(`${s.type}:${s.id}`).confirmedOrphan && row.allocations?.length) {
        const existingBookings = new Set(data.bookings.map((b) => key(b._id)));
        const existingExpenses = new Set(data.expenses.map((e) => key(e._id)));
        const links = [row, ...row.allocations];
        const missingBookings = new Set(links.filter((a) => a.bookingId && !existingBookings.has(key(a.bookingId))).map((a) => key(a.bookingId)));
        const missingExpenses = new Set(links.filter((a) => a.expenseId && !existingExpenses.has(key(a.expenseId))).map((a) => key(a.expenseId)));
        orphanPaymentLinks.set(s.id, { bookingIds: missingBookings, expenseIds: missingExpenses });
      } else add({ collection: 'cashentries', id: s.id, action: 'delete' });
    }
  }
  for (const id of deletedBookings) add({ collection: 'bookings', id, action: 'delete' });
  for (const id of deletedExpenses) add({ collection: 'expenses', id, action: 'delete' });
  for (const row of data.cashentries) {
    // Receipt corrections affect customer cash only; vendor payment
    // corrections use their expense IDs. Selected orphan allocations apply
    // only to that payment, rather than every row sharing the broken link.
    const local = orphanPaymentLinks.get(key(row._id));
    const paymentBookingIds = new Set([...deletedBookings, ...(row.type === 'received' ? customerPaymentIds : []), ...(local?.bookingIds || [])]);
    const paymentExpenseIds = new Set([...deletedExpenses, ...(row.type !== 'received' ? vendorPaymentIds : []), ...(local?.expenseIds || [])]);
    const change = paymentChange(row, paymentBookingIds, paymentExpenseIds);
    if (change) add(change);
  }
  const ordered = [...operations.values()].sort((a, b) => `${a.collection}:${a.id}`.localeCompare(`${b.collection}:${b.id}`));
  const records = Object.fromEntries(Object.keys(models).map((collection) => [collection, data[collection]
    .filter((r) => operations.has(`${collection}:${r._id}`)).map((r) => safeRecord(collection, r))]));
  // Include unchanged related parents and vendor IDs for a useful restore map.
  const relatedBookingIds = new Set(records.expenses.map((r) => key(r.bookingId)));
  const relatedExpenseIds = new Set();
  for (const cash of records.cashentries) for (const link of [cash, ...(cash.allocations || [])]) {
    if (link.bookingId) relatedBookingIds.add(key(link.bookingId));
    if (link.expenseId) relatedExpenseIds.add(key(link.expenseId));
  }
  const relatedExpenses = data.expenses.filter((e) => relatedExpenseIds.has(key(e._id)) && !operations.has(`expenses:${e._id}`));
  for (const expense of relatedExpenses) if (expense.bookingId) relatedBookingIds.add(key(expense.bookingId));
  const relationships = { bookings: data.bookings.filter((b) => relatedBookingIds.has(key(b._id)) && !operations.has(`bookings:${b._id}`)).map((b) => safeRecord('bookings', b)),
    expenses: relatedExpenses.map((e) => safeRecord('expenses', e)),
    vendorIds: [...new Set([...records.expenses, ...relatedExpenses].map((e) => key(e.vendorId)).filter(Boolean))] };
  return { selection, operations: ordered, records, relationships };
}

async function scan() { return atomic(async (session) => inspect(await inventory(session))); }

async function backup(selection, user) {
  selection = normalizeSelection(selection);
  return atomic(async (session) => {
    const plan = makePlan(await inventory(session), selection);
    const expiresAt = new Date(Date.now() + 30 * 60 * 1000);
    const [receipt] = await CleanupBackup.create([{ administratorId: administratorId(user), fingerprint: hash(plan), selection, expiresAt }], { session });
    return { version: 1, createdAt: new Date(), expiresAt, backupToken: key(receipt._id), ...plan };
  });
}

async function recalculateInSession(session, user, { repair = true } = {}) {
  const data = await inventory(session);
  const affectedRecords = [];
  for (const collection of ['bookings', 'expenses']) for (const row of data[collection]) {
    const set = repair ? derivedChange(collection, row) : {};
    if (!Object.keys(set).length) continue;
    // Coordinate with ordinary child mutations and booking deletion.
    if (collection === 'expenses' && row.bookingId && data.bookings.some((b) => key(b._id) === key(row.bookingId))) await lockBooking(row.bookingId, session);
    await models[collection].updateOne({ _id: row._id }, { $set: set, ...(collection === 'bookings' ? { $inc: { financeRevision: 1 } } : {}) }, { session });
    Object.assign(row, set);
    affectedRecords.push({ collection, id: key(row._id), action: 'recalculate' });
  }
  await CleanupLog.create([{ action: 'recalculate-totals', administrator: administrator(user), affectedRecords }], { session });
  return { updatedRecords: affectedRecords.length, totals: totals(data) };
}

async function execute({ backupToken, confirmed }, user) {
  if (confirmed !== true) fail(400, 'CONFIRMATION_REQUIRED', 'Confirm permanent deletion.');
  if (!mongoose.isObjectIdOrHexString(backupToken)) fail(400, 'BACKUP_REQUIRED', 'Download a backup of the selected records first.');
  return atomic(async (session) => {
    const receipt = await CleanupBackup.findOne({ _id: backupToken, administratorId: administratorId(user), expiresAt: { $gt: new Date() } }).session(session).lean();
    if (!receipt) fail(409, 'BACKUP_REQUIRED', 'Download a new backup before cleanup.');
    const data = await inventory(session);
    const plan = makePlan(data, receipt.selection);
    if (hash(plan) !== receipt.fingerprint) fail(409, 'RECORDS_CHANGED', 'Records changed after the backup. Download a new backup and confirm again.');
    const lockIds = new Set();
    for (const op of plan.operations) {
      if (op.collection === 'bookings') lockIds.add(op.id);
      if (op.collection === 'expenses') {
        const row = data.expenses.find((e) => key(e._id) === op.id);
        if (row.bookingId && data.bookings.some((b) => key(b._id) === key(row.bookingId))) lockIds.add(key(row.bookingId));
      }
    }
    for (const id of [...lockIds].sort()) await lockBooking(id, session);
    for (const op of plan.operations) {
      const model = models[op.collection];
      if (op.action === 'delete') await model.deleteOne({ _id: op.id }, { session });
      else await model.updateOne({ _id: op.id }, { $set: op.set || {}, $unset: op.unset || {} }, { session });
    }
    await CleanupLog.create([{ action: 'clean-selected-records', administrator: administrator(user), affectedRecords: plan.operations }], { session });
    await CleanupBackup.deleteOne({ _id: receipt._id }, { session });
    // Source-based reports refresh immediately. Global derived repairs are a
    // separate explicit action, so cleanup never changes unbacked-up records.
    const result = await recalculateInSession(session, user, { repair: false });
    return { message: 'Selected internal records cleaned and totals recalculated.', affectedRecords: plan.operations.length, ...result };
  });
}

const recalculate = (user) => atomic((session) => recalculateInSession(session, user));
module.exports = { scan, backup, execute, recalculate, inspect, makePlan, normalizeSelection };
