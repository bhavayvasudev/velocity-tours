// Runs against a disposable local replica set and the built client only.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const mongoose = require('mongoose');
const { fixture } = require('./measure-performance.cjs');
const Booking = require('../models/Booking');
const Expense = require('../models/Expense');
const CashEntry = require('../models/CashEntry');
const User = require('../models/User');
const finance = require('../services/bookingFinance');

async function run() {
  const { chromium } = require(process.argv[2] || 'playwright');
  const f = await fixture();
  let browser;
  const errors = [];
  const checks = [];
  const output = path.resolve(__dirname, '../../performance/data-cleanup');
  fs.mkdirSync(output, { recursive: true });
  try {
    // These collections belong solely to fixture()'s in-memory database.
    await Booking.deleteMany({}); await Expense.deleteMany({}); await CashEntry.deleteMany({});
    const keep = await finance.saveBooking(null, { name: 'Keep this booking', clientName: 'Family', totalClientPayment: 1180 });
    const paid = await finance.saveBooking(null, { name: 'Mistaken paid booking', clientName: 'Family', totalClientPayment: 2360, clientPaidAmount: 2360, invoiceNumber: 'INV-LOCAL' });
    await finance.saveExpense(null, { bookingId: paid._id, vendorName: 'Local vendor', amount: 590, paidAmount: 590, billNumber: 'BILL-LOCAL' });
    const standalone = await finance.saveExpense(null, { vendorName: 'Office supplier', amount: 40 });
    const orphan = await Expense.create({ bookingId: new mongoose.Types.ObjectId(), vendorName: 'Orphan vendor', amount: 118, paidAmount: 118, inputGst: 18 });
    browser = await chromium.launch({ channel: 'chrome', headless: true });
    const context = await browser.newContext({ viewport: { width: 375, height: 667 }, serviceWorkers: 'block' });
    await context.addCookies([{ name: f.cookieName, value: encodeURIComponent(f.cookieValue), url: f.origin, httpOnly: true, sameSite: 'Lax' }]);
    const page = await context.newPage();
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(`${f.origin}/app/bookings/${paid._id}`, { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: 'More actions', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Delete booking', exact: true }).click();
    const dialog = page.locator('.app-modal');
    await dialog.getByRole('heading', { name: 'Delete booking?' }).waitFor();
    await dialog.getByText('Deleting internal records does not reverse actual bank transactions or statutory documents.').waitFor();
    assert.equal(await dialog.locator('dl').count(), 0);
    await page.setViewportSize({ width: 375, height: 667 });
    await page.screenshot({ path: path.join(output, 'delete-mobile.png') });
    await page.waitForFunction(() => !document.querySelector('.modal__container[data-entering]'));
    const fits = async () => page.locator('.app-modal').evaluate((element) => {
      const rect = element.getBoundingClientRect();
      const footer = element.querySelector('.modal__footer')?.getBoundingClientRect();
      return rect.left >= -1 && rect.right <= innerWidth + 1 && rect.top >= -1 && rect.bottom <= innerHeight + 1 && footer?.bottom <= innerHeight + 1;
    });
    assert.equal(await fits(), true, 'Deletion confirmation must fit a small screen');
    await page.screenshot({ path: path.join(output, 'delete-mobile.png') });
    await dialog.getByRole('button', { name: 'Delete Booking', exact: true }).click();
    await dialog.waitFor({ state: 'hidden' });
    assert.equal(await Booking.findById(paid._id), null);
    assert.equal(await Expense.countDocuments({ bookingId: paid._id }), 0);
    checks.push('Paid booking deletion warns, fits mobile and removes its associated expense.');

    await page.goto(`${f.origin}/app/settings`, { waitUntil: 'networkidle' });
    const cleanup = page.locator('section[aria-labelledby="cleanup-heading"]');
    await cleanup.getByRole('button', { name: 'Scan for issues', exact: true }).click();
    await cleanup.getByText('Orphan vendor · Expense', { exact: true }).waitFor();
    assert.equal(await cleanup.locator('input[type="checkbox"]').count(), 2, 'Expense and its embedded payment are reviewable');
    await cleanup.getByRole('button', { name: 'Select all confirmed orphans', exact: true }).click();
    await cleanup.getByText('2 selected', { exact: true }).waitFor();
    await page.setViewportSize({ width: 1440, height: 1000 });
    await cleanup.screenshot({ path: path.join(output, 'light.png'), animations: 'disabled' });
    await page.getByRole('radio', { name: 'Dark', exact: true }).check();
    await cleanup.screenshot({ path: path.join(output, 'dark.png'), animations: 'disabled' });
    await page.setViewportSize({ width: 375, height: 667 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await page.screenshot({ path: path.join(output, 'mobile.png'), fullPage: true, animations: 'disabled' });
    const downloadPromise = page.waitForEvent('download');
    await cleanup.getByRole('button', { name: 'Download backup', exact: true }).click();
    const download = await downloadPromise;
    const exported = JSON.parse(fs.readFileSync(await download.path(), 'utf8'));
    assert.equal(exported.records.expenses.length, 1);
    assert.equal(exported.records.expenses[0].paidAmount, 118);
    await cleanup.getByRole('button', { name: 'Clean selected records', exact: true }).click();
    await page.locator('.app-modal').getByRole('heading', { name: 'Clean selected records?' }).waitFor();
    await page.waitForFunction(() => !document.querySelector('.modal__container[data-entering]'));
    assert.equal(await fits(), true, 'Bulk confirmation must fit a small screen');
    await page.locator('.app-modal').getByRole('button', { name: 'Delete permanently', exact: true }).click();
    await page.locator('.app-modal').waitFor({ state: 'hidden' });
    await cleanup.getByText('0 affected records · 0 confirmed orphaned records', { exact: true }).waitFor();
    assert.equal(await Expense.findById(orphan._id), null);
    assert.ok(await Expense.findById(standalone._id));
    checks.push('Read-only scan, individual selection, orphan selection, backup download, cleanup and refreshed counts work in the production build.');

    await cleanup.getByRole('button', { name: 'Recalculate totals', exact: true }).click();
    await page.getByText(/Financial totals refreshed/).waitFor();
    await cleanup.getByLabel('Show records').selectOption('bookings');
    await cleanup.getByRole('checkbox').check();
    await cleanup.getByRole('button', { name: 'Download backup', exact: true }).click();
    await cleanup.getByRole('button', { name: 'Clean selected records', exact: true }).click();
    await page.locator('.app-modal').getByRole('button', { name: 'Delete permanently', exact: true }).click();
    await page.locator('.app-modal').waitFor({ state: 'hidden' });
    assert.equal(await Booking.findById(keep._id), null);
    assert.ok(await Expense.findById(standalone._id));
    checks.push('Manual booking deletion and recalculation work; unrelated standalone expenses survive.');
    await User.updateOne({ email: 'benchmark@example.com' }, { $set: { role: 'staff' } });
    await page.reload({ waitUntil: 'networkidle' });
    assert.equal(await page.getByRole('heading', { name: 'Data Cleanup', exact: true }).count(), 0);
    checks.push('Staff settings do not expose Data Cleanup. Light, OLED dark and narrow layouts have no horizontal overflow.');
    assert.deepEqual(errors, []);
    fs.writeFileSync(path.join(output, 'results.json'), JSON.stringify({ environment: 'Disposable synthetic MongoDB replica set; headless Chrome; production client build', checks, errors }, null, 2));
    console.log(JSON.stringify({ checks, errors }, null, 2));
  } finally { await browser?.close(); await f.close(); }
}
run().catch((error) => { console.error(error); process.exitCode = 1; });
