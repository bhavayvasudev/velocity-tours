// Read-only configured database probe. No documents, indexes or settings change.
const path = require('node:path');
const fs = require('node:fs');
const { createRequire } = require('node:module');
const root = path.resolve(__dirname, '../..');
const serverRequire = createRequire(path.join(root, 'server/package.json'));
serverRequire('dotenv').config({ path: path.join(root, 'server/.env'), quiet: true });
const { MongoClient, ObjectId } = serverRequire('mongodb');
const { summarizeDatabaseError } = serverRequire('./services/databaseDiagnostics');
const round = (n) => Math.round(n * 10) / 10;
const result = { measuredAt: new Date().toISOString(), scope: 'Read-only primary ping from the local workstation; excludes browser/API hosting and session lookups', warmPingMs: [] };
let client;
(async () => {
  if (!process.env.MONGO_URI) { result.status = 'not-configured'; return; }
  client = new MongoClient(process.env.MONGO_URI, { serverSelectionTimeoutMS: 10000, connectTimeoutMS: 10000, socketTimeoutMS: 10000, readPreference: 'primary' });
  const started = performance.now();
  await client.connect();
  await client.db().command({ ping: 1 });
  result.connectAndFirstPingMs = round(performance.now() - started);
  for (let index = 0; index < 8; index++) {
    const start = performance.now();
    await client.db().command({ ping: 1 });
    result.warmPingMs.push(round(performance.now() - start));
  }
  result.status = 'connected';
  const sorted = result.warmPingMs.toSorted((a, b) => a - b);
  result.medianMs = sorted[Math.floor(sorted.length / 2)];
  result.maxMs = sorted.at(-1);
  result.readOnlyPlans = [];
  const missing = new ObjectId('000000000000000000000000');
  for (const [collection, filter] of [
    ['expenses', { bookingId: missing }],
    ['cashentries', { $or: [{ bookingId: missing }, { expenseId: missing }, { 'allocations.bookingId': missing }, { 'allocations.expenseId': missing }] }],
  ]) {
    const start = performance.now();
    const explanation = await client.db().collection(collection).find(filter).project({ _id: 1 }).explain('executionStats');
    const stages = new Set();
    const visit = (node) => {
      if (!node || typeof node !== 'object') return;
      if (typeof node.stage === 'string') stages.add(node.stage);
      for (const value of Object.values(node)) visit(value);
    };
    visit(explanation.queryPlanner?.winningPlan);
    result.readOnlyPlans.push({ collection, elapsedMs: round(performance.now() - start), stages: [...stages],
      docsExamined: explanation.executionStats?.totalDocsExamined, serverExecutionMs: explanation.executionStats?.executionTimeMillis });
  }
})().catch((error) => { result.status = 'unavailable'; result.diagnostic = summarizeDatabaseError(error); }).finally(async () => {
  await client?.close();
  fs.writeFileSync(path.join(__dirname, 'infrastructure.json'), JSON.stringify(result, null, 2) + '\n');
  console.log(JSON.stringify(result, null, 2));
});
