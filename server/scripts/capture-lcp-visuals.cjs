// Stable comparison captures: set the theme before navigation, wait for fonts.
const path = require('node:path');
const { fixture } = require('./measure-performance.cjs');

async function run() {
  const { chromium } = require(process.argv[3] || 'playwright');
  const label = process.argv[2] || 'after';
  if (!/^[a-z-]+$/.test(label)) throw new Error('Use a simple output label');
  const f = await fixture({ port: 4176, compress: true, distDirectory: process.argv[4] && path.resolve(process.argv[4]) });
  let browser;
  try {
    browser = await chromium.launch({ channel: 'chrome', headless: true });
    for (const mobile of [false, true]) for (const route of ['/app', '/login']) for (const dark of [false, true]) {
      const context = await browser.newContext({ viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 1000 },
        serviceWorkers: 'block', timezoneId: 'Asia/Kolkata', colorScheme: dark ? 'dark' : 'light' });
      if (route === '/app') await context.addCookies([{ name: f.cookieName, value: encodeURIComponent(f.cookieValue), url: f.origin, httpOnly: true, sameSite: 'Lax' }]);
      const page = await context.newPage();
      await page.goto(f.origin + route, { waitUntil: 'networkidle' });
      if (route === '/app') await page.locator('.customer-balance .balance-value').filter({ hasText: /\d/ }).waitFor();
      else await page.getByRole('button', { name: 'Continue with Google' }).isEnabled();
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(300);
      const stem = `${label}-${route === '/app' ? 'dashboard' : 'login'}-${mobile ? 'mobile' : 'desktop'}${dark ? '-dark' : ''}`;
      await page.screenshot({ path: path.resolve(__dirname, '../../performance/lcp', stem + '.png'), fullPage: true });
      await context.close();
    }
  } finally { await browser?.close(); await f.close(); }
}
run().catch((error) => { console.error(error); process.exitCode = 1; });
