const { test } = require("node:test");
const assert = require("node:assert/strict");
const session = require("express-session");
const mongoose = require('mongoose');
process.env.NODE_ENV = "test";
// The exported default app must not connect to the developer's real MongoDB.
// Every test below supplies its own explicit configuration and isolated store.
process.env.MONGO_URI = "";
const { createApp } = require("../server");
const { loadAuthConfig } = require("../config/auth");
const { createGoogleProvider, associateIdentity } = require("../services/googleIdentity");
const { safeReturnTo } = require("../routes/auth");

const id = "000000000000000000000001";
const otherId = "000000000000000000000002";
const baseEnvironment = {
  NODE_ENV: "test", APP_ORIGIN: "http://localhost:5173", API_ORIGIN: "http://localhost:5173",
  ALLOWED_GOOGLE_EMAILS: "owner@gmail.com,staff@gmail.com,otherstaff@gmail.com", GOOGLE_CLIENT_ID: "fixture-client",
  GOOGLE_CLIENT_SECRET: "fixture-secret", SESSION_SECRET: "fixture-session-secret-at-least-32-characters", MONGO_URI: "mongodb://unused/test",
};
const jsonResponse = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });

async function fixture(changes = {}) {
  const jose = await import("jose");
  const oidc = await import("openid-client");
  const { privateKey, publicKey } = await jose.generateKeyPair("RS256");
  const jwk = { ...await jose.exportJWK(publicKey), kid: "fixture-key", use: "sig", alg: "RS256" };
  const codes = new Map();
  let tokenRequests = 0;
  const records = [{ _id: id, name: "Existing owner", email: "owner@gmail.com", role: "admin" }];
  let writes = 0;
  let identityReads = 0;
  const User = {
    find(query) {
      identityReads++;
      const rows = !query ? records : records.filter((user) => query.$or.some((condition) => condition.googleId ? user.googleId === condition.googleId : condition.email.test(user.email)));
      return { limit: async (count) => rows.slice(0, count), select: () => ({ sort: async () => rows.map(({ _id, name, email, role }) => ({ _id, name, email, role })) }) };
    },
    findById: async (value) => records.find((user) => String(user._id) === String(value)),
    exists: async () => { identityReads++; return records.find((user) => !user.googleId) || null; },
    create: async (value) => { writes++; const user = { _id: String(records.length + 1).padStart(24, "0"), ...value }; records.push(user); return user; },
    findOneAndUpdate: async (query, update) => {
      const user = records.find((value) => value._id === query._id && !value.googleId);
      if (!user) return null;
      writes++; Object.assign(user, update.$set); return user;
    },
    findByIdAndDelete: async (value) => { const index = records.findIndex((user) => user._id === value); if (index >= 0) records.splice(index, 1); },
  };
  const config = loadAuthConfig({ ...baseEnvironment, ...changes });
  const providerFetch = async (input, options) => {
    const url = new URL(typeof input === "string" ? input : input.url || input.href);
    if (url.pathname.includes(".well-known")) return jsonResponse({ issuer: "https://accounts.google.com", authorization_endpoint: "https://accounts.google.com/o/oauth2/v2/auth",
      token_endpoint: "https://oauth2.googleapis.com/token", jwks_uri: "https://www.googleapis.com/oauth2/v3/certs", response_types_supported: ["code"],
      subject_types_supported: ["public"], id_token_signing_alg_values_supported: ["RS256"], code_challenge_methods_supported: ["S256"], token_endpoint_auth_methods_supported: ["client_secret_post", "client_secret_basic"] });
    if (url.pathname.endsWith("/certs")) return jsonResponse({ keys: [jwk] });
    if (url.pathname === "/token") {
      tokenRequests++;
      const params = new URLSearchParams(options.body);
      const entry = codes.get(params.get("code")); codes.delete(params.get("code"));
      if (!entry || await oidc.calculatePKCECodeChallenge(params.get("code_verifier") || "missing") !== entry.challenge) return jsonResponse({ error: "invalid_grant" }, 400);
      const token = await new jose.SignJWT({ email: "owner@gmail.com", email_verified: true, name: "Google Owner", nonce: entry.nonce, ...entry.claims })
        .setProtectedHeader({ alg: "RS256", kid: "fixture-key" }).setSubject(entry.sub || "google-owner")
        .setIssuer(entry.issuer || "https://accounts.google.com").setAudience(entry.audience || config.clientId)
        .setIssuedAt().setExpirationTime(entry.expired ? "-1m" : "5m").sign(entry.key || privateKey);
      return jsonResponse({ access_token: "fixture-access-token", token_type: "Bearer", expires_in: 300, id_token: token });
    }
    throw new Error(`Unexpected provider URL ${url.origin}${url.pathname}`);
  };
  const store = new session.MemoryStore();
  const app = createApp({ config, store, provider: createGoogleProvider(config, providerFetch), userModel: User, databaseReady: () => true });
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const request = (path, { cookie, headers = {}, ...options } = {}) => fetch(`${origin}${path}`, { redirect: "manual", ...options, headers: { Origin: config.appOrigin || baseEnvironment.APP_ORIGIN, ...(config.production ? { "X-Forwarded-Proto": "https" } : {}), ...(cookie ? { Cookie: cookie } : {}), ...headers } });
  const cookieFrom = (response) => response.headers.getSetCookie().find((cookie) => cookie.startsWith(config.cookieName + "="))?.split(";")[0];
  const begin = async (returnTo = "/app") => {
    const response = await request(`/api/auth/google?returnTo=${encodeURIComponent(returnTo)}`);
    assert.equal(response.status, 303);
    const url = new URL(response.headers.get("location"));
    return { response, url, cookie: cookieFrom(response) };
  };
  const finish = async (flow, entry = {}, query = {}) => {
    const code = oidc.randomState();
    codes.set(code, { nonce: flow.url.searchParams.get("nonce"), challenge: flow.url.searchParams.get("code_challenge"), ...entry });
    const params = new URLSearchParams({ code, state: flow.url.searchParams.get("state"), ...query });
    return request(`/api/auth/google/callback?${params}`, { cookie: flow.cookie });
  };
  return { app, config, request, begin, finish, cookieFrom, store, records, User, get writes() { return writes; }, get identityReads() { return identityReads; }, get tokenRequests() { return tokenRequests; },
    close: () => new Promise((resolve) => server.close(resolve)) };
}

