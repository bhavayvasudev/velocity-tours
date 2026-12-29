// Local synthetic benchmark only. Never reads MONGO_URI or production records.
const fs = require('node:fs');
const path = require('node:path');
const { performance } = require('node:perf_hooks');
const { gzipSync } = require('node:zlib');
const express = require('express');
const session = require('express-session');
const mongoose = require('mongoose');
const { MongoMemoryReplSet } = require('mongodb-memory-server');
process.env.NODE_ENV = 'test';
process.env.MONGO_URI = '';
const { createApp } = require('../server');
const { loadAuthConfig } = require('../config/auth');
const Booking = require('../models/Booking');
const Expense = require('../models/Expense');
const Vendor = require('../models/Vendor');
const CashEntry = require('../models/CashEntry');
const User = require('../models/User');
const { createDatabase } = require('../services/database');
const { createSessionInitializer } = require('../services/sessionStore');
const { createBenchmarkGoogleProvider } = require('./performance-google-provider.cjs');

async function fixture({ port = 4173, compress = false, distDirectory } = {}) {
  const started = performance.now();
  const repl = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  const database = createDatabase({ uri: () => repl.getUri(), logger: { log() {}, error() {} } });
  const connectStart = performance.now();
  await database.connect();
  const connectionMs = performance.now() - connectStart;
  const warmStart = performance.now();
  await database.connect();
  const warmConnectionMs = performance.now() - warmStart;
  await Promise.all([Booking, Expense, Vendor, CashEntry, User].map((model) => model.createCollection()));
  const user = await User.create({ name: 'Benchmark Owner', email: 'benchmark@example.com', googleId: 'benchmark', role: 'admin' });
  const vendor = await Vendor.create({ name: 'Synthetic vendor' });
  const bookings = await Booking.insertMany(Array.from({ length: 1000 }, (_, i) => ({
    name: `Synthetic flight ${i}`, clientName: `Synthetic customer ${i % 100}`,
    totalClientPayment: 11800.50, clientPaidAmount: 1000, paymentStatus: 'partial',
    date: new Date(2026, i % 12, 15), remarks: 'Synthetic benchmark record',
  })));
  await Expense.insertMany(bookings.flatMap((b) => [0, 1].map(() => ({
    bookingId: b._id, vendorId: vendor._id, vendorName: vendor.name, amount: 2950,
    paidAmount: 100, inputGst: 450, date: b.date, source: 'booking-generated',
  }))));
  await CashEntry.insertMany(Array.from({ length: 1000 }, (_, i) => ({ type: i % 2 ? 'received' : 'deposited', bank: 'Synthetic bank', amount: 500 })));
  const origin = `http://127.0.0.1:${port}`;
  const config = loadAuthConfig({ NODE_ENV: 'test', APP_ORIGIN: origin, API_ORIGIN: origin,
    ALLOWED_GOOGLE_EMAILS: user.email, GOOGLE_CLIENT_ID: 'fixture', GOOGLE_CLIENT_SECRET: 'fixture',
    SESSION_SECRET: 'local-benchmark-fixture-secret-at-least-32-characters', MONGO_URI: 'mongodb://unused/fixture' });
  const store = new session.MemoryStore();
  const google = await createBenchmarkGoogleProvider(config, user);
  const app = express();
  app.use('/api', (req, res, next) => { req.url = '/api' + req.url; next(); }, createApp({ config, store, provider: google.provider, databaseReady: database.ready }));
  const dist = distDirectory || path.resolve(__dirname, '../../client/dist');
  if (compress) app.use((req, res, next) => {
    // Match CDN text compression without adding a production dependency.
    if (!/\bgzip\b/.test(req.headers['accept-encoding'] || '')) return next();
    const pathname = new URL(req.url, origin).pathname;
    if (!pathname.startsWith('/assets/') && path.extname(pathname) && !pathname.endsWith('.html')) return next();
    const file = pathname.startsWith('/assets/') ? path.join(dist, pathname) : path.join(dist, 'index.html');
    if (!/\.(?:js|css|html)$/.test(file) || !fs.existsSync(file)) return next();
    res.type(path.extname(file)).set({ 'Content-Encoding': 'gzip', Vary: 'Accept-Encoding' }).send(gzipSync(fs.readFileSync(file)));
  });
  app.use(express.static(dist));
  app.get('/{*path}', (req, res) => res.sendFile(path.join(dist, 'index.html')));
  const server = app.listen(port, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  // Obtain the cookie through the real begin/callback/session middleware.
  // Only Google's network transport is simulated, as in auth.test.cjs.
  const start = await fetch(origin + '/api/auth/google', { redirect: 'manual' });
  const transactionCookie = start.headers.getSetCookie().find((value) => value.startsWith(config.cookieName + '='))?.split(';')[0];
  const callback = await fetch(google.callback(start.headers.get('location')), { redirect: 'manual', headers: { Cookie: transactionCookie } });
  if (callback.status !== 303 || callback.headers.get('location') !== origin + '/app') throw new Error('Benchmark Google login failed');
  const cookie = callback.headers.getSetCookie().find((value) => value.startsWith(config.cookieName + '='))?.split(';')[0];
  const cookieValue = decodeURIComponent(cookie.slice(cookie.indexOf('=') + 1));
  const close = async () => { await new Promise((resolve) => server.close(resolve)); await mongoose.disconnect(); await repl.stop(); };
  return { server, close, cookie, cookieValue, cookieName: config.cookieName, origin, bookingId: String(bookings[0]._id), connectionMs, warmConnectionMs, fixtureStartupMs: performance.now() - started };
}

async function measure(output) {
  const f = await fixture();
  try {
    const results = { measuredAt: new Date().toISOString(), environment: 'local synthetic replica set; 1000 bookings, 2000 expenses, 1000 cash entries; MemoryStore sessions',
      connectionMs: f.connectionMs, warmConnectionMs: f.warmConnectionMs, fixtureStartupMs: f.fixtureStartupMs, endpoints: {} };
    const initialize = createSessionInitializer({ config: { sessionMaxAge: 3600000 }, database: { connect: async () => mongoose.connection.getClient() } });
    const sessionStart = performance.now();
    await initialize();
    results.mongoSessionStoreInitializationMs = performance.now() - sessionStart;
    const reuseStart = performance.now();
    await initialize();
    results.mongoSessionStoreReuseMs = performance.now() - reuseStart;
    for (const route of ['/api/auth/session', '/api/bookings', '/api/bookings?page=1&limit=10', '/api/bookings/overview', '/api/expenses', '/api/expenses?groupBy=booking', '/api/cash/summary', '/api/vendors', `/api/bookings/${f.bookingId}`]) {
      const samples = [];
      let bytes;
      for (let i = 0; i < 11; i++) {
        const start = performance.now();
        const res = await fetch(f.origin + route, { headers: { Cookie: f.cookie } });
        const body = await res.text();
        if (!res.ok) throw new Error(`${route}: ${res.status} ${body}`);
        bytes = Buffer.byteLength(body);
        samples.push(performance.now() - start);
      }
      const warm = samples.slice(1).sort((a, b) => a - b);
      results.endpoints[route.replace(f.bookingId, ':id')] = { firstRequestMs: samples[0], warmMedianMs: warm[5], warmP95Ms: warm[9], responseBytes: bytes };
    }
    results.queryPlans = {};
    for (const [name, query] of [['bookingDate', Booking.find().sort({ date: -1 })], ['bookingExpenses', Expense.find({ bookingId: f.bookingId })]]) {
      const explain = await query.explain('executionStats');
      results.queryPlans[name] = explain.executionStats;
    }
    // Proposed indexes are tested ONLY on this disposable synthetic database.
    await Booking.collection.createIndex({ date: -1, _id: -1 });
    await Expense.collection.createIndex({ bookingId: 1 });
    results.queryPlansWithProposedLocalIndexes = {};
    for (const [name, query] of [['bookingDate', Booking.find().sort({ date: -1, _id: -1 })], ['bookingExpenses', Expense.find({ bookingId: f.bookingId })]]) {
      results.queryPlansWithProposedLocalIndexes[name] = (await query.explain('executionStats')).executionStats;
    }
    const dist = path.resolve(__dirname, '../../client/dist');
    const html = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
    const initial = [...html.matchAll(/(?:src|href)="(\/assets\/[^\"]+\.js)"/g)].map((m) => path.basename(m[1]));
    results.bundles = fs.readdirSync(path.join(dist, 'assets')).filter((n) => n.endsWith('.js')).map((name) => {
      const data = fs.readFileSync(path.join(dist, 'assets', name));
      return { name, bytes: data.length, gzipBytes: gzipSync(data).length, initial: initial.includes(name) };
    });
    results.initialBytes = results.bundles.filter((b) => b.initial).reduce((sum, b) => sum + b.bytes, 0);
    results.initialGzipBytes = results.bundles.filter((b) => b.initial).reduce((sum, b) => sum + b.gzipBytes, 0);
    results.stylesheets = fs.readdirSync(path.join(dist, 'assets')).filter((name) => name.endsWith('.css')).map((name) => {
      const bytes = fs.readFileSync(path.join(dist, 'assets', name));
      return { name, bytes: bytes.length, gzipBytes: gzipSync(bytes).length };
    });
    fs.writeFileSync(output, JSON.stringify(results, null, 2) + '\n');
    console.log(`Wrote ${output}; initial JS ${results.initialBytes} bytes (${results.initialGzipBytes} gzip)`);
  } finally { await f.close(); }
}
module.exports = { fixture };
if (require.main === module) measure(process.argv[2] || 'performance.json').catch((error) => { console.error(error); process.exitCode = 1; });
