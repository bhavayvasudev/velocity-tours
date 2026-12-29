const { test } = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const { spawnSync } = require("node:child_process");
const { MongoStore } = require("connect-mongo");
const { createDatabase } = require("../services/database");
const { createSessionInitializer } = require("../services/sessionStore");
const { summarizeDatabaseError, summarizeConnectionOptions } = require("../services/databaseDiagnostics");
process.env.NODE_ENV = "test";
process.env.MONGO_URI = "";
const { createApp } = require("../server");
const { loadAuthConfig } = require("../config/auth");

const logger = { log() {}, error() {} };
const config = loadAuthConfig({
  NODE_ENV: "test", APP_ORIGIN: "http://localhost:5173", API_ORIGIN: "http://localhost:5173",
  ALLOWED_GOOGLE_EMAILS: "owner@gmail.com", GOOGLE_CLIENT_ID: "fixture-client", GOOGLE_CLIENT_SECRET: "fixture-secret",
  SESSION_SECRET: "fixture-session-secret-at-least-32-characters", MONGO_URI: "mongodb://unused/test",
});
function fakeDriver(connect) {
  const connection = Object.assign(new EventEmitter(), { readyState: 0, getClient: () => client });
  const client = { options: { serverSelectionTimeoutMS: 30000, connectTimeoutMS: 30000, socketTimeoutMS: 0, tls: true } };
  let calls = 0;
  const driver = { connection, connect: async (uri, options) => {
    calls++;
    assert.equal(options.serverSelectionTimeoutMS, 30000);
    assert.equal(options.connectTimeoutMS, 30000);
    assert.equal(options.autoIndex, false);
    await connect?.(calls);
    connection.readyState = 1;
  } };
  return { driver, client, get calls() { return calls; } };
}
async function serve(t, app) {
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  return (path, options) => fetch(`http://127.0.0.1:${server.address().port}${path}`, options);
}

test("concurrent cold requests share one connection; warm requests reuse the pool; disconnects reconnect", async () => {
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const fixture = fakeDriver(() => gate);
  const database = createDatabase({ driver: fixture.driver, uri: () => "fixture", logger });
  const first = database.connect();
  const second = database.connect();
  assert.equal(first, second);
  await Promise.resolve();
  assert.equal(fixture.calls, 1);
  release();
  assert.equal(await first, fixture.client);
  assert.equal(await database.connect(), fixture.client);
  assert.equal(fixture.calls, 1);
  fixture.driver.connection.readyState = 0;
  await database.connect();
  assert.equal(fixture.calls, 2);
});

test("failed connection is caught by all waiters and a subsequent request retries", async () => {
  const fixture = fakeDriver((calls) => { if (calls === 1) throw Object.assign(new Error("private"), { name: "MongooseServerSelectionError" }); });
  const logs = [];
  const database = createDatabase({ driver: fixture.driver, uri: () => "fixture", logger: { ...logger, error: (...args) => logs.push(args) } });
  const results = await Promise.allSettled([database.connect(), database.connect()]);
  assert.deepEqual(results.map((result) => result.status), ["rejected", "rejected"]);
  assert.equal(fixture.calls, 1);
  await database.connect();
  assert.equal(fixture.calls, 2);
  const diagnostic = JSON.parse(logs[0][1]);
  assert.equal(diagnostic.attempt, 1);
  assert.ok(diagnostic.elapsedMs >= 0);
  assert.equal(diagnostic.options.socketTimeoutMS, 0);
  assert.equal(JSON.stringify(logs).includes("private"), false);
  assert.doesNotThrow(() => fixture.driver.connection.emit("error", new Error("private")));
});

test("synchronous connection failures do not poison the cached attempt", async () => {
  const fixture = fakeDriver();
  const original = fixture.driver.connect;
  fixture.driver.connect = () => { throw new Error("fixture"); };
  const database = createDatabase({ driver: fixture.driver, logger });
  await assert.rejects(database.connect());
  fixture.driver.connect = original;
  await database.connect();
  assert.equal(database.ready(), true);
});