test("Google sessions and authorization (isolated provider and in-memory user/session fixtures; no real database)", async (t) => {
  const f = await fixture();
  t.after(f.close);
  await t.test("authorization request uses code flow, S256 PKCE, state, nonce and configured callback", async () => {
    const flow = await f.begin("/app/bookings?view=all");
    for (const [key, value] of Object.entries({ response_type: "code", code_challenge_method: "S256", scope: "openid email profile", redirect_uri: f.config.redirectUri, prompt: "select_account" })) assert.equal(flow.url.searchParams.get(key), value);
    for (const key of ["state", "nonce", "code_challenge"]) assert.ok(flow.url.searchParams.get(key).length >= 32);
    assert.match(flow.response.headers.get("set-cookie"), /HttpOnly/);
    assert.match(flow.response.headers.get("set-cookie"), /SameSite=Lax/);
  });
  let cookie, csrfToken;
  await t.test("authorized login reuses account ID, preserves role/email, rotates session and persists", async () => {
    const flow = await f.begin("/app/bookings"); const result = await f.finish(flow);
    assert.equal(result.headers.get("location"), "http://localhost:5173/app/bookings");
    cookie = f.cookieFrom(result); assert.notEqual(cookie, flow.cookie);
    assert.equal(f.records.length, 1); assert.equal(f.records[0]._id, id); assert.equal(f.records[0].role, "admin");
    assert.equal(f.records[0].email, "owner@gmail.com"); assert.equal(f.records[0].googleId, "google-owner");
    assert.equal((await f.request("/api/auth/session", { cookie: flow.cookie })).status, 401);
    for (let i = 0; i < 2; i++) {
      const response = await f.request("/api/auth/session", { cookie }); assert.equal(response.status, 200);
      const data = await response.json(); assert.equal(data.user.id, id); assert.equal(data.user.name, "Google Owner"); assert.equal(data.user.role, "admin");
      assert.ok(data.expiresAt > Date.now()); assert.ok(data.csrfToken); csrfToken = data.csrfToken;
      assert.equal(data.token, undefined); assert.equal(data.user.googleId, undefined);
    }
  });
  await t.test("CSRF and Origin protect mutations, including logout", async () => {
    for (const path of ["/api/bookings", "/api/expenses", "/api/vendors", "/api/cash", "/api/auth/logout", "/api/expenses/cleanup/ghosts", "/api/data-cleanup/backup", "/api/data-cleanup/execute", "/api/data-cleanup/recalculate"]) {
      const response = await f.request(path, { method: "POST", cookie }); assert.equal(response.status, 403, path);
      assert.equal((await response.json()).code, "CSRF_INVALID");
    }
    const crossOrigin = await f.request("/api/auth/logout", { method: "POST", cookie, headers: { Origin: "https://untrusted.example", "X-CSRF-Token": csrfToken } }); assert.equal(crossOrigin.status, 403);
    const noOrigin = await f.request("/api/auth/logout", { method: "POST", cookie, headers: { Origin: "" } }); assert.equal(noOrigin.status, 403);
  });
  await t.test("logout revokes persisted session; replay is rejected", async () => {
    assert.equal((await f.request("/api/auth/logout", { method: "POST", cookie, headers: { "X-CSRF-Token": csrfToken } })).status, 204);
    assert.equal((await f.request("/api/auth/session", { cookie })).status, 401);
  });
  await t.test("unauthorized and unverified accounts are rejected before any account write", async () => {
    const writes = f.writes;
    for (const [claims, code] of [[{ email: "outsider@gmail.com" }, "access_denied"], [{ email_verified: false }, "unverified_email"]]) {
      const result = await f.finish(await f.begin(), { claims }); assert.match(result.headers.get("location"), new RegExp(`error=${code}$`));
      assert.equal(f.writes, writes); assert.equal(f.records.length, 1);
    }
  });
  await t.test("state tampering, nonce, audience, issuer, expiry, PKCE and signature failures are rejected", async () => {
    const jose = await import("jose"); const wrongKey = (await jose.generateKeyPair("RS256")).privateKey;
    for (const entry of [{ nonce: "wrong-nonce" }, { audience: "wrong-client" }, { issuer: "https://wrong-issuer.example" }, { expired: true }, { challenge: "wrong-challenge" }, { key: wrongKey }]) {
      const result = await f.finish(await f.begin(), entry); assert.match(result.headers.get("location"), /error=sign_in_failed$/);
    }
    const before = f.tokenRequests;
    const result = await f.finish(await f.begin(), {}, { state: "tampered-state" });
    assert.match(result.headers.get("location"), /error=sign_in_failed$/); assert.equal(f.tokenRequests, before);
  });
  await t.test("callback without transaction and callback replay fail", async () => {
    const result = await f.request("/api/auth/google/callback?code=unsolicited&state=unsolicited"); assert.match(result.headers.get("location"), /error=session_expired$/);
    const flow = await f.begin(); const success = await f.finish(flow); assert.equal(success.status, 303);
    const replay = await f.finish(flow); assert.match(replay.headers.get("location"), /error=session_expired$/);
  });
  await t.test("absolute session expiration is enforced even before Mongo TTL cleanup", async () => {
    const result = await f.finish(await f.begin()); const expiredCookie = f.cookieFrom(result);
    const key = decodeURIComponent(expiredCookie.slice(expiredCookie.indexOf("=") + 1)).slice(2).split(".")[0];
    const value = JSON.parse(f.store.sessions[key]); value.identity.expiresAt = Date.now() - 1000; f.store.sessions[key] = JSON.stringify(value);
    const response = await f.request("/api/auth/session", { cookie: expiredCookie });
    assert.equal(response.status, 401); assert.equal((await response.json()).code, "SESSION_EXPIRED");
  });
  await t.test("allowlist removal and deleted/changed identities revoke access on the next request", async () => {
    let result = await f.finish(await f.begin()); let authCookie = f.cookieFrom(result);
    f.config.allowedEmails.delete("owner@gmail.com"); assert.equal((await f.request("/api/auth/session", { cookie: authCookie })).status, 403);
    f.config.allowedEmails.add("owner@gmail.com");
    result = await f.finish(await f.begin()); authCookie = f.cookieFrom(result); f.records[0].googleId = "changed-identity";
    assert.equal((await f.request("/api/auth/session", { cookie: authCookie })).status, 401); f.records[0].googleId = "google-owner";
  });
  await t.test("all business routes reject missing cookies and obsolete bearer/dev credentials", async () => {
    for (const path of ["bookings", "expenses", "vendors", "vendors?directory=1", "customers", "cash", "cash/summary", "gst/filings", "auth/users", "auth/session", "data-cleanup/scan"]) {
      const response = await f.request(`/api/${path}`, { headers: { Authorization: "Bearer obsolete", "X-Velocity-Dev-Access": "1" } }); assert.equal(response.status, 401, path); assert.equal(response.headers.get("cache-control"), "no-store");
    }
  });
  await t.test("persistent sessions survive app instances; current roles and database availability are enforced", async () => {
    const result = await f.finish(await f.begin()); const authCookie = f.cookieFrom(result);
    const restarted = createApp({ config: f.config, store: f.store, userModel: f.User, databaseReady: () => true });
    const server = restarted.listen(0, "127.0.0.1"); await new Promise((resolve) => server.once("listening", resolve));
    try {
      const response = await fetch(`http://127.0.0.1:${server.address().port}/api/auth/session`, { headers: { Cookie: authCookie } }); assert.equal(response.status, 200);
    } finally { await new Promise((resolve) => server.close(resolve)); }
    f.records[0].role = "staff"; assert.equal((await f.request("/api/auth/users", { cookie: authCookie })).status, 403); f.records[0].role = "admin";
    f.app.locals.databaseReady = () => false;
    const unavailable = await f.request("/api/auth/session", { cookie: authCookie }); assert.equal(unavailable.status, 503); assert.equal((await unavailable.json()).code, "DATABASE_UNAVAILABLE");
    f.app.locals.databaseReady = () => true;
    const allowed = await f.request("/api/auth/session", { cookie: authCookie }); assert.equal(allowed.headers.get("access-control-allow-origin"), f.config.appOrigin); assert.equal(allowed.headers.get("access-control-allow-credentials"), "true");
  });
  await t.test("removed auth and assistant endpoints stay unavailable", async () => {
    for (const path of ["auth/login", "auth/register", "auth/reset-password", "auth/refresh", "ai/status", "ai/chat", "ai/conversations"]) {
      assert.equal((await f.request(`/api/${path}`, { method: "POST" })).status, 404);
    }
  });
});

