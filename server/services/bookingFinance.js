const mongoose = require('mongoose');
const { createHash } = require('node:crypto');
const Booking = require('../models/Booking');
const Expense = require('../models/Expense');
const Vendor = require('../models/Vendor');
const CashEntry = require('../models/CashEntry');
const CleanupLog = require('../models/CleanupLog');
const { linkedPayments, paymentChange } = require('./bookingRelations');
const { parseMoney, sumMoney, taxComponents } = require('./money');

class FinanceError extends Error {
  constructor(status, code, message, impact) {
    super(message);
    Object.assign(this, { status, code, impact });
  }
}
const fail = (status, code, message, impact) => { throw new FinanceError(status, code, message, impact); };
const id = (value) => {
  if (!mongoose.isObjectIdOrHexString(value)) fail(400, 'INVALID_ID', 'A valid record ID is required.');
  return value;
};
const money = (value) => Math.round((Number(value) + Number.EPSILON) * 100) / 100;
function amount(value, label) {
  return parseMoney(value, label);
}
const status = (total, paid) => paid >= total && total > 0 ? 'paid' : paid > 0 ? 'partial' : 'pending';
const text = (value) => typeof value === 'string' && value.trim().length > 0;
function protectedBooking(b) {
  return b.hasFinancialActivity || Number(b.clientPaidAmount) !== 0 || text(b.invoiceNumber) || b.invoiceIssuedAt ||
    text(b.paymentReference) || b.paymentDate || ['paid', 'partial'].includes(b.paymentStatus);
}
function protectedExpense(e) {
  return e.hasFinancialActivity || Number(e.paidAmount) !== 0 || text(e.billNumber) || e.billDate ||
    text(e.transactionRef) || e.paymentDate || ['paid', 'partial'].includes(e.paymentStatus);
}

async function atomic(work) {
  const session = await mongoose.startSession();
  try {
    return await session.withTransaction(() => work(session), {
      readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' }, readPreference: 'primary',
    });
  } catch (error) {
    if (error.hasErrorLabel?.('UnknownTransactionCommitResult')) {
      fail(503, 'FINANCIAL_RESULT_UNKNOWN', 'The database could not confirm the transaction result. Refresh financial records before retrying; the change may already have committed.');
    }
    if (error.code === 20 || error.code === 303 || /Transaction numbers are only allowed|does not support.*transaction|does not support retryable writes/i.test(error.message)) {
      fail(503, 'TRANSACTIONS_REQUIRED', 'Financial changes require MongoDB transaction support. No changes were saved.');
    }
    throw error;
  } finally {
    await session.endSession();
  }
}

// Every child mutation takes a write lock on the parent. Snapshot reads alone
// would allow a newly inserted cost/payment to race a booking deletion.
async function lockBooking(bookingId, session) {
  const booking = await Booking.findOneAndUpdate({ _id: id(bookingId) }, { $inc: { financeRevision: 1 } }, { session, returnDocument: 'before' });
  if (!booking) fail(404, 'BOOKING_NOT_FOUND', 'Booking not found.');
  return booking;
}

function impactFor(booking, expenses, payments = []) {
  const b = booking.toObject ? booking.toObject() : booking;
  const rows = expenses.map((e) => e.toObject ? e.toObject() : e).sort((a, c) => String(a._id).localeCompare(String(c._id)));
  const sum = (field) => money(rows.reduce((total, e) => total + (Number(e[field]) || 0), 0));
  const vendorCost = sum('amount');
  const vendorPaid = sum('paidAmount');
  // Hashing is only for optimistic confirmation of the exact reviewed snapshot.
  const confirmationToken = createHash('sha256').update(JSON.stringify({ booking: b, expenses: rows,
    payments: payments.slice().sort((a, c) => String(a._id).localeCompare(String(c._id))) })).digest('hex');
  return {
    bookingId: String(b._id), bookingName: b.name, bookingValue: money(b.totalClientPayment),
    vendorCost, customerPaymentsReceived: money(b.clientPaidAmount || 0), vendorPaymentsMade: vendorPaid,
    customerOutstanding: money(b.totalClientPayment - (b.clientPaidAmount || 0)), vendorOutstanding: money(vendorCost - vendorPaid),
    inputGst: sum('inputGst'),
    outputGst: taxComponents(sumMoney(b.totalClientPayment, -vendorCost)).totalTax,
    profit: money(b.totalClientPayment - vendorCost),
    costs: rows.map((e) => ({ id: String(e._id), vendorId: e.vendorId ? String(e.vendorId) : null,
      vendorName: e.vendorName, amount: e.amount, paidAmount: e.paidAmount || 0, source: e.source || 'legacy', inputGst: e.inputGst || 0 })),
    canDelete: true, blockers: [], confirmationToken,
    hasPaymentsOrDocuments: Boolean(protectedBooking(b) || rows.some(protectedExpense) || payments.length),
    action: 'Permanently delete this booking and its associated internal financial entries.',
  };
}

