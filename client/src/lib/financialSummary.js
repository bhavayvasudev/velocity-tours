import { sumMoney, subtractMoney } from './money.js';
import { bookingTaxRows } from './gst.js';

export function financialSummary(bookings, expenses, marginExpenses = expenses) {
  const revenue = sumMoney(...bookings.map((b) => b.totalClientPayment));
  const wholeAmount = sumMoney(...expenses.map((e) => e.amount));
  const outputGst = sumMoney(...bookingTaxRows(bookings, marginExpenses).map((b) => b.tax.totalTax));
  const inputGst = sumMoney(...expenses.map((e) => e.inputGst));
  const tds = sumMoney(...expenses.map((e) => e.tdsAmount));
  return { revenue, wholeAmount, outputGst, inputGst, tds,
    wholeAmountMargin: subtractMoney(revenue, wholeAmount) };
}