test("safe account association rejects ambiguity; explicit mapping preserves old account", async (t) => {
  const f = await fixture(); t.after(f.close);
  const claims = { sub: "google-owner", email: "owner@gmail.com", email_verified: true };
  f.records.push({ _id: otherId, email: "OWNER@gmail.com", name: "Duplicate", role: "staff" });
  await assert.rejects(associateIdentity(claims, f.config, f.User), { code: "account_conflict" }); assert.equal(f.writes, 0);
  f.records.pop(); f.records[0].email = "legacy@example.com";
  await assert.rejects(associateIdentity(claims, f.config, f.User), { code: "account_not_linked" });
  f.config.userMap[claims.email] = id;
  const linked = await associateIdentity(claims, f.config, f.User);
  assert.equal(linked.user._id, id); assert.equal(linked.user.email, "legacy@example.com"); assert.equal(linked.user.role, "admin"); assert.equal(f.records.length, 1);
  await assert.rejects(associateIdentity({ ...claims, sub: "different-identity" }, f.config, f.User), { code: "account_conflict" });
});

test("three normalized authorized identities share business records and retain admin/staff restrictions", async (t) => {
  const f = await fixture(); t.after(f.close);
  f.records[0].googleId = "google-owner";
  // Match production's already-linked admin: Google email differs from legacy
  // email, but the existing subject must still preserve the same account/role.
  f.records[0].email = "legacy@example.test";
  const Booking = require("../models/Booking");
  const Expense = require("../models/Expense");
  const Vendor = require("../models/Vendor");
  const CashEntry = require("../models/CashEntry");
  const sharedRecords = [{ _id: "000000000000000000000099", name: "Existing shared trip", totalClientPayment: 25000, clientPaidAmount: 5000 }];
  const sharedExpenses = [{ _id: "000000000000000000000098", bookingId: sharedRecords[0]._id, amount: 1000, paidAmount: 100 }];
  const sharedVendors = [{ _id: "000000000000000000000097", name: "Existing shared vendor" }];
  t.mock.method(Booking, "find", (query) => { assert.equal(query, undefined, "booking reads must not add ownership filters"); return { sort: () => ({ lean: async () => sharedRecords }) }; });
  t.mock.method(Booking, "aggregate", async () => [{ _id: "Existing shared customer", bookingCount: 1, totalBilled: 25000, totalPaid: 5000 }]);
  t.mock.method(Expense, "find", (query) => { assert.equal(query, undefined, "expense reads must not add ownership filters"); return { lean: async () => sharedExpenses }; });
  t.mock.method(Expense, "aggregate", async () => []);
  t.mock.method(Vendor, "find", (query) => { assert.equal(query, undefined, "vendor reads must not add ownership filters"); return { sort: () => ({ lean: async () => sharedVendors }) }; });
  t.mock.method(CashEntry, "find", (query) => { assert.deepEqual(query, {}); return { sort: () => ({ lean: async () => [] }) }; });
  const cookies = [];
  for (const [email, sub, role] of [[" OWNER@GMAIL.COM ", "google-owner", "admin"], [" STAFF@GMAIL.COM ", "google-staff", "staff"], ["otherstaff@gmail.com", "google-other-staff", "staff"]]) {
    const result = await f.finish(await f.begin(), { claims: { email, name: `Fixture ${role}` }, sub });
    assert.equal(result.headers.get("location"), "http://localhost:5173/app");
    const cookie = f.cookieFrom(result); cookies.push(cookie);
    const response = await f.request("/api/auth/session", { cookie }); assert.equal(response.status, 200);
    const identity = await response.json(); assert.equal(identity.user.email, email.trim().toLowerCase()); assert.equal(identity.user.role, role);
    assert.deepEqual(await (await f.request("/api/bookings", { cookie })).json(), sharedRecords);
    assert.deepEqual(await (await f.request("/api/expenses", { cookie })).json(), sharedExpenses);
    const vendors = await (await f.request("/api/vendors", { cookie })).json();
    assert.equal(vendors[0]._id, sharedVendors[0]._id);
    const customers = await (await f.request("/api/customers", { cookie })).json();
    assert.equal(customers[0].name, "Existing shared customer");
    assert.equal(customers[0].totalPending, 20000);
    assert.deepEqual(await (await f.request("/api/cash", { cookie })).json(), []);
    assert.equal((await f.request("/api/auth/users", { cookie })).status, role === "admin" ? 200 : 403);
  }
  assert.equal(f.records.length, 3); assert.equal(f.records[0]._id, id); assert.equal(f.records[0].role, "admin");
  assert.equal(f.records[0].email, "legacy@example.test");
  assert.equal(f.records.filter((user) => user.role === "admin").length, 1);
  const writes = f.writes;
  await f.finish(await f.begin(), { claims: { email: "staff@gmail.com" }, sub: "google-staff" });
  assert.equal(f.records.length, 3); assert.equal(f.writes, writes, "repeat login must not duplicate identities");
  const beforeReads = f.identityReads;
  for (const email of ["owner@gmail.com.attacker.example", "evilowner@gmail.com", "owner+alias@gmail.com", "outsider@gmail.com"]) {
    const result = await f.finish(await f.begin(), { claims: { email }, sub: `outsider-${email}` });
    assert.match(result.headers.get("location"), /error=access_denied$/);
    assert.equal(f.cookieFrom(result)?.startsWith(f.config.cookieName + "=;"), false);
  }
  assert.equal(f.identityReads, beforeReads, "unauthorized emails must be rejected before user queries");
  assert.equal(f.writes, writes); assert.equal(f.records.length, 3);
  for (const serialized of Object.values(f.store.sessions)) {
    const identity = JSON.parse(serialized).identity;
    if (identity) assert.ok(f.config.allowedEmails.has(identity.email));
  }
  f.config.allowedEmails.delete("staff@gmail.com");
  assert.equal((await f.request("/api/bookings", { cookie: cookies[1] })).status, 403);
});

