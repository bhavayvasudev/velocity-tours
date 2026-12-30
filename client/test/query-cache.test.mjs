import { test } from 'node:test';
import assert from 'node:assert/strict';
import { apiFetch, setCsrfToken, setQueryAccount, clearQueryCache } from '../src/lib/api.js';
import { bookingAmountError } from '../src/lib/bookingAmount.js';

function fixture(t) {
  globalThis.window = new EventTarget();
  t.mock.property(globalThis, 'BroadcastChannel', undefined);
  setQueryAccount('account-a');
  t.after(() => { setCsrfToken(''); clearQueryCache(); delete globalThis.window; });
}

test('simultaneous private reads share one request, return independent bodies and invalidate after an edit', async (t) => {
  fixture(t);
  let calls = 0, value = 11800;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls++;
    assert.equal(options.credentials, 'include');
    assert.equal(options.cache, 'no-store');
    if (options.method === 'PUT') value = 23600.75;
    return Response.json({ value });
  });
  const responses = await Promise.all([apiFetch('/api/bookings/1'), apiFetch('/api/bookings/1')]);
  assert.deepEqual(await Promise.all(responses.map((r) => r.json())), [{ value: 11800 }, { value: 11800 }]);
  assert.equal(calls, 1);
  assert.equal((await (await apiFetch('/api/bookings/1')).json()).value, 11800);
  assert.equal(calls, 1);
  await apiFetch('/api/bookings/1', { method: 'PUT' });
  assert.equal((await (await apiFetch('/api/bookings/1')).json()).value, 23600.75);
  assert.equal(calls, 3);
});

test('account changes, logout, expiration and explicit fresh requests cannot reuse old private snapshots', async (t) => {
  fixture(t);
  let calls = 0, now = 100000;
  t.mock.method(Date, 'now', () => now);
  t.mock.method(globalThis, 'fetch', async () => Response.json({ call: ++calls }));
  const read = async (options) => (await (await apiFetch('/api/customers', options)).json()).call;
  assert.equal(await read(), 1);
  assert.equal(await read(), 1);
  assert.equal(await read({ fresh: true }), 2);
  now += 15001;
  assert.equal(await read(), 3);
  setQueryAccount('account-b');
  assert.equal(await read(), 4);
  setCsrfToken('');
  assert.equal(await read(), 5);
  assert.equal(await read(), 6);
});

test('individual, selected and all-orphan deletion invalidate cached balances, expenses, GST and dashboard data', async (t) => {
  fixture(t);
  let revision = 0;
  const reads = new Map();
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (options.method === 'POST') {
      assert.equal(url, '/api/data-cleanup/execute');
      assert.equal(JSON.parse(options.body).confirmed, true);
      revision++;
    } else reads.set(url, (reads.get(url) || 0) + 1);
    return Response.json({ revision });
  });
  const urls = ['/api/vendors', '/api/expenses', '/api/bookings/overview', '/api/gst/filings', '/api/cash/summary'];
  const read = async () => Promise.all(urls.map(async (url) => (await (await apiFetch(url)).json()).revision));
  assert.deepEqual(await read(), urls.map(() => 0));
  assert.deepEqual(await read(), urls.map(() => 0));
  for (const body of [
    { selection: [{ type: 'vendor-expenses', id: 'one' }], confirmed: true },
    { selection: [{ type: 'vendor-expenses', id: 'two' }, { type: 'cashentries', id: 'three' }], confirmed: true },
    { allOrphans: true, confirmed: true },
  ]) {
    await apiFetch('/api/data-cleanup/execute', { method: 'POST', body: JSON.stringify(body) });
    assert.deepEqual(await read(), urls.map(() => revision));
  }
  assert.deepEqual([...reads.values()], urls.map(() => 4));
});

test('aborting a StrictMode consumer does not cancel another consumer of the same request', async (t) => {
  fixture(t);
  let finish, calls = 0;
  t.mock.method(globalThis, 'fetch', () => { calls++; return new Promise((resolve) => { finish = resolve; }); });
  const controller = new AbortController();
  const first = apiFetch('/api/expenses', { signal: controller.signal });
  const second = apiFetch('/api/expenses');
  const rejected = assert.rejects(first, { name: 'AbortError' });
  controller.abort();
  finish(Response.json([{ amount: 1 }]));
  await rejected;
  assert.deepEqual(await (await second).json(), [{ amount: 1 }]);
  assert.equal(calls, 1);
});

test('a late response cannot revive data after a mutation or account switch; errors are never cached', async (t) => {
  fixture(t);
  let finish;
  t.mock.method(globalThis, 'fetch', () => new Promise((resolve) => { finish = resolve; }));
  const old = apiFetch('/api/bookings');
  const rejected = assert.rejects(old, { name: 'AbortError' });
  setQueryAccount('account-b');
  finish(Response.json([{ clientName: 'Old account' }]));
  await rejected;
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async () => { calls++; return Response.json({ message: 'Unavailable' }, { status: 503 }); });
  await apiFetch('/api/bookings'); await apiFetch('/api/bookings');
  assert.equal(calls, 2);
});

test('expired or unauthorized server sessions clear all private cache entries', async (t) => {
  fixture(t);
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async (url) => { calls++; return url.includes('auth') ? Response.json({ code: 'SESSION_EXPIRED' }, { status: 401 }) : Response.json([]); });
  await apiFetch('/api/bookings'); await apiFetch('/api/bookings');
  assert.equal(calls, 1);
  await apiFetch('/api/auth/session');
  await apiFetch('/api/bookings');
  assert.equal(calls, 3);
});

test('INR validation accepts paise and rejects invalid, overprecise or underpaid booking values', () => {
  for (const value of [11800, '11800.50', '0.01', '999999999999.99']) assert.equal(bookingAmountError(value), '');
  for (const value of [null, undefined, true, [], {}, '', ' ', 0, -1, Infinity, NaN, 1.005, '1e3', '1.234', 1000000000000]) assert.ok(bookingAmountError(value), String(value));
  assert.equal(bookingAmountError('100.24', 100.25), 'Booking value cannot be less than recorded receipts.');
  assert.equal(bookingAmountError('100.25', 100.25), '');
});
