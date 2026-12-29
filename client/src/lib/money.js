// Formatting is hot in tables/charts: construct Intl formatters once per module.
const whole = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });
const paise = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 2, maximumFractionDigits: 2 });
export function formatMoney(value) {
  const amount = Number(value || 0);
  return (Number.isInteger(amount) ? whole : paise).format(amount);
}

export const toPaise = (value) => Math.round(Number(value || 0) * 100);
export const sumMoney = (...values) => values.reduce((sum, value) => sum + toPaise(value), 0) / 100;
export const subtractMoney = (total, paid) => (toPaise(total) - toPaise(paid)) / 100;
export const validMoney = (value) => ['number', 'string'].includes(typeof value) && /^\d+(?:\.\d{1,2})?$/.test(String(value).trim()) && Number(value) <= 999999999999.99;