test("session initialization awaits TTL index creation, retries failures and shares/reuses the store", async () => {
  let indexes = 0;
  let stores = 0;
  let client = { db: () => ({ collection: () => ({ createIndex: async () => {
    indexes++;
    if (indexes === 1) throw Object.assign(new Error("private"), { code: 13 });
  } }) }) };
  const initialize = createSessionInitializer({ config, database: { connect: async () => client }, logger,
    createStore: (options) => { stores++; return MongoStore.create(options); } });
  const first = initialize();
  assert.equal(first, initialize());
  await assert.rejects(first, { code: 13 });
  const store = await initialize();
  assert.equal(await initialize(), store);
  assert.equal(stores, 2);
  assert.equal(indexes, 2);
  client = { ...client };
  assert.notEqual(await initialize(), store);
  assert.equal(stores, 3);
});

test("session initialization retries a synchronous database failure", async () => {
  let calls = 0;
  const store = Object.assign(new EventEmitter(), { collectionP: Promise.resolve({}) });
  const initialize = createSessionInitializer({ config, logger, createStore: () => store,
    database: { connect: () => { if (++calls === 1) throw new Error("fixture"); return {}; } } });
  await assert.rejects(initialize());
  assert.equal(await initialize(), store);
});

test("database failures produce controlled API/health 503 responses, then recover without an auth bypass", async (t) => {
  let available = false;
  // Real lazy connect-mongo initialization with a fake client; no real database.
  const client = { db: () => ({ collection: () => ({ createIndex: async () => {} }) }) };
  const db = { ready: () => available, connect: async () => {
    if (!available) throw Object.assign(new Error("private"), { name: "MongooseServerSelectionError" });
    return client;
  } };
  const app = createApp({ config, database: db, logger });
  const request = await serve(t, app);
  const health = await request("/api/health");
  assert.equal(health.status, 503);
  assert.deepEqual(await health.json(), { status: "degraded", database: "unavailable", authentication: "configured" });
  for (const path of ["/api/auth/session", "/api/auth/google", "/api/bookings"]) {
    const response = await request(path);
    assert.equal(response.status, 503);
    assert.equal((await response.json()).code, "DATABASE_UNAVAILABLE");
    assert.equal(response.headers.get("set-cookie"), null);
  }
  available = true;
  assert.equal((await request("/api/health")).status, 200);
  // Real connect-mongo gets no session ID, so these requests do no collection reads.
  assert.equal((await request("/api/auth/session")).status, 401);
  assert.equal((await request("/api/bookings")).status, 401);
  const deniedOrigin = await request("/api/auth/session", { headers: { Origin: "https://untrusted.invalid" } });
  assert.equal(deniedOrigin.status, 403);
});

test("TTL initialization failure yields 503 and the next request can recover", async (t) => {
  let attempts = 0;
  const client = { db: () => ({ collection: () => ({ createIndex: async () => {
    if (++attempts === 1) throw Object.assign(new Error("private"), { code: 13 });
  } }) }) };
  const request = await serve(t, createApp({ config, logger, database: { connect: async () => client, ready: () => true } }));
  assert.equal((await request("/api/auth/session")).status, 503);
  assert.equal((await request("/api/auth/session")).status, 401);
  assert.equal(attempts, 2);
});

test("sanitized topology diagnostics distinguish nested DNS, TLS, auth, network and timeout errors", () => {
  const privateValue = "mongodb+srv://private-user:private-password@private-host/private-db";
  const servers = new Map([
    [privateValue, { address: privateValue, type: "Unknown", error: Object.assign(new Error(privateValue), { name: "MongoNetworkError", cause: Object.assign(new Error(privateValue), { code: "ERR_TLS_CERT_ALTNAME_INVALID" }) }) }],
    ["dns", { type: "Unknown", error: Object.assign(new Error(privateValue), { code: "ENOTFOUND", syscall: "querySrv" }) }],
    ["auth", { type: "Unknown", error: Object.assign(new Error(privateValue), { name: "MongoServerError", code: 18 }) }],
  ]);
  const error = Object.assign(new Error(privateValue), { name: "MongooseServerSelectionError", reason: { type: "ReplicaSetNoPrimary", servers } });
  error.cause = error; // Cycles cannot break the logger.
  const summary = summarizeDatabaseError(error);
  for (const category of ["tls", "dns", "authentication", "network", "timeout"]) assert.ok(summary.categories.includes(category), category);
  assert.equal(summary.error.topology.serverCount, 3);
  assert.equal(summary.error.topology.servers[0].error.cause.code, "ERR_TLS_CERT_ALTNAME_INVALID");
  assert.equal(JSON.stringify(summary).includes("private"), false);
  const hostile = { name: privateValue, code: privateValue, syscall: privateValue, message: privateValue, stack: privateValue };
  assert.equal(JSON.stringify(summarizeDatabaseError(hostile)).includes("private"), false);
  assert.deepEqual(summarizeConnectionOptions({ socketTimeoutMS: 5, tls: true, credentials: privateValue, hosts: [privateValue] }), { socketTimeoutMS: 5, tls: true });
});

