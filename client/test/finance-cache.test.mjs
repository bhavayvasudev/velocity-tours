import { test } from 'node:test';
import assert from 'node:assert/strict';
import { apiFetch, setCsrfToken, setQueryAccount, financeSourceId } from '../src/lib/api.js';
import { readCachedJson, seedQueryCache } from '../src/lib/queryCache.js';

test('financial mutations invalidate local and cross-tab snapshots; reads bypass browser cache', async (t) => {
  const browser = new EventTarget();
  const events = [];
  const messages = [];
  const calls = [];
  browser.addEventListener('velocity:finance-changed', () => events.push('changed'));
  globalThis.window = browser;
  t.after(() => { delete globalThis.window; });
  t.mock.property(globalThis, 'BroadcastChannel', class {
    constructor(name) { assert.equal(name, 'velocity-finance'); }
    postMessage(message) { messages.push(message); }
    close() {}
  });
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push({ url, options });
    return new Response('{}', { status: url.includes('blocked') ? 409 : 200 });
  });
  setCsrfToken('fixture-csrf');
  await apiFetch('/api/bookings/123', { method: 'DELETE' });
  await apiFetch('/api/expenses/123', { method: 'PUT' });
  await apiFetch('/api/data-cleanup/execute', { method: 'POST' });
  await apiFetch('/api/data-cleanup/recalculate', { method: 'POST' });
  await apiFetch('/api/data-cleanup/backup', { method: 'POST' });
  await apiFetch('/api/bookings');
  await apiFetch('/api/bookings/blocked', { method: 'DELETE' });
  await apiFetch('/api/auth/logout', { method: 'POST' });
  assert.deepEqual(events, ['changed', 'changed', 'changed', 'changed']);
  assert.deepEqual(messages, Array.from({ length: 4 }, () => ({ type: 'changed', source: financeSourceId })));
  for (const { options } of calls) {
    assert.equal(options.cache, 'no-store');
    assert.equal(options.credentials, 'include');
  }
  assert.equal(calls[0].options.headers.get('X-CSRF-Token'), 'fixture-csrf');
  assert.equal(calls[5].options.headers.has('X-CSRF-Token'), false);
  setCsrfToken('');
});

test('financial mutations still succeed when BroadcastChannel is unavailable', async (t) => {
  const browser = new EventTarget();
  let changes = 0;
  browser.addEventListener('velocity:finance-changed', () => changes++);
  globalThis.window = browser;
  t.after(() => { delete globalThis.window; });
  t.mock.property(globalThis, 'BroadcastChannel', undefined);
  t.mock.method(globalThis, 'fetch', async () => new Response('{}'));
  assert.equal((await apiFetch('/api/bookings', { method: 'POST' })).ok, true);
  assert.equal(changes, 1);
});

test('confirmed booking mutations refresh peers and seed only their own list without refetching it', async (t) => {
  globalThis.window = new EventTarget();
  t.mock.property(globalThis, 'BroadcastChannel', undefined);
  setQueryAccount('booking-owner');
  t.after(() => { setCsrfToken(''); delete globalThis.window; });
  const sources = [];
  window.addEventListener('velocity:query-refresh', (event) => sources.push(event.detail?.source));
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push(url);
    assert.equal(options.refreshSource, undefined, 'Local event metadata is never sent to fetch');
    return Response.json({ items: [], total: 0 });
  });
  const list = '/api/bookings?page=1&limit=10';
  await apiFetch(list);
  await apiFetch('/api/bookings/overview');
  await apiFetch('/api/cash/summary');
  await apiFetch('/api/bookings', { method: 'POST', refreshSource: 'bookings' });
  assert.deepEqual(sources, ['bookings']);
  assert.equal(readCachedJson('/api/bookings/overview'), undefined);
  assert.equal(readCachedJson('/api/cash/summary'), undefined);
  const snapshot = { items: [{ _id: 'confirmed', totalClientPayment: 11800 }], total: 1, page: 1, limit: 10 };
  seedQueryCache(list, snapshot, 'booking-owner');
  assert.deepEqual(await (await apiFetch(list)).json(), snapshot);
  assert.equal(calls.length, 4, 'The confirmed list is reused without a GET');
  setQueryAccount('different-account');
  seedQueryCache(list, snapshot, 'booking-owner');
  assert.equal(readCachedJson(list), undefined, 'A late save cannot seed another account');
  setCsrfToken('');
  seedQueryCache(list, snapshot, 'booking-owner');
  assert.equal(readCachedJson(list), undefined, 'A late save cannot seed a signed-out account');
});
