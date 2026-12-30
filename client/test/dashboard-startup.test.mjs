import { test } from 'node:test';
import assert from 'node:assert/strict';
import { apiFetch, setCsrfToken, setQueryAccount, clearQueryCache } from '../src/lib/api.js';
import { cachedRequest, readCachedJson } from '../src/lib/queryCache.js';
import { overviewUrl, prepareDashboardStartup } from '../src/lib/dashboardData.js';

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

test('startup prepares only a fresh server-verified account and never waits to mount a slow read', async (t) => {
  globalThis.window = new EventTarget();
  setCsrfToken('');
  t.after(() => { setCsrfToken(''); delete globalThis.window; });
  let finish;
  const response = new Response(new ReadableStream({ start(controller) {
    finish = () => { controller.enqueue(new TextEncoder().encode('{"customers":{"total":123}}')); controller.close(); };
  } }));
  const data = { user: { id: 'startup-account' }, csrfToken: 'test-only', expiresAt: Date.now() + 10000 };
  const startup = { startedAt: Date.now(), session: Promise.resolve({ response: Response.json(data), data }),
    requests: new Map([[overviewUrl(), Promise.resolve(response)], ['/api/cash/summary', Promise.resolve(Response.json({}))], ['/api/gst/filings', Promise.resolve(Response.json({}))]]) };
  assert.equal(prepareDashboardStartup(startup), undefined, 'Mounting is never held behind preparation');
  assert.equal(startup.ready, undefined);
  finish();
  await startup.preparing;
  assert.equal(startup.ready.user.id, 'startup-account');
  assert.equal(readCachedJson(overviewUrl()).customers.total, 123);
});

test('expired, anonymous and revoked startup sessions cannot seed an authenticated first frame', async (t) => {
  globalThis.window = new EventTarget();
  t.after(() => { setCsrfToken(''); delete globalThis.window; });
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async () => { calls++; return Response.json({ code: 'SESSION_EXPIRED' }, { status: 401 }); });
  const expired = { startedAt: Date.now() - 15001 };
  prepareDashboardStartup(expired);
  assert.equal(expired.preparing, undefined);
  const anonymous = { startedAt: Date.now(), session: Promise.resolve({ response: new Response(null, { status: 401 }), data: {} }) };
  prepareDashboardStartup(anonymous); await anonymous.preparing;
  assert.equal(anonymous.ready, undefined);
  assert.equal(calls, 0, 'Rejected sessions never start financial reads');
  const revoked = { startedAt: Date.now(), session: Promise.resolve({ response: Response.json({}), data: { user: { id: 'revoked-account' }, csrfToken: 'test-only' } }) };
  prepareDashboardStartup(revoked); await revoked.preparing;
  assert.equal(revoked.ready, undefined);
  assert.equal(readCachedJson(overviewUrl()), undefined);
});
