// Production-build LCP and actual financial-content paint, no real business DB.
// node server/scripts/measure-lcp.cjs performance/lcp/before.json /path/to/playwright
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { fixture } = require('./measure-performance.cjs');

async function run() {
  const { chromium } = require(process.argv[3] || 'playwright');
  const output = path.resolve(process.argv[2] || 'performance/lcp/results.json');
  fs.mkdirSync(path.dirname(output), { recursive: true });
  const distIndex = process.argv.indexOf('--dist');
  const f = await fixture({ port: 4175, compress: true, distDirectory: distIndex >= 0 ? path.resolve(process.argv[distIndex + 1]) : undefined });
  let browser;
  const results = { measuredAt: new Date().toISOString(), environment: 'Local production build, gzip text, fresh browser contexts, SW blocked, 40ms network latency, 1.6Mbps download, 4x CPU; disposable MongoDB (1000 bookings/2000 expenses/1000 cash entries); signed OIDC test provider and production session middleware. Not production or real Google latency.', samples: [] };
  try {
    browser = await chromium.launch({ channel: 'chrome', headless: true });
    for (const mobile of (process.argv.includes('--quick') ? [false] : [false, true])) for (const route of (process.argv.includes('--login-only') ? ['/login'] : process.argv.includes('--quick') ? ['/app'] : ['/app', '/'])) for (let sample = 1; sample <= (process.argv.includes('--quick') ? 1 : 3); sample++) {
      const context = await browser.newContext({ viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 1000 },
        isMobile: mobile, deviceScaleFactor: 1, colorScheme: 'light', serviceWorkers: 'block', timezoneId: 'Asia/Kolkata' });
      if (route === '/app') await context.addCookies([{ name: f.cookieName, value: encodeURIComponent(f.cookieValue), url: f.origin, httpOnly: true, sameSite: 'Lax' }]);
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await page.addInitScript(() => {
        window.__lcp = { entries: [], shifts: [], financialPaint: null };
        new PerformanceObserver((list) => { for (const e of list.getEntries()) window.__lcp.entries.push({ ms: e.startTime, renderTime: e.renderTime, loadTime: e.loadTime,
          size: e.size, url: e.url, element: e.element?.outerHTML }); }).observe({ type: 'largest-contentful-paint', buffered: true });
        new PerformanceObserver((list) => { for (const e of list.getEntries()) if (!e.hadRecentInput) window.__lcp.shifts.push({ ms: e.startTime, value: e.value,
          sources: e.sources.map((s) => ({ element: s.node?.outerHTML, previous: s.previousRect, current: s.currentRect })) }); }).observe({ type: 'layout-shift', buffered: true });
        const observer = new MutationObserver(() => {
          const values = [...document.querySelectorAll('.overview-finances .balance-value, .overview-finances .month-metric strong')];
          if (values.length === 4 && values.every((v) => /\d/.test(v.textContent))) {
            observer.disconnect();
            requestAnimationFrame(() => requestAnimationFrame(() => { window.__lcp.financialPaint = performance.now(); }));
          }
        });
        observer.observe(document, { subtree: true, childList: true, characterData: true });
      });
      const cdp = await context.newCDPSession(page);
      await cdp.send('Network.enable');
      await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
      await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 40, downloadThroughput: 200000, uploadThroughput: 93750 });
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
      await page.goto(f.origin + route, { waitUntil: 'networkidle' });
      if (route === '/app') {
        await page.waitForFunction(() => window.__lcp.financialPaint !== null);
        // Verify exact balances against the authenticated API, never placeholders.
        const accurate = await page.evaluate(async () => {
          const data = await (await fetch('/api/bookings/overview?timeZone=Asia%2FKolkata')).json();
          const cash = await (await fetch('/api/cash/summary')).json();
          const money = (n) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', ...(Number.isInteger(n) ? { maximumFractionDigits: 0 } : { minimumFractionDigits: 2, maximumFractionDigits: 2 }) }).format(n);
          const now = new Date();
          const month = data.trend.find((row) => row.key === `${now.getFullYear()}-${now.getMonth()}`) || { revenue: 0, profit: 0 };
          const monthly = [...document.querySelectorAll('.month-metric strong')];
          return document.querySelector('.customer-balance .balance-value').textContent === money(data.customers.total)
            && document.querySelector('.vendor-balance .balance-value').textContent === money(data.vendors.total)
            && monthly[0].textContent === money(month.revenue) && monthly[1].textContent === money(month.profit)
            && document.querySelector('.overview-footer strong').textContent === money(cash.netCashInHand);
        });
        assert.ok(accurate, 'Financial balances must match the authorized overview API');
      } else await page.getByRole('heading', { name: 'Welcome back.', exact: true }).waitFor();
      await page.waitForTimeout(800);
      const metrics = await page.evaluate(() => ({ ...window.__lcp, path: location.pathname, cls: window.__lcp.shifts.reduce((n, e) => n + e.value, 0),
        navigation: performance.getEntriesByType('navigation')[0].toJSON(),
        resources: performance.getEntriesByType('resource').map((e) => ({ path: new URL(e.name).pathname, start: e.startTime, responseStart: e.responseStart, end: e.responseEnd, bytes: e.encodedBodySize, transfer: e.transferSize })),
        bounds: [...document.querySelectorAll('.overview-finances, .balance-value, .login-content h1')].map((e) => ({ text: e.textContent, rect: e.getBoundingClientRect().toJSON() })),
        overflow: document.documentElement.scrollWidth > innerWidth,
      }));
      assert.deepEqual(errors, []);
      assert.equal(metrics.overflow, false, 'No horizontal layout overflow');
      results.samples.push({ route, mobile, sample, ...metrics, errors });
      fs.writeFileSync(output, JSON.stringify(results, null, 2) + '\n');
      console.log(JSON.stringify({ route, mobile, sample, lcp: metrics.entries.at(-1)?.ms, financialPaint: metrics.financialPaint, cls: metrics.cls, element: metrics.entries.at(-1)?.element }));
      if (sample === 1 && !process.argv.includes('--no-screenshots')) {
        const stem = `${path.basename(output, '.json')}-${route === '/app' ? 'dashboard' : 'login'}-${mobile ? 'mobile' : 'desktop'}`;
        await page.screenshot({ path: path.join(path.dirname(output), stem + '.png'), fullPage: true });
        await page.emulateMedia({ colorScheme: 'dark' });
        await page.screenshot({ path: path.join(path.dirname(output), stem + '-dark.png'), fullPage: true });
      }
      await context.close();
    }
    fs.writeFileSync(output, JSON.stringify(results, null, 2) + '\n');
    if (process.argv.includes('--assert-budget')) for (const s of results.samples) {
      assert.ok(s.entries.at(-1)?.ms < 2000, `${s.route} LCP must be < 2000ms`);
      if (s.route === '/app') assert.ok(s.financialPaint < 2000, 'Actual financial content must paint < 2000ms');
      assert.ok(s.cls <= 0.01, 'CLS must remain <= 0.01');
    }
  } finally { await browser?.close(); await f.close(); }
}
run().catch((error) => { console.error(error); process.exitCode = 1; });