async function deletionImpact(bookingId) {
  return atomic(async (session) => {
    const booking = await Booking.findById(id(bookingId)).session(session);
    if (!booking) fail(404, 'BOOKING_NOT_FOUND', 'Booking not found.');
    const expenses = await Expense.find({ bookingId: booking._id }).session(session);
    const payments = await linkedPayments([booking._id], expenses.map((e) => e._id), session);
    return impactFor(booking, expenses, payments);
  });
}

async function deleteBooking(bookingId, administrator = {}) {
  return atomic(async (session) => {
    // Deleting the parent takes the same write lock as child mutations. A
    // concurrent child writer either commits first (and is included on retry)
    // or observes the missing parent. The transaction rolls this back on error.
    const booking = await Booking.findOneAndDelete({ _id: id(bookingId) }, { session }).select('_id').lean();
    if (!booking) fail(404, 'BOOKING_NOT_FOUND', 'Booking not found.');
    const expenses = await Expense.find({ bookingId: booking._id }).select('_id').session(session).lean();
    const payments = await linkedPayments([booking._id], expenses.map((e) => e._id), session);
    const affectedRecords = [
      { collection: 'bookings', id: String(booking._id), action: 'delete' },
      ...expenses.map((e) => ({ collection: 'expenses', id: String(e._id), action: 'delete' })),
    ];
    const bookingIds = new Set([String(booking._id)]);
    const expenseIds = new Set(expenses.map((e) => String(e._id)));
    const paymentWrites = [];
    for (const payment of payments) {
      const change = paymentChange(payment, bookingIds, expenseIds);
      if (!change) continue;
      if (change.action === 'delete') paymentWrites.push({ deleteOne: { filter: { _id: payment._id } } });
      else paymentWrites.push({ updateOne: { filter: { _id: payment._id }, update: { $set: change.set, $unset: change.unset } } });
      affectedRecords.push(change);
    }
    // Do not parallelize commands on a MongoDB transaction session.
    if (paymentWrites.length) await CashEntry.bulkWrite(paymentWrites, { session, ordered: false });
    if (expenses.length) await Expense.deleteMany({ bookingId: booking._id }, { session });
    await CleanupLog.create([{ action: 'delete-booking', administrator: { id: String(administrator._id || administrator.id || ''), email: administrator.email || '' }, affectedRecords }], { session });
    return { message: 'Booking and associated financial entries deleted.', bookingId: String(booking._id) };
  });
}

const bookingFields = ['name', 'clientName', 'totalClientPayment', 'clientPaidAmount', 'date', 'invoiceNumber',
  'paymentMode', 'paymentDate', 'bankName', 'paymentReference', 'remarks', 'vendorName'];
const expenseFields = ['vendorName', 'amount', 'paidAmount', 'date', 'billDate', 'billNumber', 'notes', 'paymentMode',
  'bankName', 'paymentDate', 'inputGst', 'inputCgst', 'inputSgst', 'inputIgst', 'tdsAmount', 'category', 'description', 'baseAmount', 'transactionRef'];
const pick = (data, fields) => Object.fromEntries(fields.filter((key) => data[key] !== undefined).map((key) => [key, data[key]]));

const cleanVendor = (name) => typeof name === 'string' ? name.trim().replace(/\s+/g, ' ') : '';
async function resolveVendor(data, session, { create = false } = {}) {
  const name = cleanVendor(data.vendorName);
  if (!name || name.length > 200) fail(400, 'VENDOR_REQUIRED', 'Enter a vendor name of up to 200 characters.');
  if (data.vendorId) {
    const vendor = await Vendor.findById(id(data.vendorId)).session(session);
    if (!vendor || cleanVendor(vendor.name).toLowerCase() !== name.toLowerCase()) fail(400, 'VENDOR_CHANGED', 'The selected vendor changed. Select the vendor again.');
    return { vendorName: vendor.name, vendorId: vendor._id };
  }
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  let vendor = await Vendor.findOne({ name: new RegExp(`^${escaped}$`, 'i') }).session(session);
  // The existing expense workflow registers genuinely new payees after a
  // successful save. Autocomplete itself never creates directory records.
  if (!vendor && create) [vendor] = await Vendor.create([{ name }], { session });
  return { vendorName: vendor?.name || name, vendorId: vendor?._id };
}