test("new authorized identities never take over unlinked legacy users or an explicit invalid mapping", async (t) => {
  const f = await fixture(); t.after(f.close);
  const claims = { sub: "google-staff", email: "staff@gmail.com", email_verified: true };
  await assert.rejects(associateIdentity(claims, f.config, f.User), { code: "account_not_linked" });
  assert.equal(f.writes, 0); assert.equal(f.records.length, 1);
  f.records[0].googleId = "google-owner";
  f.config.userMap[claims.email] = otherId;
  await assert.rejects(associateIdentity(claims, f.config, f.User), { code: "account_not_linked" });
  assert.equal(f.writes, 0); assert.equal(f.records[0].role, "admin");
});

test("booking/payment, expense GST and ledger workflows work through cookie + CSRF auth without a database", async (t) => {
  const f = await fixture(); t.after(f.close);
  const Booking = require("../models/Booking");
  const Expense = require("../models/Expense");
  const Vendor = require("../models/Vendor");
  const CashEntry = require("../models/CashEntry");
  const bookings = [], expenses = [];
  const vendorId = "000000000000000000000003";
  // Adapt the isolated database fixture to the transactional finance service.
  // Real rollback/concurrency are verified separately against a disposable replica set.
  t.mock.method(mongoose, 'startSession', async () => ({ withTransaction: async (work) => work(), endSession: async () => {} }));
  t.mock.method(Booking.prototype, "save", async function () {
    const value = this.toObject();
    const index = bookings.findIndex((item) => String(item._id) === String(value._id));
    if (index < 0) bookings.push(value); else bookings[index] = value;
    return this;
  });
  t.mock.method(Booking, 'findById', (value) => ({ session: async () => {
    const row = bookings.find((item) => String(item._id) === String(value));
    return row ? Booking.hydrate(row) : null;
  } }));
  t.mock.method(Booking, 'findOneAndUpdate', async ({ _id }, update) => {
    const row = bookings.find((item) => String(item._id) === String(_id));
    if (!row) return null;
    const before = Booking.hydrate(row);
    row.financeRevision = (row.financeRevision || 0) + update.$inc.financeRevision;
    return before;
  });
  t.mock.method(Booking, "find", () => ({ sort: () => ({ lean: async () => bookings }) }));
  t.mock.method(Booking, "aggregate", async () => [{ _id: "Fixture customer", bookingCount: bookings.length, totalBilled: bookings.reduce((sum, item) => sum + item.totalClientPayment, 0), totalPaid: bookings.reduce((sum, item) => sum + item.clientPaidAmount, 0) }]);
  t.mock.method(Vendor, "findOne", () => ({ session: async () => ({ _id: vendorId, name: "Fixture vendor" }) }));
  t.mock.method(Vendor, "find", () => ({ sort: () => ({ lean: async () => [{ _id: vendorId, name: "Fixture vendor" }] }) }));
  t.mock.method(Expense.prototype, "save", async function () { const value = this.toObject(); expenses.push(value); return value; });
  t.mock.method(Expense, "find", () => ({ lean: async () => expenses }));
  t.mock.method(Expense, "aggregate", async () => [{ _id: vendorId, totalBilled: 1180, totalPaid: 500, billCount: 1 }]);
  t.mock.method(CashEntry, "aggregate", async () => [{ _id: { type: "received", bank: "Fixture bank" }, amount: 7500 }, { _id: { type: "deposited", bank: "Fixture bank" }, amount: 3000 }, { _id: { type: "withdrawn", bank: "Fixture bank" }, amount: 500 }]);
  const login = await f.finish(await f.begin()); const cookie = f.cookieFrom(login);
  const identity = await (await f.request("/api/auth/session", { cookie })).json();
  const headers = { "X-CSRF-Token": identity.csrfToken, "Content-Type": "application/json" };
  const created = await f.request("/api/bookings", { method: "POST", cookie, headers, body: JSON.stringify({ name: "Fixture tour", clientName: "Fixture customer", totalClientPayment: 25000, clientPaidAmount: 5000 }) });
  assert.equal(created.status, 201); const booking = await created.json(); assert.equal(booking.totalClientPayment, 25000); assert.equal(booking.clientPaidAmount, 5000);
  const paid = await f.request(`/api/bookings/${booking._id}`, { method: "PUT", cookie, headers, body: JSON.stringify({ clientPaidAmount: 7500, paymentStatus: "partial", paymentReference: "FIXTURE-ONLY" }) });
  assert.equal(paid.status, 200); assert.equal((await paid.json()).clientPaidAmount, 7500);
  const billed = await f.request("/api/expenses", { method: "POST", cookie, headers, body: JSON.stringify({ bookingId: booking._id, vendorName: "Fixture vendor", baseAmount: 1000, inputCgst: 90, inputSgst: 90, paidAmount: 500 }) });
  assert.equal(billed.status, 201); const bill = await billed.json(); assert.equal(bill.amount, 1180); assert.equal(bill.inputGst, 180); assert.equal(bill.paidAmount, 500); assert.equal(bill.bookingId, booking._id);
  const customers = await (await f.request("/api/customers", { cookie })).json(); assert.equal(customers[0].totalBilled, 25000); assert.equal(customers[0].totalPaid, 7500); assert.equal(customers[0].totalPending, 17500);
  const vendors = await (await f.request("/api/vendors", { cookie })).json(); assert.equal(vendors[0].totalPending, 680);
  const cash = await (await f.request("/api/cash/summary", { cookie })).json(); assert.equal(cash.netCashInHand, 4000);
  assert.equal((await (await f.request("/api/bookings", { cookie })).json()).length, 1);
  assert.equal((await (await f.request("/api/expenses", { cookie })).json()).length, 1);
});

