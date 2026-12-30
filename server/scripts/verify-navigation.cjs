const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { fixture } = require('./measure-performance.cjs');

async function run() {
  const { chromium } = require(process.argv[2]);
  const output = path.resolve(process.argv[3] || 'performance/navigation');
  fs.mkdirSync(output, { recursive: true });
  const f = await fixture({ port: 4175, compress: true, distDirectory: process.argv[4] && path.resolve(process.argv[4]) });
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const checks = [], errors = [], requests = [];
  let release;
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, serviceWorkers: 'block', timezoneId: 'Asia/Kolkata' });
    await context.addCookies([{ name: f.cookieName, value: encodeURIComponent(f.cookieValue), url: f.origin, httpOnly: true, sameSite: 'Lax' }]);
    const page = await context.newPage();
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('request', (r) => requests.push(new URL(r.url()).pathname));
    await page.goto(f.origin + '/app');
    await page.locator('.balance-value').first().filter({ hasText: /\d/ }).waitFor();
    await page.waitForLoadState('networkidle');
    const nav = (name) => page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name, exact: true });
    await page.evaluate(() => { window.__header = document.querySelector('.app-header'); });
    // Stable visual captures before the disposable mutation below.
    for (const theme of ['light', 'dark']) {
      await page.evaluate((theme) => { localStorage.setItem('theme', theme); document.documentElement.classList.toggle('dark', theme === 'dark'); }, theme);
      for (const name of ['Overview', 'Bookings', 'Reports', 'Settings']) {
        await nav(name).click();
        await page.getByRole('heading', { name, exact: true }).waitFor();
        await page.locator('.loader-content').waitFor({ state: 'detached' });
        if (name === 'Reports') await page.locator('.summary-value').first().waitFor();
        if (name === 'Bookings') await page.locator('.data-table[aria-busy="false"] tbody tr').first().waitFor();
        await page.evaluate(() => document.fonts.ready);
        await page.waitForTimeout(400);
        await page.screenshot({ path: path.join(output, `${name.toLowerCase()}-${theme}.png`), fullPage: true });
      }
    }
    if (process.argv.includes('--capture-only')) return;
    checks.push('Overview, Bookings, Reports and Settings captured in light and OLED themes');
    await nav('Overview').click();
    await page.locator('.balance-value').first().waitFor();
    const sessions = requests.filter((r) => r === '/api/auth/session').length;
    await nav('Settings').click(); await page.locator('.settings-content').waitFor();
    await nav('Overview').click(); await page.locator('.balance-value').first().waitFor();
    assert.equal(requests.filter((r) => r === '/api/auth/session').length, sessions);
    assert.ok(await page.evaluate(() => window.__header === document.querySelector('.app-header')));
    checks.push('Navigation preserves the header and does not revalidate authentication on every route');

    await Promise.all([page.waitForResponse((r) => new URL(r.url()).pathname === '/api/auth/session'),
      page.evaluate(() => window.dispatchEvent(new Event('focus')))]);
    await page.waitForLoadState('networkidle');

    // An uncached Customers route lets us control an actual pending API read.
    const gate = new Promise((resolve) => { release = resolve; });
    await context.route('**/api/customers', async (route) => { await gate; await route.continue(); });
    await page.evaluate(() => {
      window.__loaderTiming = { status: null, visible: null, ready: null, hidden: null };
      const observer = new MutationObserver(() => {
        const t = window.__loaderTiming;
        if (document.querySelector('.loader-container-light')) t.status ??= performance.now();
        if (document.querySelector('.loader-content')) t.visible ??= performance.now();
        if (location.pathname === '/app/customers' && document.querySelector('.app-main .data-table[aria-busy="false"]')) { t.ready ??= performance.now(); if (!document.querySelector('.loader-content')) t.hidden ??= performance.now(); }
      });
      observer.observe(document.querySelector('.app-main'), { subtree: true, childList: true });
      window.__loaderObserver = observer;
    });
    await page.locator('.customer-balance .balance-main').click();
    await page.locator('.loader-content').waitFor();
    const firstIcon = await page.locator('.icon-wrapper svg').getAttribute('class');
    await page.waitForTimeout(650);
    assert.notEqual(await page.locator('.icon-wrapper svg').getAttribute('class'), firstIcon);
    await page.screenshot({ path: path.join(output, 'restored-loader-dark.png') });
    await page.evaluate(() => document.documentElement.classList.remove('dark'));
    await page.screenshot({ path: path.join(output, 'restored-loader-light.png') });
    release();
    await page.locator('.data-table[aria-busy="false"] tbody tr').first().waitFor();
    await context.unroute('**/api/customers');
    const timing = await page.evaluate(() => { window.__loaderObserver.disconnect(); return window.__loaderTiming; });
    assert.ok(timing.visible - timing.status >= 140, 'Animation must wait approximately 150ms');
    assert.ok(timing.hidden - timing.ready < 50, 'No minimum display delay after content is ready');
    checks.push({ loaderTiming: timing, delay: timing.visible - timing.status, hideDelay: timing.hidden - timing.ready });

    await nav('Reports').click();
    await page.locator('.summary-value').first().waitFor();
    for (const tab of ['Revenue', 'Expenses', 'Payments', 'GST', 'Overview']) {
      await page.getByRole('button', { name: tab, exact: true }).click();
      if (['Revenue', 'Expenses', 'Payments'].includes(tab)) await page.locator('.recharts-surface').first().waitFor();
    }
    checks.push('Every report tab and its deferred charts render');
    await nav('Bookings').click();
    await page.locator('.data-table[aria-busy="false"] tbody tr').first().waitFor();
    const oldBalance = await page.evaluate(async () => (await (await fetch('/api/bookings/overview')).json()).customers.total);
    const row = page.locator('.data-table tbody tr').first();
    await row.getByRole('button', { name: /actions/i }).click();
    await page.getByRole('menuitem', { name: 'Receive payment', exact: true }).click();
    await page.getByRole('dialog', { name: 'Receive Payment' }).getByRole('spinbutton', { name: 'Amount Received' }).fill('100.25');
    await page.getByRole('button', { name: 'Record Payment', exact: true }).click();
    await page.getByRole('dialog', { name: 'Receive Payment' }).waitFor({ state: 'hidden' });
    await nav('Overview').click();
    const money = (n) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);
    await page.locator('.customer-balance .balance-value').filter({ hasText: money(oldBalance - 100.25) }).waitFor();
    checks.push('A real CSRF-protected payment mutation invalidates cached Overview balances accurately');
    const viewport = { width: 390, height: 844 };
    await page.setViewportSize(viewport);
    await page.screenshot({ path: path.join(output, 'mobile-overview.png'), fullPage: true });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await nav('Settings').click(); await page.locator('.settings-content').waitFor();
    await page.getByRole('radio', { name: 'Dark', exact: true }).check();
    assert.equal(await page.evaluate(() => getComputedStyle(document.body).backgroundColor), 'rgb(0, 0, 0)');
    await page.getByRole('radio', { name: 'Light', exact: true }).check();
    checks.push('Mobile layout and saved Light/OLED appearance controls work');
    await page.getByRole('button', { name: 'Sign out', exact: true }).click();
    await page.getByRole('heading', { name: 'Welcome back.', exact: true }).waitFor();
    assert.equal(await page.evaluate(async () => (await fetch('/api/bookings')).status), 401);
    checks.push('Normal sign-out revokes financial API access');
    await context.close();
    const anonymous = await browser.newContext({ serviceWorkers: 'block' });
    const login = await anonymous.newPage();
    const privateReads = [];
    login.on('request', (r) => { if (/\/api\/(bookings|expenses|customers|vendors|cash|gst)/.test(r.url())) privateReads.push(r.url()); });
    await login.goto(f.origin + '/app', { waitUntil: 'networkidle' });
    await login.getByRole('heading', { name: 'Welcome back.', exact: true }).waitFor();
    assert.deepEqual(privateReads, []);
    checks.push('Anonymous sessions start no financial intent or idle prefetches');
    assert.deepEqual(errors, []);
    fs.writeFileSync(path.join(output, 'ui-checks.json'), JSON.stringify({ checks, errors }, null, 2));
    console.log(JSON.stringify(checks, null, 2));
  } finally { release?.(); await browser.close(); await f.close(); }
}
run().catch((e) => { console.error(e); process.exitCode = 1; });