async function saveBooking(bookingId, data) {
  // Validate raw input before Mongoose can coerce null/booleans/empty strings.
  for (const field of ['totalClientPayment', 'clientPaidAmount']) {
    if (!Object.hasOwn(data, field)) continue;
    const value = data[field];
    const raw = ['number', 'string'].includes(typeof value) ? String(value).trim() : '';
    const numeric = Number(raw);
    if (!/^\d+(?:\.\d{1,2})?$/.test(raw) || !Number.isFinite(numeric) || numeric < 0 ||
        numeric > 999999999999.99 || (field === 'totalClientPayment' && numeric === 0)) {
      fail(400, 'INVALID_AMOUNT', 'Enter a positive booking value and nonnegative receipts in INR, with at most 2 decimal places (maximum 999999999999.99).');
    }
  }
  const save = async (session) => {
    const booking = bookingId ? await Booking.findById(id(bookingId)).session(session) : new Booking();
    if (!booking) fail(404, 'BOOKING_NOT_FOUND', 'Booking not found.');
    if (bookingId && data.financeRevision !== undefined && data.financeRevision !== (booking.financeRevision || 0)) {
      fail(409, 'BOOKING_CHANGED', 'This booking changed since you opened it. Reload the latest booking before saving again.');
    }
    const history = bookingId && protectedBooking(booking);
    const received = Number(booking.clientPaidAmount || 0);
    if (bookingId && data.clientPaidAmount !== undefined && Number(data.clientPaidAmount) < received) {
      fail(409, 'PAYMENT_REVERSAL_REQUIRED', 'Recorded customer receipts cannot be reduced through editing. Use an explicitly confirmed refund/reversal workflow.');
    }
    for (const field of ['invoiceNumber', 'paymentReference', 'paymentDate']) {
      if (bookingId && booking[field] && data[field] !== undefined && !data[field]) {
        fail(409, 'DOCUMENT_REVERSAL_REQUIRED', 'Recorded invoice/payment references cannot be cleared through editing. A confirmed reversal is required.');
      }
    }
    booking.set(pick(data, bookingFields));
    if (Object.hasOwn(data, 'vendorName') || Object.hasOwn(data, 'vendorId')) {
      const vendorName = data.vendorName ?? booking.vendorName;
      booking.set(cleanVendor(vendorName) ? await resolveVendor({ ...data, vendorName }, session) : { vendorName: '', vendorId: undefined });
    }
    booking.totalClientPayment = amount(booking.totalClientPayment, 'Booking value');
    booking.clientPaidAmount = amount(booking.clientPaidAmount || 0, 'Customer receipts');
    if (booking.clientPaidAmount > booking.totalClientPayment) fail(400, 'OVERPAYMENT', 'Booking value cannot be less than recorded receipts.');
    booking.hasFinancialActivity = Boolean(history || protectedBooking(booking));
    booking.paymentStatus = status(booking.totalClientPayment, booking.clientPaidAmount);
    booking.financeRevision = (booking.financeRevision || 0) + 1;
    await booking.save(bookingId ? { session } : { w: 'majority' });
    return booking;
  };
  // Creation writes only one document. MongoDB inserts are already atomic;
  // majority acknowledgement confirms persistence without a transaction commit.
  return bookingId ? atomic(save) : save(null);
}

async function markInvoiceIssued(bookingId) {
  return atomic(async (session) => {
    const booking = await lockBooking(bookingId, session);
    booking.invoiceIssuedAt ||= new Date();
    booking.hasFinancialActivity = true;
    // lockBooking returns the pre-update document; avoid overwriting its revision.
    await Booking.updateOne({ _id: booking._id }, { $set: { invoiceIssuedAt: booking.invoiceIssuedAt, hasFinancialActivity: true } }, { session });
    return booking;
  });
}