test("failed real connect-mongo initialization is handled under strict unhandled-rejection mode", () => {
  const source = `
    const {createSessionInitializer}=require('./services/sessionStore');
    const logger={error(){}};
    let calls=0;
    const client={db:()=>({collection:()=>({createIndex:async()=>{if(++calls===1)throw new Error('fixture');}})})};
    const initialize=createSessionInitializer({config:{sessionMaxAge:3600000},database:{connect:async()=>client},logger});
    (async()=>{try{await initialize();}catch{} await initialize(); console.log('recovered');})().catch(()=>{process.exitCode=1;});
  `;
  const result = spawnSync(process.execPath, ["--unhandled-rejections=strict", "-e", source], { cwd: require("node:path").join(__dirname, ".."), encoding: "utf8", timeout: 10000 });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /recovered/);
});

test("importing the serverless entry point never starts a connection", () => {
  const source = `
    process.env.NODE_ENV='test'; process.env.MONGO_URI='mongodb://unused/test';
    const mongoose=require('mongoose'); mongoose.connect=()=>{throw new Error('unexpected import connection');};
    const app=require('./server'); if(typeof app!=='function')process.exitCode=1;
  `;
  const result = spawnSync(process.execPath, ["--unhandled-rejections=strict", "-e", source], { cwd: require("node:path").join(__dirname, ".."), encoding: "utf8", timeout: 10000 });
  assert.equal(result.status, 0, result.stderr);
});

test("real driver connection failures return 503 and retry without terminating a strict-mode function", () => {
  const source = `
    process.env.NODE_ENV='test'; process.env.MONGO_URI='';
    const assert=require('node:assert/strict');
    const net=require('node:net');
    const mongoose=new (require('mongoose').Mongoose)();
    const {createDatabase}=require('./services/database');
    const {createApp}=require('./server');
    const config=${JSON.stringify(config, (key, value) => value instanceof Set ? [...value] : value)};
    config.allowedEmails=new Set(config.allowedEmails);
    const logger={error(){},log(){}};
    (async()=>{
      const reservation=net.createServer();
      await new Promise(resolve=>reservation.listen(0,'127.0.0.1',resolve));
      const port=reservation.address().port;
      await new Promise(resolve=>reservation.close(resolve));
      const connect=mongoose.connect.bind(mongoose);let attempts=0;
      // Isolated closed-loopback fixture only: keep outage tests fast.
      mongoose.connect=(uri,options)=>{attempts++;return connect(uri,{...options,serverSelectionTimeoutMS:50,connectTimeoutMS:50});};
      const database=createDatabase({driver:mongoose,uri:()=> 'mongodb://127.0.0.1:'+port+'/fixture',logger});
      const server=createApp({config,database,logger}).listen(0,'127.0.0.1');
      await new Promise(resolve=>server.once('listening',resolve));
      try{
        for(const path of ['/api/health','/api/auth/session','/api/health']){
          const response=await fetch('http://127.0.0.1:'+server.address().port+path);
          assert.equal(response.status,503);await response.json();
        }
        assert.equal(attempts,3);
        console.log('real driver outage handled; subsequent requests retried');
      }finally{
        await new Promise(resolve=>server.close(resolve));await mongoose.disconnect();
      }
    })().catch(()=>{process.exitCode=1;});
  `;
  const result = spawnSync(process.execPath, ["--unhandled-rejections=strict", "-e", source], { cwd: require("node:path").join(__dirname, ".."), encoding: "utf8", timeout: 10000 });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /real driver outage handled/);
});
