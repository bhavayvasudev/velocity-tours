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
module.exports = { parseMoney, toPaise, sumMoney, MAX_AMOUNT, taxComponents };