async function saveExpense(expenseId, data, source = 'independent', retriedVendor = false) {
  for (const field of ['amount', 'paidAmount', 'baseAmount', 'inputCgst', 'inputSgst', 'inputIgst', 'tdsAmount', 'inputGst']) {
    if (Object.hasOwn(data, field)) parseMoney(data[field], field);
  }
  return atomic(async (session) => {
    const expense = expenseId ? await Expense.findById(id(expenseId)).session(session) : new Expense({ bookingId: data.bookingId ? id(data.bookingId) : undefined, source });
    if (!expense) fail(404, 'EXPENSE_NOT_FOUND', 'Expense not found.');
    if (expenseId && data.bookingId !== undefined && String(expense.bookingId) !== String(data.bookingId)) {
      fail(409, 'IMMUTABLE_LINK', 'A financial record cannot be moved to another booking.');
    }
    if (expense.bookingId) await lockBooking(expense.bookingId, session);
    else if (source === 'booking-generated') fail(400, 'BOOKING_REQUIRED', 'A booking is required for booking costs.');
    const history = expenseId && protectedExpense(expense);
    if (expenseId && data.paidAmount !== undefined && Number(data.paidAmount) < Number(expense.paidAmount || 0)) {
      fail(409, 'PAYMENT_REVERSAL_REQUIRED', 'Recorded vendor payments cannot be reduced through editing. Use an explicitly confirmed reversal workflow.');
    }
    for (const field of ['billNumber', 'billDate', 'transactionRef', 'paymentDate']) {
      if (expenseId && expense[field] && data[field] !== undefined && !data[field]) {
        fail(409, 'DOCUMENT_REVERSAL_REQUIRED', 'Recorded bill/payment references cannot be cleared through editing. A confirmed reversal is required.');
      }
    }
    const basis = expense.amountBasis || (expense.baseAmount > 0 ? 'base-gst' : 'direct');
    if (Object.hasOwn(data, 'baseAmount') && expense.inputGst > 0 && !sumMoney(expense.inputCgst, expense.inputSgst, expense.inputIgst) &&
        !sumMoney(data.inputCgst, data.inputSgst, data.inputIgst)) {
      fail(400, 'GST_BREAKDOWN_REQUIRED', 'This legacy bill has unallocated GST. Enter its CGST, SGST or IGST breakdown before saving itemized amounts.');
    }
    expense.set(pick(data, expenseFields));
    const itemized = data.amountBasis === 'base-gst' || Number(data.baseAmount) > 0 || (!expenseId && Object.hasOwn(data, 'baseAmount')) ||
      ['inputCgst', 'inputSgst', 'inputIgst', 'tdsAmount'].some((key) => Number(data[key]) > 0 && Object.hasOwn(data, 'baseAmount'));
    expense.amountBasis = itemized ? 'base-gst' : expenseId ? basis : 'direct';
    for (const field of ['baseAmount', 'inputCgst', 'inputSgst', 'inputIgst', 'tdsAmount', 'inputGst', 'paidAmount']) expense[field] = amount(expense[field] || 0, field);
    if (expense.amountBasis === 'base-gst' || ['inputCgst', 'inputSgst', 'inputIgst'].some((key) => Object.hasOwn(data, key))) {
      expense.inputGst = sumMoney(expense.inputCgst, expense.inputSgst, expense.inputIgst);
    }
    expense.amount = expense.amountBasis === 'base-gst' ? parseMoney(sumMoney(expense.baseAmount, expense.inputGst, expense.tdsAmount), 'Whole amount') : amount(expense.amount, 'Vendor cost');
    if (expense.amountBasis === 'direct' && Object.hasOwn(data, 'tdsAmount') && expense.tdsAmount > 0) fail(400, 'BASE_REQUIRED', 'Enter the base amount to itemize TDS on this legacy expense.');
    if (expense.paidAmount > expense.amount) fail(400, 'OVERPAYMENT', 'Vendor cost cannot be less than recorded payments.');
    if (expense.inputGst > expense.amount) fail(400, 'INVALID_GST', 'Input GST cannot exceed the vendor cost.');
    expense.set(await resolveVendor({ vendorName: expense.vendorName, vendorId: data.vendorId || (!Object.hasOwn(data, 'vendorName') ? expense.vendorId : undefined) }, session, { create: true }));
    expense.hasFinancialActivity = Boolean(history || protectedExpense(expense));
    expense.paymentStatus = status(expense.amount, expense.paidAmount);
    await expense.save({ session });
    return expense;
  }).catch((error) => {
    if (!retriedVendor && error.code === 11000 && (error.keyPattern?.normalizedName || error.keyPattern?.name)) return saveExpense(expenseId, data, source, true);
    throw error;
  });
}

