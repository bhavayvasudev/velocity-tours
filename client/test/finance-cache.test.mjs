import { test } from 'node:test';
import assert from 'node:assert/strict';
import { apiFetch, setCsrfToken } from '../src/lib/api.js';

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
  assert.deepEqual(messages, ['changed', 'changed', 'changed', 'changed']);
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
