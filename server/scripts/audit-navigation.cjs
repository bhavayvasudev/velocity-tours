// Free local Lighthouse/Chrome Coverage tooling, never a production database.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { pathToFileURL } = require('node:url');
const { fixture } = require('./measure-performance.cjs');

async function run() {
  const { chromium } = require(process.argv[3]);
  const lighthouse = (await import(pathToFileURL(path.join(process.argv[4], 'core/index.js')).href)).default;
  const output = path.resolve(process.argv[2]);
  fs.mkdirSync(output, { recursive: true });
  const f = await fixture({ port: 4175, compress: true, distDirectory: process.argv[5] && path.resolve(process.argv[5]) });
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'velocity-lighthouse-'));
  let context;
  try {
    context = await chromium.launchPersistentContext(profile, { channel: 'chrome', headless: true, args: ['--remote-debugging-port=9227'], serviceWorkers: 'block', viewport: { width: 1440, height: 1000 }, timezoneId: 'Asia/Kolkata' });
    await context.addCookies([{ name: f.cookieName, value: encodeURIComponent(f.cookieValue), url: f.origin, httpOnly: true, sameSite: 'Lax' }]);
    const loginOnly = process.argv.includes('--login-only');
    if (loginOnly) await context.clearCookies();
    const route = loginOnly ? '/login' : '/app';
    const page = await context.newPage();
    await Promise.all([page.coverage.startJSCoverage({ resetOnNavigation: false }), page.coverage.startCSSCoverage({ resetOnNavigation: false })]);
    await page.goto(f.origin + route, { waitUntil: 'networkidle' });
    await page.locator(loginOnly ? '.login-content h1' : '.balance-value').first().waitFor();
    const js = await page.coverage.stopJSCoverage();
    const css = await page.coverage.stopCSSCoverage();
    const usedBytes = (e) => {
      if (e.ranges) return e.ranges.reduce((n, r) => n + r.end - r.start, 0);
      const events = (e.functions || []).flatMap((fn) => fn.ranges.flatMap((r) => [{ offset: r.startOffset, start: true, range: r }, { offset: r.endOffset, start: false, range: r }]));
      events.sort((a, b) => a.offset - b.offset || Number(a.start) - Number(b.start) || b.range.endOffset - a.range.endOffset);
      const active = [];
      let last = 0, used = 0;
      for (const event of events) {
        if (active.at(-1)?.count > 0) used += event.offset - last;
        if (event.start) active.push(event.range); else active.splice(active.lastIndexOf(event.range), 1);
        last = event.offset;
      }
      return used;
    };
    const summarize = (entries) => entries.map((e) => ({ url: new URL(e.url || f.origin).pathname, total: Buffer.byteLength(e.text || e.source || ''), used: usedBytes(e) }));
    fs.writeFileSync(path.join(output, 'coverage.json'), JSON.stringify({ js: summarize(js), css: summarize(css) }, null, 2));
    await page.close();
    const summary = [];
    for (const mobile of [false, true]) for (let sample = 1; sample <= (loginOnly ? 1 : 3); sample++) {
      // Keep the authenticated cookie but make EVERY audit network-cold,
      // including the first audit after the separate Coverage capture.
      const cleaner = await context.newPage();
      const cdp = await context.newCDPSession(cleaner);
      await cdp.send('Network.clearBrowserCache');
      await cleaner.close();
      const result = await lighthouse(f.origin + route, {
        port: 9227, logLevel: 'error', output: 'json', onlyCategories: ['performance'], disableStorageReset: true,
        formFactor: mobile ? 'mobile' : 'desktop', screenEmulation: { mobile, width: mobile ? 390 : 1440, height: mobile ? 844 : 1000, deviceScaleFactor: 1, disabled: false },
        throttlingMethod: 'devtools', throttling: { rttMs: 40, throughputKbps: 1600, requestLatencyMs: 40, downloadThroughputKbps: 1600, uploadThroughputKbps: 750, cpuSlowdownMultiplier: 4 },
      });
      const lhr = result.lhr;
      const file = `${mobile ? 'mobile' : 'desktop'}-${sample}.json`;
      fs.writeFileSync(path.join(output, file), JSON.stringify(lhr));
      const audit = (id) => lhr.audits[id];
      const row = { mobile, sample, lighthouseVersion: lhr.lighthouseVersion, finalUrl: lhr.finalDisplayedUrl, score: lhr.categories.performance.score,
        lcp: audit('largest-contentful-paint')?.numericValue, fcp: audit('first-contentful-paint')?.numericValue,
        tbt: audit('total-blocking-time')?.numericValue, cls: audit('cumulative-layout-shift')?.numericValue,
        transfers: audit('resource-summary')?.details?.items,
        warnings: Object.entries(lhr.audits).filter(([, a]) => a.score !== null && a.score < 1).map(([id, a]) => ({ id, title: a.title, value: a.displayValue, savings: a.details?.overallSavingsBytes, items: a.details?.items })),
        network: audit('network-requests')?.details?.items,
      };
      summary.push(row);
      fs.writeFileSync(path.join(output, 'summary.json'), JSON.stringify(summary, null, 2));
      console.log(JSON.stringify({ mobile, sample, score: row.score, lcp: row.lcp, fcp: row.fcp, tbt: row.tbt, cls: row.cls, warnings: row.warnings.map((w) => w.id) }));
    }
  } finally { await context?.close(); await f.close(); }
}
run().catch((e) => { console.error(e); process.exitCode = 1; });
