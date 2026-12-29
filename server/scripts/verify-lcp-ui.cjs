// Isolated production-build checks for progressive controls and auth boundaries.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { fixture } = require('./measure-performance.cjs');

async function run() {
  const { chromium } = require(process.argv[2] || 'playwright');
  const f = await fixture({ port: 4175, compress: true });
  let browser;
  let release;
  const checks = [];
  const errors = [];
  try {
    browser = await chromium.launch({ channel: 'chrome', headless: true });
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, serviceWorkers: 'block', timezoneId: 'Asia/Kolkata' });
    await context.addCookies([{ name: f.cookieName, value: encodeURIComponent(f.cookieValue), url: f.origin, httpOnly: true, sameSite: 'Lax' }]);
    const gate = new Promise((resolve) => { release = resolve; });
    await context.route('**/assets/ui-vendor-*.js', async (route) => { await gate; await route.continue(); });
    const page = await context.newPage();
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(f.origin + '/app', { waitUntil: 'domcontentloaded' });
    await page.locator('.customer-balance .balance-value').filter({ hasText: /\d/ }).waitFor();
    const selectors = ['.overview-finances', '.header-primary-nav', '.profile-button', '.create-button'];
    const before = await page.evaluate((selectors) => selectors.map((s) => document.querySelector(s).getBoundingClientRect().toJSON()), selectors);
    checks.push('Actual financial content renders while the interaction bundle is blocked');
    console.log(checks.at(-1));
    await page.getByRole('button', { name: 'Account menu', exact: true }).click();
    release();
    await page.getByRole('menu').waitFor();
    await page.getByRole('menuitem', { name: 'Sign out', exact: true }).waitFor();
    await page.keyboard.press('Escape');
    const after = await page.evaluate((selectors) => selectors.map((s) => document.querySelector(s).getBoundingClientRect().toJSON()), selectors);
    for (let i = 0; i < before.length; i++) for (const key of ['x', 'y', 'width', 'height']) assert.ok(Math.abs(before[i][key] - after[i][key]) <= 0.1, `${selectors[i]} ${key} must not shift`);
    checks.push('An early menu click opens the enhanced menu; controls and financial layout keep their dimensions');
    console.log(checks.at(-1));
    await page.getByRole('button', { name: 'Create', exact: true }).click();
    await page.getByRole('menuitem', { name: /^New Booking/ }).waitFor();
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Amount', exact: true }).click();
    assert.ok(await page.getByRole('columnheader', { name: 'Amount' }).getAttribute('aria-sort'));
    await page.getByRole('link', { name: 'Bookings', exact: true }).first().click();
    await page.getByRole('heading', { name: 'Bookings', exact: true }).waitFor();
    await page.getByRole('link', { name: 'Overview', exact: true }).first().click();
    await page.getByRole('heading', { name: 'Overview', exact: true }).waitFor();
    checks.push('Create menu, table sorting and navigation work after enhancement');
    await page.getByRole('button', { name: 'Account menu', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Sign out', exact: true }).click();
    await page.getByRole('heading', { name: 'Welcome back.', exact: true }).waitFor();
    assert.equal(await page.evaluate(async () => (await fetch('/api/bookings/overview')).status), 401);
    checks.push('Normal CSRF-protected sign-out revokes access to the financial API');
    await context.close();
    const anonymous = await browser.newContext({ serviceWorkers: 'block' });
    const login = await anonymous.newPage();
    const requests = [];
    login.on('request', (r) => { if (/\/api\/(?:bookings|cash|gst)/.test(r.url())) requests.push(new URL(r.url()).pathname); });
    await login.goto(f.origin + '/app', { waitUntil: 'networkidle' });
    await login.getByRole('heading', { name: 'Welcome back.', exact: true }).waitFor();
    assert.deepEqual(requests, [], 'A rejected session must not start financial prefetches');
    assert.ok(await login.getByRole('button', { name: 'Continue with Google' }).isEnabled());
    checks.push('Anonymous /app redirects to working login and starts no financial requests');
    await anonymous.close();
    assert.deepEqual(errors, []);
    const output = path.resolve(__dirname, '../../performance/lcp/ui-checks.json');
    fs.writeFileSync(output, JSON.stringify({ measuredAt: new Date().toISOString(), checks, errors }, null, 2) + '\n');
    console.log(JSON.stringify({ checks, errors }, null, 2));
  } finally { release?.(); await browser?.close(); await f.close(); }
}
run().catch((error) => { console.error(error); process.exitCode = 1; });
