const MAX_AMOUNT = 999999999999.99;
function parseMoney(value, label = 'Amount', { positive = false } = {}) {
  const raw = ['string', 'number'].includes(typeof value) ? String(value).trim() : '';
  const number = Number(raw);
  if (!/^\d+(?:\.\d{1,2})?$/.test(raw) || !Number.isFinite(number) || number > MAX_AMOUNT || (positive && number === 0)) {
    const error = new Error(`${label} must be ${positive ? 'positive' : 'nonnegative'}, with at most 2 decimal places (maximum ${MAX_AMOUNT}).`);
    Object.assign(error, { status: 400, code: 'INVALID_AMOUNT' });
    throw error;
  }
  const [whole, fraction = ''] = raw.split('.');
  return (Number(whole) * 100 + Number(fraction.padEnd(2, '0'))) / 100;
}
const toPaise = (number) => Math.round(Number(number || 0) * 100);
const sumMoney = (...values) => values.reduce((sum, value) => sum + toPaise(value), 0) / 100;
function taxComponents(value) {
  const paise = toPaise(value);
  const base = Number((BigInt(Math.abs(paise)) * 100n + 59n) / 118n) * (paise < 0 ? -1 : 1);
  const tax = paise - base;
  const cgst = Math.round(tax / 2);
  return { base: base / 100, totalTax: tax / 100, cgst: cgst / 100, sgst: (tax - cgst) / 100 };
}

// Match client/lib/gst.js: GST is included in each booking's margin,
// after subtracting all linked vendor whole amounts.
function bookingTaxRows(bookings, expenses) {
  const costPaise = new Map();
  for (const expense of expenses) {
    if (!expense.bookingId) continue;
    const key = String(expense.bookingId);
    costPaise.set(key, (costPaise.get(key) || 0) + toPaise(expense.amount));
  }
  return bookings.map((booking) => {
    const margin = sumMoney(booking.totalClientPayment, -(costPaise.get(String(booking._id)) || 0) / 100);
    return { ...booking, margin, tax: taxComponents(margin) };
  });
}
module.exports = { parseMoney, toPaise, sumMoney, MAX_AMOUNT, taxComponents, bookingTaxRows };
