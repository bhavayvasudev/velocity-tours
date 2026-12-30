import { test } from 'node:test';
import assert from 'node:assert/strict';
import { expenseTotals, expenseToForm } from '../src/lib/expenseAmounts.js';
import { sumMoney, subtractMoney, validMoney } from '../src/lib/money.js';
import { taxComponents } from '../src/lib/gst.js';
import { financialSummary } from '../src/lib/financialSummary.js';
import { buildTrendData } from '../src/lib/analytics.js';
import { gstCenterData, categoryProfitBreakdown } from '../src/lib/reportInsights.js';

test('expense whole amount adds every component including TDS, with exact paise', () => {
  assert.deepEqual(expenseTotals({ baseAmount: 10000, inputCgst: 900, inputSgst: 900, inputIgst: 0, tdsAmount: 200 }), { inputGst: 1800, amount: 12000 });
  assert.deepEqual(expenseTotals({ baseAmount: '0.10', inputCgst: '0.20', inputSgst: '0.30', tdsAmount: '0.05' }), { inputGst: 0.5, amount: 0.65 });
  assert.deepEqual(expenseTotals({ baseAmount: 12.45, inputIgst: 2.24, tdsAmount: 0.31 }), { inputGst: 2.24, amount: 15 });
  assert.deepEqual(expenseTotals({ baseAmount: 100.75 }), { inputGst: 0, amount: 100.75 });
});
test('legacy edit values preserve whole amount and unallocated GST, while current bills preserve all five components', () => {
  assert.equal(expenseToForm({ amount: 100.75 }).baseAmount, 100.75);
  const legacy = expenseToForm({ amount: 118.25, inputGst: 18.25, baseAmount: 0 });
  assert.equal(legacy.baseAmount, 100);
  assert.equal(legacy.legacyUnallocatedGst, 18.25);
  const modern = expenseToForm({ amountBasis: 'base-gst', baseAmount: 100, inputIgst: 18, inputGst: 18, tdsAmount: 2, amount: 120 });
  assert.deepEqual(expenseTotals(modern), { inputGst: 18, amount: 120 });
});
test('paise arithmetic and monetary validation avoid binary float overprecision', () => {
  assert.equal(sumMoney(0.1, 0.2), 0.3);
  assert.equal(subtractMoney(0.3, 0.2), 0.1);
  for (const value of [null, '', true, -1, 1.005, '1e2', Infinity, 1000000000000]) assert.equal(validMoney(value), false, String(value));
  for (const value of [0, '0.25', 12450.75, '1234.50']) assert.equal(validMoney(value), true);
});
test('GST splits retain paise and reconcile base, CGST and SGST to the original amount', () => {
  for (const amount of [0.01, 0.25, 118, 12450.75, 23600.75, 999999999999.99]) {
    const tax = taxComponents(amount);
    assert.equal(sumMoney(tax.cgst, tax.sgst), tax.totalTax);
    assert.equal(sumMoney(tax.base, tax.totalTax), amount);
  }
  assert.equal(taxComponents(23600.75).totalTax, 3600.11);
});
test('whole amount, cash payments, GST, TDS and accounting profit remain distinct across reports and trends', () => {
  const bookings = [{ _id: 'booking', name: 'Flight', totalClientPayment: 23600, date: '2026-12-15' }];
  const expenses = [{ bookingId: 'booking', vendorName: 'RIYA', ...expenseTotals({ baseAmount: 10000, inputCgst: 900, inputSgst: 900, tdsAmount: 200 }), inputCgst: 900, inputSgst: 900, tdsAmount: 200, paidAmount: 1000, date: '2026-12-15' }];
  const summary = financialSummary(bookings, expenses);
  assert.equal(summary.wholeAmount, 12000);
  assert.equal(summary.wholeAmountMargin, 11600);
  assert.equal(summary.accountingExpenses, 10000);
  assert.equal(summary.accountingProfit, 11830.51);
  assert.equal(summary.tds, 200);
  assert.equal(buildTrendData(bookings, expenses)[0].accountingProfit, summary.accountingProfit);
  assert.equal(categoryProfitBreakdown(bookings, expenses)[0].profit, summary.accountingProfit);
  const gst = gstCenterData(bookings, expenses);
  assert.equal(gst.input, 1800);
  assert.equal(gst.output, 1769.49);
  assert.equal(gst.payable, 0);
  assert.equal(gst.credit, 30.51);
});
