import { test } from 'node:test';
import assert from 'node:assert/strict';
import { apiFetch, setQueryAccount, setCsrfToken, clearQueryCache } from '../src/lib/api.js';
import { readCachedJson } from '../src/lib/queryCache.js';
import { routeDataUrls } from '../src/lib/navigation.js';

test('intent prefetch shares decoded, bounded private snapshots with page reads', async (t) => {
  globalThis.window = new EventTarget();
  t.mock.property(globalThis, 'BroadcastChannel', undefined);
  setQueryAccount('a');
  t.after(() => { setCsrfToken(''); delete globalThis.window; });
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async () => { calls++; return Response.json({ items: [{ total: 11800 }], total: 1 }); });
  const [url] = routeDataUrls('/app/bookings');
  await Promise.all([apiFetch(url), apiFetch(url)]);
  assert.equal(calls, 1);
  assert.equal(readCachedJson(url).items[0].total, 11800);
  await apiFetch(url, { revalidate: true });
  assert.equal(calls, 1, 'Rapid revisits do not re-download fresh records');
  clearQueryCache();
  assert.equal(readCachedJson(url), undefined);
  setQueryAccount('b');
  assert.equal(readCachedJson(url), undefined);
});

test('aging valid snapshots paint immediately while a deduplicated revalidation runs', async (t) => {
  globalThis.window = new EventTarget();
  setQueryAccount('a');
  t.after(() => { setCsrfToken(''); delete globalThis.window; });
  let now = 100000, finish;
  t.mock.method(Date, 'now', () => now);
  t.mock.method(globalThis, 'fetch', async () => Response.json({ total: 1 }));
  await apiFetch('/api/bookings');
  now += 8000;
  t.mock.method(globalThis, 'fetch', () => new Promise((resolve) => { finish = resolve; }));
  const refreshing = apiFetch('/api/bookings', { revalidate: true });
  const peer = apiFetch('/api/bookings', { revalidate: true });
  assert.deepEqual(readCachedJson('/api/bookings'), { total: 1 });
  finish(Response.json({ total: 2 }));
  await Promise.all([refreshing, peer]);
  assert.deepEqual(readCachedJson('/api/bookings'), { total: 2 });
  now += 15001;
  assert.equal(readCachedJson('/api/bookings'), undefined);
});

test('revalidation cannot restore private snapshots after mutation, logout or account switch', async (t) => {
  globalThis.window = new EventTarget();
  t.mock.property(globalThis, 'BroadcastChannel', undefined);
  t.after(() => { setCsrfToken(''); delete globalThis.window; });
  for (const invalidate of [() => clearQueryCache(), () => setCsrfToken(''), () => setQueryAccount('b')]) {
    setQueryAccount('a');
    let finish;
    t.mock.method(globalThis, 'fetch', () => new Promise((resolve) => { finish = resolve; }));
    const request = apiFetch('/api/bookings');
    const rejected = assert.rejects(request, { name: 'AbortError' });
    invalidate();
    finish(Response.json({ private: 'a' }));
    await rejected;
    assert.equal(readCachedJson('/api/bookings'), undefined);
  }
});
