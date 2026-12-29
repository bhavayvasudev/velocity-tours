import { sumMoney, subtractMoney } from './money.js';
export const expenseAmountFields = ['baseAmount', 'inputCgst', 'inputSgst', 'inputIgst', 'tdsAmount'];
export function expenseTotals(values) {
  const inputGst = sumMoney(values.inputCgst, values.inputSgst, values.inputIgst);
  return { inputGst, amount: sumMoney(values.baseAmount, inputGst, values.tdsAmount) };
}
export function expenseToForm(expense = {}) {
  const cgst = expense.inputCgst || 0, sgst = expense.inputSgst || 0, igst = expense.inputIgst || 0;
  const componentGst = sumMoney(cgst, sgst, igst);
  const legacyUnallocatedGst = !componentGst && expense.inputGst > 0 ? expense.inputGst : 0;
  const structured = expense.amountBasis === 'base-gst' || expense.baseAmount > 0;
  return { ...expense, vendorName: expense.vendorName || '', vendorId: expense.vendorId || '',
    baseAmount: structured ? expense.baseAmount : expense.amount === undefined ? '' : subtractMoney(expense.amount || 0, sumMoney(expense.inputGst || componentGst, expense.tdsAmount)),
    inputCgst: cgst, inputSgst: sgst, inputIgst: igst, tdsAmount: expense.tdsAmount || 0, legacyUnallocatedGst,
    paidAmount: expense.paidAmount || 0,
    date: expense.date ? new Date(expense.date).toISOString().slice(0, 10) : new Date().toISOString().slice(0, 10),
    billDate: expense.billDate ? new Date(expense.billDate).toISOString().slice(0, 10) : '',
    paymentDate: expense.paymentDate ? new Date(expense.paymentDate).toISOString().slice(0, 10) : '' };
}
