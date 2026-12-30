import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gstCenterData, gstSummaryRows, categoryProfitBreakdown } from '../src/lib/reportInsights.js';
import { financialSummary } from '../src/lib/financialSummary.js';
import { buildTrendData, monthlyComparison } from '../src/lib/analytics.js';
import { monthlyWorkbookSheets } from '../src/lib/reportExports.js';
import { serviceTaxReportRows } from '../src/lib/serviceTaxReport.js';

const booking = { _id: 'b', name: 'Flight', totalClientPayment: 50000, date: '2026-12-15' };

test('service tax report preserves its individual GST formulas and uses the existing whole amount margin', () => {
  const costs = new Map([['b', { totalVendorCost: 49500, inputGst: 500, inputCgst: 250, inputSgst: 250, tdsAmount: 1000 }]]);
  const before = structuredClone({ booking, costs });
  assert.deepEqual(serviceTaxReportRows([booking], costs), [{ income: 50000, profit: 500, outputGst: 7627.12, clientCGST: 3813.56, clientSGST: 3813.56, clientIGST: 0,
    inputGst: 500, vendorCGST: 250, vendorSGST: 250, vendorIGST: 0 }]);
  assert.deepEqual({ booking, costs }, before);
  assert.equal(serviceTaxReportRows([booking], new Map())[0].profit, 50000);
});

test('GST components and TDS cannot offset GST streams or change the existing whole amount margin', () => {
  for (const inputGst of [0, 50, 500, 5000]) {
    const bill = { bookingId: 'b', amount: 49500, inputGst, inputCgst: 0, inputSgst: 0, inputIgst: inputGst, tdsAmount: 1000, date: '2026-12-15' };
    const before = structuredClone({ booking, bill });
    const summary = financialSummary([booking], [bill]);
    const gst = gstCenterData([booking], [bill]);
    assert.deepEqual(gst, { output: 76.27, outputCgst: 38.14, outputSgst: 38.13, outputIgst: 0, input: inputGst, inputCgst: 0, inputSgst: 0, inputIgst: inputGst });
    assert.equal(summary.wholeAmountMargin, 500);
    assert.equal(summary.tds, 1000);
    assert.equal(categoryProfitBreakdown([booking], [bill])[0].profit, 500);
    const trend = buildTrendData([booking], [bill]);
    assert.equal(monthlyComparison(trend, new Date('2026-12-15')).thisMonth.profit, 500);
    assert.deepEqual({ booking, bill }, before);
  }
});

test('monthly workbook exports separate GST breakdowns and the existing whole amount margin', () => {
  const expenses = [{ bookingId: 'b', amount: 49500, inputGst: 500, inputIgst: 500, tdsAmount: 1000, date: '2026-12-15' }];
  const summary = financialSummary([booking], expenses);
  const gst = gstCenterData([booking], expenses);
  const sheets = monthlyWorkbookSheets({ periodLabel: 'December 2026', revenue: 50000, expenseTotal: 49500, profit: summary.wholeAmountMargin,
    financialSummary: summary, categoryProfit: categoryProfitBreakdown([booking], expenses), bookings: [booking], expenses, gst, customers: [], vendors: [], cashRows: [] });
  const rows = sheets.find((sheet) => sheet.sheetName === 'GST Summary').rows;
  assert.deepEqual(rows, [
    { metric: 'Output GST', value: 76.27 }, { metric: 'Output CGST', value: 38.14 }, { metric: 'Output SGST', value: 38.13 }, { metric: 'Output IGST', value: 0 },
    { metric: 'Input GST', value: 500 }, { metric: 'Input CGST', value: 0 }, { metric: 'Input SGST', value: 0 }, { metric: 'Input IGST', value: 500 },
  ]);
  assert.deepEqual(rows, gstSummaryRows(gst));
  const pnl = sheets.find((sheet) => sheet.sheetName === 'P&L Summary');
  assert.equal(pnl.rows.find((row) => row.metric === 'Whole amount margin').value, 500);
  assert.equal(pnl.rows.find((row) => row.metric === 'TDS separately recorded').value, 1000);
  assert.equal(sheets.find((sheet) => sheet.sheetName === 'Vendor Bills').rows, expenses);
  assert.doesNotMatch(JSON.stringify(sheets), /Net GST|Net CGST|Net SGST|Net IGST|excluding GST|carried forward/i);
});

test('legacy unallocated Input GST remains separate without inventing a component split', () => {
  const bill = { bookingId: 'b', amount: 49500, inputGst: 123.45 };
  const gst = gstCenterData([booking], [bill]);
  assert.equal(gst.input, 123.45);
  assert.equal(gst.inputCgst, 0);
  assert.equal(gst.inputSgst, 0);
  assert.equal(gst.inputIgst, 0);
  assert.equal(gst.output, 76.27);
  assert.deepEqual(gstCenterData([], []), { output: 0, outputCgst: 0, outputSgst: 0, outputIgst: 0, input: 0, inputCgst: 0, inputSgst: 0, inputIgst: 0 });
});
