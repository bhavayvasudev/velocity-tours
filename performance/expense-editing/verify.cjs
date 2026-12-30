// Browser regression and warm save timings against a disposable replica set.
// Build first: npm --prefix client run build
// Run: node performance/expense-editing/verify.cjs
// Never reads server/.env or production data. Uses the existing local QA Playwright.
const { createRequire } = require('node:module');
const path = require('node:path');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const { AsyncLocalStorage } = require('node:async_hooks');
const root = path.resolve(__dirname, '../..');
const serverRequire = createRequire(path.join(root, 'server/package.json'));
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || path.join(root, '.local/qa/node_modules/playwright'));
const express = serverRequire('express');
const session = serverRequire('express-session');
const mongoose = serverRequire('mongoose');
const { MongoMemoryReplSet } = serverRequire('mongodb-memory-server');
const Booking = serverRequire('./models/Booking');
const Expense = serverRequire('./models/Expense');
const Vendor = serverRequire('./models/Vendor');
const CashEntry = serverRequire('./models/CashEntry');
const CleanupLog = serverRequire('./models/CleanupLog');
const User = serverRequire('./models/User');
const finance = serverRequire('./services/bookingFinance');
const context = new AsyncLocalStorage();
const requests = [];
let mutationGate = null, rejectMutation = false;
let repl, server, browser;
const round = (n) => Math.round(n * 10) / 10;
const summary = (values) => {
  values = [...values].sort((a, b) => a - b);
  return { min: values[0], median: values[Math.floor(values.length / 2)], p95: values[Math.ceil(values.length * .95) - 1], max: values.at(-1) };
};
(async () => {
  repl = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
  await mongoose.connect(repl.getUri(), { dbName: 'expense_editor_verification', autoIndex: false, monitorCommands: true });
  await Promise.all([Booking, Expense, Vendor, CashEntry, CleanupLog, User].map((m) => m.createCollection()));
  const db = mongoose.connection.getClient();
  db.on('commandSucceeded', (event) => {
    const request = context.getStore();
    if (request) request.commands.push({ name: event.commandName, ms: round(event.duration) });
  });
  const user = await User.create({ name: 'Benchmark admin', email: 'benchmark@example.test', googleId: 'local-benchmark', role: 'admin' });
  await Vendor.create({ name: 'Benchmark vendor' });
  const app = express();
  app.locals.authConfig = { ready: true, allowedEmails: new Set([user.email]), userMap: {} };
  app.locals.databaseReady = () => mongoose.connection.readyState === 1;
  app.use((req, res, next) => {
    if (!req.path.startsWith('/api/')) return next();
    const record = { path: req.url, method: req.method, commands: [] };
    const start = performance.now();
    const json = res.json.bind(res);
    res.json = (body) => {
      record.ms = round(performance.now() - start);
      record.status = res.statusCode;
      res.set('Server-Timing', `app;dur=${record.ms}, db;dur=${round(record.commands.reduce((n, c) => n + c.ms, 0))}`);
      requests.push(record);
      return json(body);
    };
    context.run(record, next);
  });
  app.use(express.json());
  app.use(session({ secret: 'disposable-local-benchmark-only', resave: false, saveUninitialized: false }));
  // OAuth is outside this benchmark. Session lookup, User lookup and role
  // checks run normally on each business request with a seeded test identity.
  app.use((req, res, next) => {
    req.session.identity = { userId: String(user._id), email: user.email, googleId: user.googleId, expiresAt: Date.now() + 3600000 };
    next();
  });
  app.get('/api/auth/session', (req, res) => res.json({ user: { id: String(user._id), name: user.name, email: user.email, role: user.role }, csrfToken: 'local-fixture', expiresAt: Date.now() + 3600000 }));
  app.use(async (req, res, next) => {
    if (req.path.startsWith('/api/expenses') && ['PUT', 'POST'].includes(req.method)) {
      if (mutationGate) await mutationGate;
      if (rejectMutation) { rejectMutation = false; return res.status(503).json({ message: 'Injected local database failure' }); }
    }
    next();
  });
  for (const route of ['bookings', 'expenses', 'vendors', 'customers', 'cash', 'gst']) app.use(`/api/${route}`, serverRequire(`./routes/${route}`));
  app.use(express.static(path.join(root, 'client/dist')));
  app.get('/{*path}', (req, res) => res.sendFile(path.join(root, 'client/dist/index.html')));
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  const browserContext = await browser.newContext({ viewport: { width: 1440, height: 1000 }, serviceWorkers: 'block' });
  const page = await browserContext.newPage();
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const { formatMoney } = await import('../../client/src/lib/money.js');
  const b = await finance.saveBooking(null, { name: 'Expense editing verification', clientName: 'Test customer', totalClientPayment: 15000, date: '2026-12-15' });
  const e = await finance.saveExpense(null, { bookingId: b._id, vendorName: 'Benchmark vendor', baseAmount: 10000.25,
    inputCgst: 900.02, inputSgst: 900.03, inputIgst: 0, tdsAmount: 200.01, paidAmount: 10.25, date: '2026-12-15' }, 'booking-generated');
  const original = JSON.parse(JSON.stringify(e));
  const expenseId = String(e._id), bookingId = String(b._id);
  const ledger = await browserContext.newPage();
  const expensesPage = await browserContext.newPage();
  for (const p of [ledger, expensesPage]) p.on('pageerror', (error) => errors.push(error.message));
  await ledger.goto(`${origin}/app/vendors/${e.vendorId}`);
  await ledger.getByRole('heading', { name: 'Benchmark vendor' }).waitFor();
  await expensesPage.goto(`${origin}/app/expenses`);
  await expensesPage.getByText('Benchmark vendor', { exact: true }).waitFor();
  await page.goto(`${origin}/app/bookings/${bookingId}`);
  await page.getByRole('button', { name: 'Edit expense', exact: true }).waitFor();
  const results = { measuredAt: new Date().toISOString(), environment: 'Production client build, local Express, authenticated user lookup, MemoryStore session, disposable MongoDB replica set; warm loopback HTTP/database connections. Hosted latency is not measured.', samples: [], checks: [] };
  const installMeasurement = async (p) => p.evaluate(() => {
    document.addEventListener('click', (event) => {
      if (window.__saveMeasure && event.target.closest('button')?.textContent.trim() === 'Save Expense') window.__saveMeasure.start = performance.now();
    }, true);
    new MutationObserver(() => {
      const measure = window.__saveMeasure;
      if (!measure?.start || measure.end) return;
      const dialog = document.querySelector('[role="dialog"]');
      if ((!dialog || dialog.dataset.exiting !== undefined) && document.querySelector('.app-page')?.textContent.includes(measure.expected)) {
        requestAnimationFrame(() => { if (!measure.end) measure.end = performance.now(); });
      }
    }).observe(document.body, { childList: true, subtree: true, attributes: true });
  });
  await installMeasurement(page);
  await installMeasurement(expensesPage);
  const openEditor = async (p, surface) => {
    await p.bringToFront();
    if (surface === 'booking') await p.getByRole('button', { name: 'Edit expense', exact: true }).click();
    else await p.getByText('Benchmark vendor', { exact: true }).click();
    await p.getByRole('dialog', { name: 'Edit Expense' }).waitFor();
    await p.getByLabel('Amount Paid', { exact: true }).waitFor();
  };
  const awaitSave = async (p) => {
    await p.waitForFunction(() => Boolean(window.__saveMeasure?.end));
    await p.getByRole('dialog', { name: 'Edit Expense' }).waitFor({ state: 'hidden' });
    return p.evaluate(() => window.__saveMeasure.end - window.__saveMeasure.start);
  };
  const confirmStored = async (paid) => {
    const saved = await Expense.findById(e._id).lean();
    assert.equal(saved.paidAmount, paid);
    for (const field of ['baseAmount', 'inputCgst', 'inputSgst', 'inputIgst', 'tdsAmount', 'inputGst', 'amount', 'source']) assert.equal(saved[field], original[field], field);
    assert.equal(await Expense.countDocuments(), 1);
    assert.equal(await CashEntry.countDocuments(), 0);
    await ledger.getByText(formatMoney(paid), { exact: true }).first().waitFor();
    await page.getByText(`Paid: ${formatMoney(paid)}`, { exact: true }).first().waitFor();
    await expensesPage.getByText(formatMoney(paid), { exact: true }).first().waitFor();
  };
  let paid = 10.25;
  for (const [surface, p] of [['booking', page], ['expenses', expensesPage]]) {
    console.log(`Measuring ${surface} editor`);
    for (let index = 0; index < 14; index++) {
      paid = Math.round((paid + 10.05) * 100) / 100;
      await openEditor(p, surface);
      await p.getByLabel('Amount Paid', { exact: true }).fill(String(paid));
      await p.evaluate((expected) => { window.__saveMeasure = { expected }; }, formatMoney(paid));
      const start = requests.length;
      await p.getByRole('button', { name: 'Save Expense', exact: true }).click();
      const uiMs = await awaitSave(p);
      await confirmStored(paid);
      const writes = requests.slice(start).filter((r) => r.method === 'PUT');
      assert.equal(writes.length, 1);
      assert.equal(writes[0].path, `/api/expenses/${expenseId}`);
      if (index >= 2) results.samples.push({ surface, uiMs: round(uiMs), apiMs: writes[0].ms, commands: writes[0].commands });
    }
  }
  results.checks.push('Both surfaces persist decimal cumulative payments and immediately render confirmed values; other booking, expense and vendor ledger tabs refresh automatically.');
  results.checks.push('All repeated saves retain one expense, no duplicate cash payments, and unchanged GST, TDS, whole amount and provenance.');
  // Both entry points share field-level validation and keep invalid drafts open.
  for (const [surface, p] of [['booking', page], ['expenses', expensesPage]]) {
    await openEditor(p, surface);
    const start = requests.length;
    for (const [value, message] of [['1.005', 'Use at most 2 decimal places'], ['999999.99', 'Amount paid cannot exceed'], ['0', 'Recorded payments cannot be reduced']]) {
      await p.getByLabel('Amount Paid', { exact: true }).fill(value);
      await p.getByRole('button', { name: 'Save Expense', exact: true }).click();
      await p.getByRole('alert').filter({ hasText: message }).waitFor();
    }
    assert.equal(requests.slice(start).filter((r) => r.method === 'PUT').length, 0);
    await p.getByRole('dialog').press('Escape');
    await p.getByRole('dialog').waitFor({ state: 'hidden' });
  }
  results.checks.push('Negative/reduced, overprecise and excessive payments are rejected before writing, identically on both pages.');
  // A delayed save must remain pending and multiple submit events must coalesce.
  await openEditor(page, 'booking');
  const delayedPaid = Math.round((paid + 1.25) * 100) / 100;
  await page.getByLabel('Amount Paid', { exact: true }).fill(String(delayedPaid));
  let release;
  mutationGate = new Promise((resolve) => { release = resolve; });
  const delayedStart = requests.length;
  const started = page.waitForRequest((request) => request.method() === 'PUT');
  await page.getByRole('button', { name: 'Save Expense', exact: true }).click();
  await started;
  await page.evaluate(() => {
    const form = document.querySelector('[role="dialog"] form');
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  });
  assert.equal((await Expense.findById(e._id)).paidAmount, paid);
  assert.equal(await page.getByRole('dialog').isVisible(), true);
  mutationGate = null;
  release();
  await page.getByRole('dialog').waitFor({ state: 'hidden' });
  await confirmStored(delayedPaid);
  assert.equal(requests.slice(delayedStart).filter((r) => r.method === 'PUT').length, 1);
  paid = delayedPaid;
  results.checks.push('Delayed saves show no early success and repeated Enter/form submission issues one PUT.');
  // Injected server failure keeps draft and old balances, then supports retry.
  await openEditor(expensesPage, 'expenses');
  const retryPaid = Math.round((paid + 1.25) * 100) / 100;
  await expensesPage.getByLabel('Amount Paid', { exact: true }).fill(String(retryPaid));
  rejectMutation = true;
  await expensesPage.getByRole('button', { name: 'Save Expense', exact: true }).click();
  await expensesPage.getByText('Injected local database failure', { exact: true }).waitFor();
  assert.equal(await expensesPage.getByRole('dialog').isVisible(), true);
  assert.equal(await expensesPage.getByLabel('Amount Paid', { exact: true }).inputValue(), String(retryPaid));
  assert.equal((await Expense.findById(e._id)).paidAmount, paid);
  await expensesPage.getByRole('button', { name: 'Save Expense', exact: true }).click();
  await expensesPage.getByRole('dialog').waitFor({ state: 'hidden' });
  await confirmStored(retryPaid);
  results.checks.push('Failed saves preserve the draft and old balances; retry persists exactly once.');
  // Subsequent booking edits must use the advanced parent finance revision.
  await page.getByRole('button', { name: 'Edit booking', exact: true }).click();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await page.getByRole('button', { name: 'Edit booking', exact: true }).waitFor();
  results.checks.push('Booking remains editable after expense payment changes; the parent finance revision is refreshed.');
  for (const width of [375, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await openEditor(page, 'booking');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await page.getByLabel('Amount Paid', { exact: true }).scrollIntoViewIfNeeded();
    assert.equal(await page.getByLabel('Amount Paid', { exact: true }).isVisible(), true);
    await page.getByRole('dialog').press('Escape');
    await page.getByRole('dialog').waitFor({ state: 'hidden' });
  }
  results.checks.push('Shared editor opens and exposes Amount Paid without horizontal overflow on mobile, tablet and desktop.');
  assert.deepEqual(errors, []);
  for (const surface of ['booking', 'expenses']) {
    const samples = results.samples.filter((sample) => sample.surface === surface);
    results[surface] = { clickToConfirmedUiMs: summary(samples.map((sample) => sample.uiMs)), apiMs: summary(samples.map((sample) => sample.apiMs)) };
  }
  results.checks.push('No uncaught browser errors.');
  fs.writeFileSync(path.join(__dirname, 'results.json'), JSON.stringify(results, null, 2) + '\n');
  console.log(JSON.stringify({ booking: results.booking, expenses: results.expenses, checks: results.checks }, null, 2));
})().catch((error) => { console.error(error); process.exitCode = 1; }).finally(async () => {
  await browser?.close();
  if (server) await new Promise((resolve) => server.close(resolve));
  await mongoose.disconnect();
  await repl?.stop();
});
