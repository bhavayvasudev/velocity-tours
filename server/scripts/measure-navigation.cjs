// Local production browser measurements. Uses only the disposable signed-OIDC fixture.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { fixture } = require('./measure-performance.cjs');

async function run() {
  const { chromium } = require(process.argv[3] || 'playwright');
  const output = path.resolve(process.argv[2]);
  fs.mkdirSync(path.dirname(output), { recursive: true });
  const f = await fixture({ port: 4175, compress: true, distDirectory: process.argv[4] && path.resolve(process.argv[4]) });
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const count = Number(process.argv.find((a) => a.startsWith('--samples='))?.split('=')[1] || 3);
  const results = { conditions: `Production gzip; desktop 1440x1000, 40ms RTT, 1.6Mbps down, ${process.argv.includes('--native-cpu') ? 'native' : '4x'} CPU; HTTP cache disabled, SW blocked. Accounts means Payments (first Accounts menu destination). Click capture to painted route heading vs usable records/controls; includes two rAF boundary. ${count} fresh sessions per destination. Warm revisit immediately after first visit.`, samples: [] };
  try {
    for (let sample = 1; sample <= count; sample++) for (const name of ['Bookings', 'Payments', 'Reports', 'Settings', 'Overview']) {
      const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, serviceWorkers: 'block', timezoneId: 'Asia/Kolkata' });
      await context.addCookies([{ name: f.cookieName, value: encodeURIComponent(f.cookieValue), url: f.origin, httpOnly: true, sameSite: 'Lax' }]);
      const page = await context.newPage();
      const errors = [];
      const requests = [];
      page.on('pageerror', (e) => errors.push(e.message));
      page.on('request', (r) => requests.push({ url: new URL(r.url()).pathname + new URL(r.url()).search, at: Date.now() }));
      const cdp = await context.newCDPSession(page);
      await cdp.send('Network.enable');
      await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
      await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 40, downloadThroughput: 200000, uploadThroughput: 93750 });
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: process.argv.includes('--native-cpu') ? 1 : 4 });
      await page.goto(f.origin + '/app');
      await page.locator('.customer-balance .balance-value').filter({ hasText: /\d/ }).waitFor();
      await page.waitForLoadState('networkidle');
      await page.evaluate(() => { window.__originalHeader = document.querySelector('.app-header'); });
      const visit = async (target, mode) => {
        if (target === 'Payments') {
          await page.getByRole('button', { name: 'Accounts', exact: true }).click();
          await page.getByRole('menuitem', { name: /^Payments/ }).waitFor();
        }
        const locator = target === 'Payments' ? page.getByRole('menuitem', { name: /^Payments/ }) : page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: target, exact: true });
        await page.evaluate((target) => {
          window.__nav = { start: null, render: null, usable: null, loaders: [], animations: [], target };
          const click = () => { window.__nav.start = performance.now(); document.removeEventListener('click', click, true); };
          document.addEventListener('click', click, true);
          const tick = () => {
            const n = window.__nav;
            if (!n.start) return requestAnimationFrame(tick);
            const heading = document.querySelector('.app-main h1');
            const rendered = heading?.textContent.trim() === target;
            if (document.querySelector('.app-main [role="status"]')) n.loaders.push(performance.now() - n.start);
            if (document.querySelector('.app-main .loader-content')) n.animations.push(performance.now() - n.start);
            if (rendered && n.render === null) requestAnimationFrame(() => { n.render ??= performance.now() - n.start; });
            const table = document.querySelector('.app-main .data-table');
            const usable = rendered && (target === 'Settings' ? !!document.querySelector('.settings-content') : target === 'Reports' ? document.querySelectorAll('.financial-summary .summary-value').length > 0 : target === 'Overview' ? /\d/.test(document.querySelector('.balance-value')?.textContent || '') : table?.getAttribute('aria-busy') === 'false' && table.querySelectorAll('tbody tr').length > 0);
            if (usable) requestAnimationFrame(() => requestAnimationFrame(() => { n.usable = performance.now() - n.start; }));
            else requestAnimationFrame(tick);
          };
          requestAnimationFrame(tick);
        }, target);
        const requestStart = requests.length;
        // dispatchEvent has no implicit pointer hover prefetch, so this measures direct clicks.
        await locator.dispatchEvent('click');
        await page.waitForFunction(() => window.__nav?.usable !== null, { timeout: 60000 });
        const metric = await page.evaluate(() => ({ ...window.__nav, headerPreserved: window.__originalHeader === document.querySelector('.app-header'), timeOrigin: performance.timeOrigin }));
        assert.ok(metric.headerPreserved);
        if (mode) {
          results.samples.push({ sample, name, mode, ...metric, requests: requests.slice(requestStart), errors: [...errors] });
          fs.writeFileSync(output, JSON.stringify(results, null, 2) + '\n');
          console.log(JSON.stringify({ sample, name, mode, render: metric.render, usable: metric.usable, loaders: metric.loaders.length, requests: requests.slice(requestStart).map((r) => r.url) }));
        }
        await page.waitForLoadState('networkidle');
      };
      if (name === 'Overview') await visit('Settings');
      await visit(name, 'first');
      await visit(name === 'Overview' ? 'Settings' : 'Overview');
      await visit(name, 'cached');
      assert.deepEqual(errors, []);
      await context.close();
    }
  } finally { await browser.close(); await f.close(); }
}
run().catch((e) => { console.error(e); process.exitCode = 1; });
