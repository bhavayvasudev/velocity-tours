import { sumMoney, subtractMoney } from './money.js';
import { taxComponents } from './gst.js';

export function expenseAccountingCost(expense) {
  return subtractMoney(expense.amount, sumMoney(expense.inputGst, expense.tdsAmount));
}
export function financialSummary(bookings, expenses) {
  const revenue = sumMoney(...bookings.map((b) => b.totalClientPayment));
  const wholeAmount = sumMoney(...expenses.map((e) => e.amount));
  const outputGst = sumMoney(...bookings.map((b) => taxComponents(b.totalClientPayment).totalTax));
  const inputGst = sumMoney(...expenses.map((e) => e.inputGst));
  const tds = sumMoney(...expenses.map((e) => e.tdsAmount));
  const netRevenue = subtractMoney(revenue, outputGst);
  const accountingExpenses = subtractMoney(wholeAmount, sumMoney(inputGst, tds));
  return { revenue, wholeAmount, outputGst, inputGst, tds, netRevenue, accountingExpenses,
    wholeAmountMargin: subtractMoney(revenue, wholeAmount), accountingProfit: subtractMoney(netRevenue, accountingExpenses) };
}