test("configuration fails closed and production cookies require secure canonical origins", async (t) => {
  for (const key of ["APP_ORIGIN", "API_ORIGIN", "ALLOWED_GOOGLE_EMAILS", "GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "SESSION_SECRET", "MONGO_URI"]) assert.equal(loadAuthConfig({ ...baseEnvironment, [key]: "" }).ready, false, key);
  for (const value of ["", "  ", ", ,", "@gmail.com", "*.example.com"]) assert.equal(loadAuthConfig({ ...baseEnvironment, ALLOWED_GOOGLE_EMAILS: value }).ready, false);
  assert.equal(loadAuthConfig({ ...baseEnvironment, ALLOWED_GOOGLE_EMAILS: undefined, AUTH_ALLOWED_EMAILS: "owner@gmail.com" }).ready, false, "obsolete configuration cannot grant access");
  const normalized = loadAuthConfig({ ...baseEnvironment, ALLOWED_GOOGLE_EMAILS: " OWNER@GMAIL.COM, Staff@gmail.com,owner@gmail.com " });
  assert.deepEqual([...normalized.allowedEmails], ["owner@gmail.com", "staff@gmail.com"]);
  assert.equal(loadAuthConfig({ ...baseEnvironment, NODE_ENV: "production" }).ready, false);
  assert.equal(loadAuthConfig({ ...baseEnvironment, APP_ORIGIN: "https://example.com/path" }).ready, false);
  assert.equal(loadAuthConfig({ ...baseEnvironment, AUTH_GOOGLE_USER_MAP: '{"owner@gmail.com":"guess"}' }).ready, false);
  const secure = loadAuthConfig({ ...baseEnvironment, NODE_ENV: "production", APP_ORIGIN: "https://velocitytours.vercel.app", API_ORIGIN: "https://velocitytours.vercel.app" });
  assert.equal(secure.ready, true); assert.equal(secure.cookie.secure, true); assert.equal(secure.cookie.httpOnly, true); assert.equal(secure.cookie.sameSite, "lax"); assert.equal(secure.cookieName, "__Host-velocity.sid");
  const f = await fixture({ GOOGLE_CLIENT_SECRET: "" }); t.after(f.close);
  assert.equal((await f.request("/api/bookings")).status, 503);
  assert.equal((await f.request("/api/auth/session")).status, 503);
  assert.equal((await f.request("/api/auth/google")).status, 503);
  for (const value of ["https://attacker.example", "//attacker.example", "/application", "/app\\evil", "/app\nLocation: evil"]) assert.equal(safeReturnTo(value), "/app");
  assert.equal(safeReturnTo("/app/bookings?view=all"), "/app/bookings?view=all");
});

test("production proxy preserves the canonical callback, HTTPS session cookie and CORS", async (t) => {
  const previousVercel = process.env.VERCEL;
  process.env.VERCEL = "1";
  t.after(() => { if (previousVercel === undefined) delete process.env.VERCEL; else process.env.VERCEL = previousVercel; });
  const origin = "https://velocitytours.vercel.app";
  const f = await fixture({ NODE_ENV: "production", APP_ORIGIN: origin, API_ORIGIN: origin });
  t.after(f.close);
  const anonymous = await f.request("/api/auth/session");
  assert.equal(anonymous.status, 401);
  assert.equal((await anonymous.json()).code, "AUTH_REQUIRED");
  assert.equal(anonymous.headers.get("cache-control"), "no-store");
  const health = await f.request("/api/health");
  assert.equal(health.status, 200);
  const flow = await f.begin();
  assert.equal(flow.url.searchParams.get("redirect_uri"), `${origin}/api/auth/google/callback`);
  assert.ok(flow.cookie?.startsWith("__Host-velocity.sid="));
  const setCookie = flow.response.headers.get("set-cookie");
  for (const attribute of ["Secure", "HttpOnly", "Path=/", "SameSite=Lax"]) assert.ok(setCookie.includes(attribute));
  assert.doesNotMatch(setCookie, /Domain=/i);
  const login = await f.finish(flow);
  assert.equal(login.status, 303);
  assert.equal(login.headers.get("location"), `${origin}/app`);
  const cookie = f.cookieFrom(login);
  assert.ok(cookie);
  const authenticated = await f.request("/api/auth/session", { cookie });
  assert.equal(authenticated.status, 200);
  assert.equal(authenticated.headers.get("access-control-allow-origin"), origin);
  assert.equal(authenticated.headers.get("access-control-allow-credentials"), "true");
  const identity = await authenticated.json();
  assert.equal(identity.user.id, id);
  assert.equal(identity.user.role, "admin");
  const blocked = await f.request("/api/auth/session", { cookie, headers: { Origin: "https://untrusted.example" } });
  assert.equal(blocked.status, 403);
  const callback = await f.request("/api/auth/google/callback");
  assert.equal(callback.status, 303);
  assert.equal(callback.headers.get("location"), `${origin}/login?error=session_expired`);
  const source = await f.request("/server.js");
  assert.equal(source.status, 404);
  assert.match(source.headers.get("content-type"), /application\/json/);
  const logout = await f.request("/api/auth/logout", { method: "POST", cookie, headers: { "X-CSRF-Token": identity.csrfToken } });
  assert.equal(logout.status, 204);
  assert.equal((await f.request("/api/auth/session", { cookie })).status, 401);
});
