import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bookingTaxRows } from '../src/lib/gst.js';
import { financialSummary } from '../src/lib/financialSummary.js';
import { buildTrendData } from '../src/lib/analytics.js';
import { gstCenterData, categoryProfitBreakdown } from '../src/lib/reportInsights.js';
import { expenseTotals } from '../src/lib/expenseAmounts.js';
import { sumMoney } from '../src/lib/money.js';

const booking = { _id: 'booking', name: 'Flight', totalClientPayment: 50000, date: '2026-12-15' };
const expense = { bookingId: 'booking', vendorName: 'RIYA', amount: 49500, date: '2026-12-15' };

test('₹50,000 booking less ₹49,500 vendor whole amount restores 18%-inclusive margin Output GST', () => {
  // Before 369ca13, BookingDetails divided the margin by 1.18.
  // Retain current paise precision instead of the historical whole-rupee rounding.
  const [row] = bookingTaxRows([booking], [expense]);
  assert.equal(row.margin, 500);
  assert.deepEqual(row.tax, { base: 423.73, totalTax: 76.27, cgst: 38.14, sgst: 38.13 });
  const summary = financialSummary([booking], [expense]);
  assert.equal(summary.outputGst, 76.27);
  assert.equal(summary.wholeAmountMargin, 500);
  assert.equal(summary.accountingProfit, 423.73);
  const gst = gstCenterData([booking], [expense]);
  assert.equal(gst.outputCgst, 38.14);
  assert.equal(gst.outputSgst, 38.13);
  assert.equal(gst.output, summary.outputGst);
  assert.equal(gst.payable, 76.27);
  assert.equal(buildTrendData([booking], [expense])[0].accountingProfit, 423.73);
  assert.equal(categoryProfitBreakdown([booking], [expense])[0].profit, 423.73);
});

test('recorded Input GST, TDS, vendor whole amount and paid amount stay unchanged', () => {
  const bill = { ...expense, baseAmount: 48000, inputCgst: 250, inputSgst: 250, inputGst: 500, tdsAmount: 1000, paidAmount: 20000 };
  const snapshot = structuredClone(bill);
  assert.equal(expenseTotals(bill).amount, 49500);
  const summary = financialSummary([booking], [bill]);
  const gst = gstCenterData([booking], [bill]);
  assert.equal(summary.outputGst, 76.27);
  assert.equal(summary.inputGst, 500);
  assert.equal(summary.tds, 1000);
  assert.equal(summary.wholeAmount, 49500);
  assert.equal(summary.accountingExpenses, 48000);
  assert.equal(summary.accountingProfit, 1923.73);
  assert.equal(gst.netGst, -423.73);
  assert.equal(gst.inputCgst, 250);
  assert.equal(gst.inputSgst, 250);
  assert.equal(gst.credit, 423.73);
  assert.deepEqual(bill, snapshot);
});

test('period and vendor filters cannot inflate margin GST by excluding linked costs', () => {
  const bills = [
    { ...expense, amount: 20000, inputGst: 200, date: '2026-11-01' },
    { ...expense, vendorName: 'TBO', amount: 29500, inputGst: 300, date: '2027-01-01' },
    { bookingId: 'different-booking', amount: 999999, inputGst: 25 },
    { amount: 1000, inputGst: 10 },
  ];
  const gst = gstCenterData([booking], [], bills);
  assert.equal(gst.output, 76.27);
  assert.equal(gst.input, 0, 'Input GST still uses only the supplied input-period bills');
  assert.equal(gstCenterData([booking], [bills[0]], bills).input, 200);
  assert.equal(financialSummary([booking], [bills[0]], bills).outputGst, 76.27);
  assert.equal(categoryProfitBreakdown([booking], [bills[0]], bills)[0].revenue, 49923.73);
  assert.equal(buildTrendData([booking], [bills[0]], { marginExpenses: bills })[0].accountingRevenue, 49923.73);
});

test('GST rounds once per booking across multiple bills and preserves zero and loss margins', () => {
  const bookings = [
    { ...booking, _id: 'a', totalClientPayment: 1 },
    { ...booking, _id: 'b', totalClientPayment: 1 },
    { ...booking, _id: 'zero', totalClientPayment: 10 },
    { ...booking, _id: 'loss', totalClientPayment: 50000 },
    { ...booking, _id: 'no-cost', totalClientPayment: 118 },
  ];
  const bills = [
    { bookingId: 'a', amount: 0.01 }, { bookingId: 'a', amount: 0.01 },
    { bookingId: 'b', amount: 0.02 }, { bookingId: 'zero', amount: 10 },
    { bookingId: 'loss', amount: 50500 },
  ];
  const rows = bookingTaxRows(bookings, bills);
  assert.deepEqual(rows.map((row) => row.tax.totalTax), [0.15, 0.15, 0, -76.27, 18]);
  for (const row of rows) {
    assert.equal(sumMoney(row.tax.cgst, row.tax.sgst), row.tax.totalTax);
    assert.equal(sumMoney(row.tax.base, row.tax.totalTax), row.margin);
  }
  assert.equal(gstCenterData(bookings, bills).output, -57.97);
});