async function deleteExpense(expenseId) {
  return atomic(async (session) => {
    const expense = await Expense.findById(id(expenseId)).session(session);
    if (!expense) fail(404, 'EXPENSE_NOT_FOUND', 'Expense not found.');
    if (expense.bookingId) await lockBooking(expense.bookingId, session);
    if (protectedExpense(expense)) fail(409, 'CANCELLATION_REQUIRED', 'Payments or bills are recorded. An explicitly confirmed cancellation/reversal is required.');
    await Expense.deleteOne({ _id: expense._id }, { session });
    return { message: 'Expense deleted.' };
  });
}

async function saveCashEntry(entryId, data) {
  return atomic(async (session) => {
    const entry = entryId ? await CashEntry.findById(id(entryId)).session(session) : new CashEntry();
    if (!entry) fail(404, 'PAYMENT_NOT_FOUND', 'Cash entry not found.');
    const originalLinks = [entry, ...(entry.allocations || [])].map((link) => ({ bookingId: link.bookingId, expenseId: link.expenseId }));
    const fields = ['type', 'amount', 'date', 'depositDate', 'receivedFrom', 'depositedTo', 'receivedBy', 'bank', 'remarks'];
    if (data.amount !== undefined) data = { ...data, amount: parseMoney(data.amount, 'Cash amount', { positive: true }) };
    entry.set(pick(data, fields));
    // Link ownership is immutable through ordinary cash editing. The cash UI
    // has no link editor; initial links are validated and locked here.
    if (!entryId) {
      for (const field of ['bookingId', 'expenseId']) if (data[field]) entry[field] = id(data[field]);
      if (data.allocations !== undefined) {
        if (!Array.isArray(data.allocations) || data.allocations.length > 500) fail(400, 'INVALID_ALLOCATIONS', 'Provide valid payment allocations.');
        entry.allocations = data.allocations.map((a) => {
          if (!a.bookingId && !a.expenseId) fail(400, 'INVALID_ALLOCATIONS', 'Every allocation needs a booking or expense ID.');
          return { ...(a.bookingId ? { bookingId: id(a.bookingId) } : {}), ...(a.expenseId ? { expenseId: id(a.expenseId) } : {}), amount: parseMoney(a.amount, 'Allocation', { positive: true }) };
        });
      }
    }
    if (sumMoney(...(entry.allocations || []).map((a) => a.amount)) > entry.amount) fail(400, 'INVALID_ALLOCATIONS', 'Allocations cannot exceed the payment amount.');
    const lockIds = new Set();
    for (const link of [...originalLinks, entry, ...(entry.allocations || [])]) {
      if (link.bookingId) lockIds.add(String(link.bookingId));
      if (link.expenseId) {
        const expense = await Expense.findById(id(link.expenseId)).session(session);
        if (!expense) fail(400, 'EXPENSE_NOT_FOUND', 'Linked expense not found.');
        // Touch the expense as well as its parent to serialize standalone
        // expense cleanup with insertion of a linked payment.
        await Expense.updateOne({ _id: expense._id }, { $inc: { __v: 1 } }, { session });
        if (link.bookingId && String(link.bookingId) !== String(expense.bookingId)) fail(400, 'INVALID_ALLOCATIONS', 'Payment booking and expense references do not match.');
        if (expense.bookingId) lockIds.add(String(expense.bookingId));
      }
    }
    for (const bookingId of [...lockIds].sort()) await lockBooking(bookingId, session);
    await entry.save({ session });
    return entry;
  });
}

function sendFinanceError(res, error) {
  const statusCode = error.status || (['ValidationError', 'CastError'].includes(error.name) ? 400 : 500);
  return res.status(statusCode).json({ code: error.code || 'FINANCIAL_CHANGE_FAILED',
    message: error.status || statusCode === 400 ? error.message : 'Financial change failed. No changes were saved.',
    ...(error.impact ? { impact: error.impact } : {}) });
}

module.exports = { deletionImpact, deleteBooking, saveBooking, saveExpense, deleteExpense, saveCashEntry, markInvoiceIssued, sendFinanceError, impactFor, atomic, lockBooking };
