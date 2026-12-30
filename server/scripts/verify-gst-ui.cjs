// Disposable browser regression; fixture() clears real Mongo configuration.
// Run after the client build, passing an installed Playwright module path.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { fixture } = require('./measure-performance.cjs');
const finance = require('../services/bookingFinance');
const Booking = require('../models/Booking');
const Expense = require('../models/Expense');
const GstSettings = require('../models/GstSettings');
const GstFiling = require('../models/GstFiling');
const CashEntry = require('../models/CashEntry');
const ExcelJS = require('../../client/node_modules/exceljs');

async function run() {
  const { chromium } = require(process.argv[2] || 'playwright');
  const output = path.resolve(process.argv[3] || '.local/gst-qa');
  fs.mkdirSync(output, { recursive: true });
  const f = await fixture({ port: 4176, compress: true });
  let browser;
  const errors = [], checks = [];
  try {
    const now = new Date();
    const booking = await finance.saveBooking(null, { name: 'Separate GST regression', clientName: 'GST fixture', totalClientPayment: 50000, date: now });
    await finance.saveExpense(null, { bookingId: booking._id, vendorName: 'GST vendor', baseAmount: 48000, inputCgst: 250, inputSgst: 250, tdsAmount: 1000, paidAmount: 20000, date: now });
    const snapshot = async () => JSON.stringify(await Promise.all([Booking, Expense, GstSettings, GstFiling, CashEntry].map((model) => model.find().sort({ _id: 1 }).lean())));
    const before = await snapshot();
    const { gstCenterData, gstSummaryRows } = await import(pathToFileURL(path.resolve(__dirname, '../../client/src/lib/reportInsights.js')));
    const allBookings = await Booking.find().lean(), allExpenses = await Expense.find().lean();
    const gst = gstCenterData(allBookings, allExpenses);
    browser = await chromium.launch({ channel: 'chrome', headless: true });
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, serviceWorkers: 'block' });
    await context.addCookies([{ name: f.cookieName, value: encodeURIComponent(f.cookieValue), url: f.origin, httpOnly: true, sameSite: 'Lax' }]);
    const page = await context.newPage();
    page.on('pageerror', (e) => errors.push(e.message));
    const noNet = async () => assert.doesNotMatch(await page.locator('.app-main').innerText(), /Net GST|Net CGST|Net SGST|Net IGST|Profit excluding GST|carried forward/i);
    const summary = page.getByRole('region', { name: 'GST summary', exact: true });
    const summaryMatches = async (expected) => {
      await summary.waitFor();
      const format = (n) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: Number.isInteger(n) ? 0 : 2 }).format(n);
      assert.deepEqual(await summary.locator('.summary-value').allTextContents(), [format(expected.output), format(expected.input)]);
      for (const side of ['output', 'input']) {
        const note = await summary.locator('.summary-note').nth(side === 'output' ? 0 : 1).innerText();
        for (const component of ['Cgst', 'Sgst', 'Igst']) assert.ok(note.includes(`${component.toUpperCase()} ${format(expected[`${side}${component}`])}`), note);
      }
    };
    const download = async (name, filename, role = 'button') => {
      const pending = page.waitForEvent('download');
      await page.getByRole(role, { name, exact: true }).click();
      const result = await pending;
      const file = path.join(output, filename);
      await result.saveAs(file);
      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.readFile(file);
      return workbook;
    };
    const gstSheetMatches = (sheet) => {
      const actual = [];
      sheet.eachRow((row, i) => { if (i > 2) actual.push({ metric: row.getCell(1).value, value: row.getCell(2).value }); });
      assert.deepEqual(actual, gstSummaryRows(gst));
    };

    await page.goto(`${f.origin}/app/bookings/${booking._id}`, { waitUntil: 'networkidle' });
    const tax = page.locator('.tax-breakdown');
    await tax.waitFor();
    assert.equal(await page.getByText('Whole amount margin', { exact: true }).locator('..').locator('p').nth(1).innerText(), '₹500');
    for (const text of ['Output GST', 'Output CGST', 'Output SGST', 'Output IGST', 'Input GST', 'Input CGST', 'Input SGST', 'Input IGST', '₹76.27', '₹38.14', '₹38.13', '₹500']) assert.ok((await tax.innerText()).includes(text), text);
    await noNet();
    checks.push('Booking details show the unchanged ₹500 margin, ₹76.27 Output GST and ₹500 Input GST with all components.');

    await page.goto(`${f.origin}/app`, { waitUntil: 'networkidle' });
    const overview = await page.evaluate(async () => (await (await fetch(`/api/bookings/overview?timeZone=${encodeURIComponent(Intl.DateTimeFormat().resolvedOptions().timeZone)}`)).json()));
    const key = `${now.getFullYear()}-${now.getMonth()}`;
    await summaryMatches(overview.gstTrend.find((row) => row.key === key));
    await noNet();
    checks.push('Dashboard uses separate monthly GST streams from its bounded aggregate response.');

    await page.goto(`${f.origin}/app/gst`, { waitUntil: 'networkidle' });
    await page.locator('.app-select:visible').first().getByRole('button').click();
    await page.getByRole('option', { name: 'Lifetime', exact: true }).click();
    await summaryMatches(gst);
    await page.getByRole('region', { name: 'GST filing deadlines', exact: true }).waitFor();
    await noNet();
    gstSheetMatches((await download('Export GST Summary', 'gst-summary.xlsx')).getWorksheet('Summary'));
    checks.push('GST page and downloaded GST workbook show separate totals and all six components; filing deadlines remain.');

    await page.goto(`${f.origin}/app/reports`, { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: 'GST', exact: true }).click();
    await summaryMatches(gst);
    await noNet();
    const workbook = await download('Export Workbook', 'reports.xlsx');
    gstSheetMatches(workbook.getWorksheet('GST Summary'));
    const pnl = workbook.getWorksheet('P&L Summary');
    const expectedMargin = allBookings.reduce((sum, b) => sum + Math.round(b.totalClientPayment * 100), 0) / 100 - allExpenses.reduce((sum, e) => sum + Math.round(e.amount * 100), 0) / 100;
    let margin;
    pnl.eachRow((row) => { if (row.getCell(1).value === 'Whole amount margin') margin = row.getCell(2).value; });
    assert.equal(margin, expectedMargin);
    assert.doesNotMatch(JSON.stringify(workbook.model), /Net GST|Net CGST|Net SGST|Net IGST|Profit excluding GST/i);
    checks.push('Report GST tab and actual monthly workbook retain separate GST and the existing whole amount margin.');

    await page.goto(`${f.origin}/app/bookings`, { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: 'Export', exact: true }).click();
    const service = (await download(/Service Tax Report/, 'service-tax.xlsx', 'menuitem')).getWorksheet('Service Tax Report');
    assert.equal(service.getCell('C1').value, 'Output GST');
    assert.equal(service.getCell('G1').value, 'Input GST');
    let serviceRow;
    service.eachRow((row, i) => { if (i > 2 && row.getCell(1).value === 50000) serviceRow = row.values.slice(1); });
    assert.deepEqual(serviceRow, [50000, 500, 7627.12, 3813.56, 3813.56, 0, 500, 250, 250, 0]);
    checks.push('Service Tax workbook keeps its existing individual GST formulas and exports the unchanged whole amount margin.');

    for (const route of ['app', 'app/gst', 'app/reports?tab=gst', `app/bookings/${booking._id}`]) {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(`${f.origin}/${route}`, { waitUntil: 'networkidle' });
      await noNet();
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), route);
      assert.ok(await page.locator('.gst-summary .summary-value').evaluateAll((values) => values.every((value) => {
        const range = document.createRange();
        range.selectNodeContents(value);
        return range.getClientRects().length === 1;
      })), 'GST totals must remain on one line on mobile');
      await page.screenshot({ path: path.join(output, `${route.replace(/[^a-z0-9]/gi, '-')}-mobile.png`), fullPage: true });
    }
    checks.push('All four surfaces fit a 390px mobile viewport without horizontal page overflow.');
    assert.equal(await snapshot(), before, 'Viewing and exporting never changes financial, GST, TDS, cash or filing records');
    assert.deepEqual(errors, []);
    checks.push('Browser has no uncaught errors; source financial and filing records are unchanged.');
    fs.writeFileSync(path.join(output, 'results.json'), JSON.stringify({ checks, errors }, null, 2));
    console.log(JSON.stringify({ checks, errors }, null, 2));
  } finally { await browser?.close(); await f.close(); }
}
run().catch((error) => { console.error(error); process.exitCode = 1; });
