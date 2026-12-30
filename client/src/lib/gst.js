import { toPaise, subtractMoney } from './money.js';

// Split an 18%-inclusive amount, retaining the existing paise precision.
export function taxComponents(inclusiveAmount) {
  const paise = toPaise(inclusiveAmount);
  const sign = paise < 0 ? -1 : 1;
  const absolute = BigInt(Math.abs(paise));
  const basePaise = Number((absolute * 100n + 59n) / 118n) * sign;
  const taxPaise = paise - basePaise;
  const cgstPaise = Math.round(taxPaise / 2);
  return { base: basePaise / 100, totalTax: taxPaise / 100, cgst: cgstPaise / 100, sgst: (taxPaise - cgstPaise) / 100 };
}

// Output GST applies to each booking's inclusive margin. Use all linked
// vendor whole amounts, regardless of bill date, payment or report filters.
export function bookingTaxRows(bookings, expenses) {
  const costPaise = new Map();
  for (const expense of expenses) {
    if (!expense.bookingId) continue;
    const key = String(expense.bookingId);
    costPaise.set(key, (costPaise.get(key) || 0) + toPaise(expense.amount));
  }
  return bookings.map((booking) => {
    const margin = subtractMoney(booking.totalClientPayment, (costPaise.get(String(booking._id)) || 0) / 100);
    return { ...booking, margin, tax: taxComponents(margin) };
  });
}
