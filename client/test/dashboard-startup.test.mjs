import { test } from 'node:test';
import assert from 'node:assert/strict';
import { apiFetch, setCsrfToken, setQueryAccount, clearQueryCache } from '../src/lib/api.js';
import { cachedRequest, readCachedJson } from '../src/lib/queryCache.js';

test('verified startup responses render from private memory, coalesce reads, expire and clear across accounts', async (t) => {
  globalThis.window = new EventTarget();
  let now = 100000;
  let calls = 0;
  t.mock.method(Date, 'now', () => now);
  t.mock.method(globalThis, 'fetch', async () => { calls++; return Response.json({ total: 20 }); });
  setQueryAccount('test-account-a');
  t.after(() => { setCsrfToken(''); clearQueryCache(); delete globalThis.window; });
  const url = '/api/bookings/overview?timeZone=Asia%2FKolkata';
  await apiFetch(url, { startupResponse: Promise.resolve(Response.json({ total: 10 })), decodeJson: true });
  assert.deepEqual(readCachedJson(url), { total: 10 });
  assert.deepEqual(await (await apiFetch(url)).json(), { total: 10 });
  assert.equal(calls, 0, 'Reuse the already authorized HTTP response');
  now += 15001;
  assert.equal(readCachedJson(url), undefined, 'Parsed startup data must obey the same TTL');
  await apiFetch(url, { decodeJson: true });
  assert.deepEqual(readCachedJson(url), { total: 20 });
  assert.equal(calls, 1);
  setQueryAccount('test-account-b');
  assert.equal(readCachedJson(url), undefined);
  await apiFetch(url, { decodeJson: true });
  setCsrfToken('');
  assert.equal(readCachedJson(url), undefined, 'Sign-out erases parsed financial data too');
});

test('JSON decoding begun before invalidation cannot refill the private cache', async () => {
  setQueryAccount('test-account');
  let finish;
  const response = new Response(new ReadableStream({ start(controller) {
    finish = () => { controller.enqueue(new TextEncoder().encode('{"total":123}')); controller.close(); };
  } }));
  const pending = cachedRequest('/overview', async () => response, { decodeJson: true });
  await Promise.resolve();
  clearQueryCache();
  finish();
  await assert.rejects(pending, { name: 'AbortError' });
  assert.equal(readCachedJson('/overview'), undefined);
  setQueryAccount(null);
});
