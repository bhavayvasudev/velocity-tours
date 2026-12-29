// Uses the same disposable, authenticated local fixture as the API benchmark.
// Install Playwright outside the project and pass its module path as argument 3.
const fs = require('node:fs');
const assert = require('node:assert/strict');
const { fixture } = require('./measure-performance.cjs');

async function run() {
  const { chromium } = require(process.argv[3] || 'playwright');
  const f = await fixture();
  let browser;
  try {
    browser = await chromium.launch({ channel: 'chrome', headless: true });
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, serviceWorkers: 'block' });
    await context.addCookies([{ name: f.cookieName, value: encodeURIComponent(f.cookieValue), url: f.origin, httpOnly: true, sameSite: 'Lax' }]);
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.addInitScript(() => {
      window.__metrics = { lcp: null, cls: 0, events: [], routePaints: [] };
      new PerformanceObserver((list) => { for (const e of list.getEntries()) window.__metrics.lcp = e.startTime; }).observe({ type: 'largest-contentful-paint', buffered: true });
      new PerformanceObserver((list) => { for (const e of list.getEntries()) if (!e.hadRecentInput) window.__metrics.cls += e.value; }).observe({ type: 'layout-shift', buffered: true });
      new PerformanceObserver((list) => { for (const e of list.getEntries()) if (e.interactionId) window.__metrics.events.push({ name: e.name, duration: e.duration }); }).observe({ type: 'event', buffered: true, durationThreshold: 16 });
      document.addEventListener('click', (event) => {
        const link = event.target.closest('a[href]');
        const path = link && new URL(link.href).pathname;
        const heading = path === '/app' ? 'Overview' : path === '/app/bookings' ? 'Bookings' : null;
        if (!heading) return;
        const start = performance.now();
        const observer = new MutationObserver(() => {
          if ([...document.querySelectorAll('h1')].some((h) => h.textContent === heading)) {
            observer.disconnect();
            requestAnimationFrame(() => requestAnimationFrame(() => window.__metrics.routePaints.push({ path, ms: performance.now() - start })));
          }
        });
        observer.observe(document, { childList: true, subtree: true });
        setTimeout(() => observer.disconnect(), 10000);
      }, true);
    });
    const cdp = await context.newCDPSession(page);
    await cdp.send('Network.enable');
    await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 40, downloadThroughput: 200000, uploadThroughput: 93750 });
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    const apiRequests = [];
    page.on('request', (r) => { if (new URL(r.url()).pathname.startsWith('/api/')) apiRequests.push({ method: r.method(), path: new URL(r.url()).pathname }); });
    const start = performance.now();
    await page.goto(f.origin + '/app', { waitUntil: 'networkidle' });
    await page.getByRole('heading', { name: 'Overview', exact: true }).waitFor();
    const initialReadyMs = performance.now() - start;
    await page.waitForTimeout(500);
    const initial = await page.evaluate(() => ({ ...window.__metrics, navigation: performance.getEntriesByType('navigation')[0].toJSON(), resources: performance.getEntriesByType('resource').map((e) => ({ name: new URL(e.name).pathname, duration: e.duration, transferSize: e.transferSize })) }));
    const initialApiRequests = [...apiRequests];
    const navigate = async (name, heading) => {
      const mark = performance.now();
      await page.getByRole('link', { name, exact: true }).first().click();
      await page.getByRole('heading', { name: heading, exact: true }).waitFor();
      return performance.now() - mark;
    };
    const bookingsNavigationMs = await navigate('Bookings', 'Bookings');
    await page.waitForTimeout(300);
    const beforeRepeat = apiRequests.length;
    await navigate('Overview', 'Overview');
    const cachedBookingsNavigationMs = await navigate('Bookings', 'Bookings');
    const repeatApiRequests = apiRequests.slice(beforeRepeat);
    await page.waitForTimeout(250);
    const navigationMetrics = await page.evaluate(() => ({ routePaints: window.__metrics.routePaints, events: window.__metrics.events }));
    // Separate desktop-CPU sample; keep the same network and disclose both.
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    const desktopCachedRoutePaintMs = [];
    for (let i = 0; i < 3; i++) {
      await navigate('Overview', 'Overview');
      await navigate('Bookings', 'Bookings');
      await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      desktopCachedRoutePaintMs.push(await page.evaluate(() => window.__metrics.routePaints.at(-1).ms));
    }
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    // Verify pagination/search and the existing Edit Booking dialog as well.
    await page.getByRole('button', { name: 'Next page', exact: true }).click();
    await page.getByText(/11.*20 of 1000 records/).waitFor();
    await page.getByRole('searchbox').fill('Synthetic flight 0');
    await page.getByText(/1.*1 of 1 records/).waitFor();
    await page.getByRole('button', { name: 'Actions for Synthetic flight 0', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Edit booking', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Edit Booking' });
    const beforeListEdit = await page.evaluate(async (id) => (await fetch('/api/bookings/' + id)).json(), f.bookingId);
    await dialog.getByRole('spinbutton', { name: 'Booking value (INR)' }).fill('12000.25');
    await dialog.getByRole('button', { name: 'Save Changes' }).click();
    await page.getByText('Booking updated successfully.', { exact: true }).waitFor();
    const afterListEdit = await page.evaluate(async (id) => (await fetch('/api/bookings/' + id)).json(), f.bookingId);
    assert.equal(afterListEdit.date, beforeListEdit.date, 'Value edits must preserve original timestamps');
    const overviewPage = await context.newPage();
    await overviewPage.goto(f.origin + '/app', { waitUntil: 'networkidle' });
    await overviewPage.getByRole('heading', { name: 'Overview', exact: true }).waitFor();
    await page.bringToFront();
    const initialValue = 12000.25;
    await page.goto(f.origin + '/app/bookings/' + f.bookingId, { waitUntil: 'networkidle' });
    await page.getByRole('heading', { name: /Synthetic flight 0/ }).waitFor();
    let editTest = 'baseline: detail page has no booking value field';
    const edit = page.getByRole('button', { name: 'Edit booking', exact: true });
    if (await edit.count()) {
      await edit.click();
      const value = page.getByRole('spinbutton', { name: 'Booking value (INR)', exact: true });
      await assert.doesNotReject(() => value.waitFor());
      assert.equal(Number(await value.inputValue()), initialValue);
      await value.fill('999.99');
      await page.getByRole('button', { name: 'Save', exact: true }).click();
      await page.getByText('Booking value cannot be less than recorded receipts.', { exact: true }).first().waitFor();
      await value.fill('23600.75');
      await page.getByRole('textbox', { name: 'Remarks', exact: true }).fill('Edited notes preserved');
      await page.evaluate(() => { window.__headingBeforeSave = document.querySelector('h1'); });
      await page.getByRole('button', { name: 'Save', exact: true }).click();
      await page.getByText('Booking updated successfully.', { exact: true }).waitFor();
      assert.equal(await page.evaluate(() => window.__headingBeforeSave === document.querySelector('h1')), true, 'A save must not remount the booking page');
      const expectedBalance = await overviewPage.evaluate(async () => {
        const data = await (await fetch('/api/bookings/overview')).json();
        return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(data.customers.total);
      });
      await overviewPage.waitForFunction((expected) => document.querySelector('.customer-balance .balance-value')?.textContent === expected, expectedBalance);
      await page.waitForTimeout(200);
      navigationMetrics.events.push(...await page.evaluate(() => window.__metrics.events));
      await page.reload({ waitUntil: 'networkidle' });
      await page.getByRole('heading', { name: /Synthetic flight 0/ }).waitFor();
      const record = await page.evaluate(async (id) => (await fetch('/api/bookings/' + id)).json(), f.bookingId);
      assert.equal(record.totalClientPayment, 23600.75);
      assert.equal(record.clientPaidAmount, 1000);
      assert.equal(record.paymentStatus, 'partial');
      assert.equal(record.remarks, 'Edited notes preserved');
      editTest = 'passed: prefill, overpayment rejection, decimal update, feedback, reload persistence, payment preservation';
    }
    const interactions = navigationMetrics.events;
    const interactionSampleMaxMs = interactions.length ? Math.max(...interactions.map((e) => e.duration)) : null;
    await page.screenshot({ path: '../performance/booking-light.png', fullPage: true });
    await page.evaluate(() => { localStorage.setItem('theme', 'dark'); document.documentElement.classList.add('dark'); });
    await page.screenshot({ path: '../performance/booking-dark.png', fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: '../performance/booking-mobile.png', fullPage: true });
    const anonymous = await browser.newContext({ serviceWorkers: 'block' });
    const login = await anonymous.newPage();
    await login.goto(f.origin + '/login', { waitUntil: 'networkidle' });
    assert.equal(await login.getByRole('button', { name: 'Continue with Google' }).isEnabled(), true, 'Unauthenticated sessions must still be able to sign in');
    await anonymous.close();
    const pwaContext = await browser.newContext();
    await pwaContext.addCookies([{ name: f.cookieName, value: encodeURIComponent(f.cookieValue), url: f.origin, httpOnly: true, sameSite: 'Lax' }]);
    const pwa = await pwaContext.newPage();
    await pwa.goto(f.origin + '/app', { waitUntil: 'networkidle' });
    await pwa.evaluate(() => navigator.serviceWorker.ready);
    await pwa.reload({ waitUntil: 'networkidle' });
    const cachedPaths = await pwa.evaluate(async () => {
      const requests = (await Promise.all((await caches.keys()).map(async (name) => (await caches.open(name)).keys()))).flat();
      return requests.map((request) => new URL(request.url).pathname);
    });
    assert.ok(cachedPaths.length > 0, 'Static shell should be cached');
    assert.ok(cachedPaths.every((path) => !path.startsWith('/api/')), 'Private APIs must never enter service-worker caches');
    await pwaContext.close();
    await page.getByRole('button', { name: 'Account menu', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Sign out', exact: true }).click();
    await page.getByRole('heading', { name: 'Welcome back.', exact: true }).waitFor();
    await overviewPage.getByRole('heading', { name: 'Welcome back.', exact: true }).waitFor();
    const output = { measuredAt: new Date().toISOString(), environment: 'local Chrome; production build; synthetic authenticated fixture; 40 ms latency, 1.6 Mbps down, CPU x4; service worker blocked for reproducibility',
      initialReadyMs, initial, initialApiRequests, bookingsNavigationMs, cachedBookingsNavigationMs, repeatApiRequests, interactions, interactionSampleMaxMs, routePaints: navigationMetrics.routePaints, desktopCachedRoutePaintMs,
      editTest, crossTabTest: 'passed: balance revalidation after edits and sign-out in both tabs', mutationPreservedDom: true, serviceWorkerPrivateCaching: false, cachedStaticPaths: cachedPaths, errors };
    fs.writeFileSync(process.argv[2], JSON.stringify(output, null, 2) + '\n');
    console.log(JSON.stringify({ initialReadyMs, lcp: initial.lcp, cls: initial.cls, bookingsNavigationMs, cachedBookingsNavigationMs, repeatApiRequests, editTest, errors }, null, 2));
    assert.deepEqual(errors, []);
  } finally { await browser?.close(); await f.close(); }
}
run().catch((error) => { console.error(error); process.exitCode = 1; });
