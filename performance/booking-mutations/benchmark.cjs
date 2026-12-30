// Real browser + disposable MongoDB replica set. Never reads server/.env.
// Run after `npm --prefix client run build`:
// node performance/booking-mutations/benchmark.cjs before|after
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
const phase = process.argv[2] || 'after';
const samples = Number(process.env.SAMPLES || 12);
const context = new AsyncLocalStorage();
const requests = [];
let mutationGate = null;
let rejectMutation = false;
let repl, server, browser;
const round = (n) => Math.round(n * 10) / 10;
const summary = (rows, field) => {
  const values = rows.map((r) => r[field]).sort((a, b) => a - b);
  return { min: values[0], median: values[Math.floor(values.length / 2)], p95: values[Math.ceil(values.length * .95) - 1], max: values.at(-1) };
};

(async () => {
  repl = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
  await mongoose.connect(repl.getUri(), { dbName: 'booking_latency_only', autoIndex: false, monitorCommands: true });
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
    if (req.path.startsWith('/api/bookings') && ['POST', 'DELETE'].includes(req.method)) {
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
  await page.goto(origin + '/app/bookings');
  await page.getByRole('button', { name: 'New Booking', exact: true }).waitFor();
  await page.evaluate(() => {
    window.__measure = null;
    document.addEventListener('click', (e) => {
      const button = e.target.closest('button');
      if (!window.__measure || !button || !/^(Create Booking|Delete Booking|Delete)$/.test(button.textContent.trim())) return;
      window.__measure.start = performance.now();
      window.__measure.button = button.textContent.trim();
    }, true);
    new MutationObserver(() => {
      const m = window.__measure;
      if (!m?.start || m.end) return;
      const row = [...document.querySelectorAll('.booking-name strong')].some((el) => el.textContent === m.name);
      const dialog = document.querySelector('[role="dialog"]');
      if ((m.action === 'create' ? row : !row) && (!dialog || dialog.dataset.exiting !== undefined)) {
        requestAnimationFrame(() => { if (!m.end) m.end = performance.now(); });
      }
    }).observe(document.body, { subtree: true, childList: true, attributes: true });
  });
  const results = [];
  for (let index = 0; index < samples + 2; index++) {
    const name = `Latency booking ${index}`;
    await page.getByRole('button', { name: 'New Booking', exact: true }).click();
    await page.getByLabel('Trip Name', { exact: true }).fill(name);
    await page.getByLabel('Customer Name', { exact: true }).fill('Benchmark customer');
    await page.getByLabel('Booking value (INR)', { exact: true }).fill('11800');
    const startRequest = requests.length;
    await page.evaluate(({ name }) => { window.__measure = { name, action: 'create' }; }, { name });
    await page.getByRole('button', { name: 'Create Booking', exact: true }).click();
    await page.waitForFunction(() => window.__measure?.end);
    const createdMs = await page.evaluate(() => Math.round((window.__measure.end - window.__measure.start) * 10) / 10);
    const booking = await Booking.findOne({ name }).lean();
    assert.ok(booking, 'UI confirmation must represent a persisted booking');
    await page.waitForTimeout(250);
    const createRequests = requests.slice(startRequest);
    // Include actual associated costs and payments in every deletion sample.
    const expense = await Expense.create({ bookingId: booking._id, vendorName: 'Benchmark vendor', amount: 5900, paidAmount: 100 });
    await CashEntry.create({ bookingId: booking._id, expenseId: expense._id, type: 'received', amount: 100 });
    const deleteRequest = requests.length;
    await page.getByRole('button', { name: `Actions for ${name}`, exact: true }).click();
    const opening = performance.now();
    await page.getByRole('menuitem', { name: 'Delete booking', exact: true }).click();
    const remove = page.getByRole('button', { name: /^(Delete Booking|Delete)$/ });
    await remove.waitFor();
    await page.waitForFunction(() => [...document.querySelectorAll('button')].some((b) => /^(Delete Booking|Delete)$/.test(b.textContent.trim()) && !b.disabled));
    const dialogReadyMs = round(performance.now() - opening);
    await page.evaluate(({ name }) => { window.__measure = { name, action: 'delete' }; }, { name });
    await remove.click();
    await page.waitForFunction(() => window.__measure?.end);
    const deletedMs = await page.evaluate(() => Math.round((window.__measure.end - window.__measure.start) * 10) / 10);
    assert.equal(await Booking.exists({ _id: booking._id }), null);
    assert.equal(await Expense.exists({ bookingId: booking._id }), null);
    assert.equal(await CashEntry.exists({ bookingId: booking._id }), null);
    await page.waitForTimeout(250);
    if (index >= 2) results.push({ createdMs, deletedMs, dialogReadyMs, createRequests, deleteRequests: requests.slice(deleteRequest) });
    console.log(`${phase} ${index}: create=${createdMs}ms delete=${deletedMs}ms`);
  }
  const regression = [];
  if (phase === 'after') {
    console.log('Regression: delayed creation');
    if (await page.getByRole('button', { name: 'Dismiss notification' }).count()) await page.getByRole('button', { name: 'Dismiss notification' }).click();
    const browserRequests = [];
    page.on('request', (request) => { if (request.url().includes('/api/')) browserRequests.push({ url: request.url(), method: request.method() }); });
    const fillBooking = async (name) => {
      await page.getByRole('button', { name: 'New Booking', exact: true }).click();
      await page.getByLabel('Trip Name', { exact: true }).fill(name);
      await page.getByLabel('Customer Name', { exact: true }).fill('QA customer');
      await page.getByLabel('Booking value (INR)', { exact: true }).fill('11800');
    };
    const openDelete = async (name) => {
      await page.getByRole('button', { name: `Actions for ${name}`, exact: true }).click();
      await page.getByRole('menuitem', { name: 'Delete booking', exact: true }).click();
      await page.getByRole('button', { name: 'Delete', exact: true }).waitFor();
    };
    let release;
    mutationGate = new Promise((resolve) => { release = resolve; });
    await fillBooking('QA delayed creation');
    let offset = browserRequests.length;
    await page.getByRole('button', { name: 'Create Booking', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('button[data-pending]') || [...document.querySelectorAll('button')].some((b) => b.textContent.includes('Create Booking') && b.disabled));
    await page.locator('form').evaluate((form) => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await page.waitForTimeout(100);
    assert.equal(await Booking.exists({ name: 'QA delayed creation' }), null);
    assert.equal(await page.locator('.booking-name strong').filter({ hasText: 'QA delayed creation' }).count(), 0);
    assert.equal(browserRequests.slice(offset).filter((r) => r.method === 'POST').length, 1);
    assert.equal(await page.getByText('Booking created successfully.', { exact: true }).count(), 0);
    mutationGate = null; release();
    await page.getByText('QA delayed creation', { exact: true }).waitFor();
    await page.waitForTimeout(250);
    assert.equal(await Booking.countDocuments({ name: 'QA delayed creation' }), 1);
    assert.deepEqual(browserRequests.slice(offset).map((r) => r.method), ['POST'], 'Default creation issues no list or directory refetch');
    regression.push('Delayed creation shows pending feedback, prevents duplicate form submits, confirms only after persistence, and uses one HTTP request');
    console.log('Regression: failed creation');
    await page.getByRole('button', { name: 'Dismiss notification' }).click();
    await fillBooking('QA failed creation');
    rejectMutation = true;
    await page.getByRole('button', { name: 'Create Booking', exact: true }).click();
    await page.getByRole('alert').waitFor();
    assert.equal(await Booking.exists({ name: 'QA failed creation' }), null);
    assert.ok(await page.getByRole('dialog').isVisible());
    assert.equal(await page.getByRole('button', { name: 'Create Booking', exact: true }).isEnabled(), true);
    await page.getByRole('button', { name: 'Close', exact: true }).click();
    await page.getByRole('dialog').waitFor({ state: 'hidden' });
    await page.getByRole('button', { name: 'Dismiss notification' }).click();
    regression.push('Failed creation keeps the form and inputs, shows an error, permits retry, and never shows success');
    console.log('Regression: cancel deletion');
    offset = browserRequests.length;
    await openDelete('QA delayed creation');
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    await page.getByRole('dialog').waitFor({ state: 'hidden' });
    assert.equal(browserRequests.length, offset, 'Opening and cancelling deletion does not request financial impact');
    assert.ok(await Booking.exists({ name: 'QA delayed creation' }));
    regression.push('Deletion opens without an API call; Cancel leaves the database unchanged');
    console.log('Regression: responsive deletion and failures');
    await openDelete('QA delayed creation');
    for (const width of [375, 768, 1440]) {
      await page.setViewportSize({ width, height: 1000 });
      await page.screenshot({ path: path.join(__dirname, `delete-${width}.png`), animations: 'disabled' });
      assert.equal(await page.getByRole('button', { name: 'Cancel', exact: true }).isVisible(), true);
      assert.equal(await page.getByRole('button', { name: 'Delete', exact: true }).isVisible(), true);
      const bounds = await page.getByRole('dialog').boundingBox();
      assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= width + 1);
    }
    regression.push('Cancel and Delete fit desktop, tablet and mobile dialog widths');
    rejectMutation = true;
    await page.getByRole('button', { name: 'Delete', exact: true }).click();
    await page.getByRole('alert').waitFor();
    assert.ok(await Booking.exists({ name: 'QA delayed creation' }));
    assert.ok(await page.getByRole('dialog').isVisible());
    regression.push('Failed deletion keeps the booking and dialog, shows an error, and permits retry');
    mutationGate = new Promise((resolve) => { release = resolve; });
    offset = browserRequests.length;
    await page.getByRole('button', { name: 'Delete', exact: true }).click();
    await page.waitForFunction(() => [...document.querySelectorAll('button')].some((b) => b.textContent.trim() === 'Delete' && b.disabled));
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(100);
    assert.ok(await Booking.exists({ name: 'QA delayed creation' }));
    assert.equal(await page.getByRole('button', { name: 'Cancel', exact: true }).isDisabled(), true);
    assert.equal(browserRequests.slice(offset).filter((r) => r.method === 'DELETE').length, 1);
    mutationGate = null; release();
    await page.getByRole('dialog').waitFor({ state: 'hidden' });
    assert.equal(await Booking.exists({ name: 'QA delayed creation' }), null);
    await page.waitForTimeout(250);
    assert.deepEqual(browserRequests.slice(offset).map((r) => r.method), ['DELETE']);
    regression.push('Delayed deletion locks both buttons, prevents duplicate requests, and removes the row only after database confirmation');
    console.log('Regression: cross-tab refresh');
    // Two real tabs: broadcast invalidation must refresh the mounted peer.
    const peer = await browserContext.newPage();
    await peer.goto(origin + '/app/bookings');
    await peer.getByRole('button', { name: 'New Booking', exact: true }).waitFor();
    await fillBooking('QA cross-tab creation');
    await page.getByRole('button', { name: 'Create Booking', exact: true }).click();
    await peer.getByText('QA cross-tab creation', { exact: true }).waitFor();
    await openDelete('QA cross-tab creation');
    await page.getByRole('button', { name: 'Delete', exact: true }).click();
    await peer.getByText('QA cross-tab creation', { exact: true }).waitFor({ state: 'hidden' });
    await peer.close();
    regression.push('A second open tab automatically reflects committed creation and deletion');
    console.log('Regression: pagination');
    // Server pagination: deleting the final row of page two moves back once.
    await Booking.insertMany(Array.from({ length: 11 }, (_, i) => ({ name: `QA page ${i}`, clientName: 'QA customer', totalClientPayment: 11800, date: new Date() })));
    await page.evaluate(() => { const channel = new BroadcastChannel('velocity-finance'); channel.postMessage('changed'); channel.close(); });
    await page.getByRole('button', { name: 'Next page', exact: true }).click();
    await page.waitForFunction(() => document.querySelectorAll('.booking-name strong').length === 1);
    const last = await page.locator('.booking-name strong').textContent();
    await openDelete(last);
    offset = browserRequests.length;
    await page.getByRole('button', { name: 'Delete', exact: true }).click();
    await page.waitForFunction(() => document.querySelectorAll('.booking-name strong').length === 10);
    await page.waitForTimeout(250);
    assert.equal(browserRequests.slice(offset).filter((r) => r.method === 'GET' && r.url.includes('/api/bookings?')).length, 1);
    assert.ok((await page.locator('.table-footer').textContent()).includes('10 records'));
    regression.push('Deleting the final row on a later page returns to the previous page with one background GET and accurate totals');
    console.log('Regression: sorting and page refill');
    await page.getByRole('button', { name: 'Booking / Customer', exact: true }).click();
    await fillBooking('AAA sorted creation');
    offset = browserRequests.length;
    await page.getByRole('button', { name: 'Create Booking', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('.table-footer')?.textContent.includes('11 records'));
    await page.waitForTimeout(250);
    assert.equal(browserRequests.slice(offset).filter((r) => r.method === 'GET' && r.url.includes('/api/bookings?')).length, 1);
    assert.equal(await page.locator('.booking-name strong').first().textContent(), 'AAA sorted creation');
    await openDelete('AAA sorted creation');
    offset = browserRequests.length;
    await page.getByRole('button', { name: 'Delete', exact: true }).click();
    await page.waitForFunction(() => document.querySelectorAll('.booking-name strong').length === 10 && document.querySelector('.table-footer')?.textContent.includes('10 records'));
    await page.waitForTimeout(250);
    assert.equal(browserRequests.slice(offset).filter((r) => r.method === 'GET' && r.url.includes('/api/bookings?')).length, 1);
    regression.push('Sorted creation reconciles once; deleting from a full page fills the gap with one GET and keeps server order and totals');
    console.log('Regression: deletion from booking details');
    const detailName = await page.locator('.booking-name strong').first().textContent();
    const detailBooking = await Booking.findOne({ name: detailName }).lean();
    await page.locator('.booking-name').first().click();
    await page.getByRole('button', { name: 'More actions', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Delete booking', exact: true }).click();
    offset = browserRequests.length;
    await page.getByRole('button', { name: 'Delete', exact: true }).click();
    await page.waitForURL(origin + '/app/bookings');
    await page.getByRole('button', { name: 'New Booking', exact: true }).waitFor();
    assert.equal(await Booking.findById(detailBooking._id), null);
    const detailReads = browserRequests.slice(offset).filter((r) => r.method === 'GET' &&
      (r.url.endsWith(`/api/bookings/${detailBooking._id}`) || r.url.endsWith(`/api/expenses/booking/${detailBooking._id}`)));
    assert.deepEqual(detailReads, []);
    regression.push('Deletion from booking details returns to the list without refetching the deleted booking or its costs');
  }
  const result = { phase, environment: 'Loopback HTTP, production build, real isolated MongoDB replica set; 2 warmups excluded; seeded local session; no production writes', samples, create: summary(results, 'createdMs'), delete: summary(results, 'deletedMs'), dialog: summary(results, 'dialogReadyMs'), regression, errors, results };
  fs.writeFileSync(path.join(__dirname, `${phase}.json`), JSON.stringify(result, null, 2) + '\n');
  console.log(JSON.stringify({ ...result, results: undefined }, null, 2));
})().catch((error) => { console.error(error); process.exitCode = 1; }).finally(async () => {
  await browser?.close();
  if (server) await new Promise((resolve) => server.close(resolve));
  await mongoose.disconnect();
  await repl?.stop();
});
