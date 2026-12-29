// Native driver only: no model initialization, auto-indexing, hooks or writes.
require('dotenv').config({ path: require('node:path').join(__dirname, '../.env'), quiet: true });
const { MongoClient } = require('mongodb');
const { reconcile } = require('../services/bookingReconciliation');

async function audit() {
  if (!process.env.MONGO_URI) throw new Error('MISSING_DATABASE');
  const client = new MongoClient(process.env.MONGO_URI, { serverSelectionTimeoutMS: 15000, connectTimeoutMS: 15000 });
  try {
    await client.connect();
    const db = client.db();
    const hello = await db.command({ hello: 1 });
    const supportsTransactions = Boolean(hello.setName || hello.msg === 'isdbgrid');
    const names = (await db.listCollections({}, { nameOnly: true }).toArray()).map((entry) => entry.name);
    const read = async (session) => {
      const options = { ...(session ? { session } : {}), maxTimeMS: 15000 };
      const bookings = await db.collection('bookings').find({}, options).toArray();
      const expenses = await db.collection('expenses').find({}, options).toArray();
      const vendors = await db.collection('vendors').find({}, options).toArray();
      const otherEntries = [];
      const scannedCollections = names.filter((name) => /cash|payment|transaction|invoice|gst|receipt|credit|refund|ledger/i.test(name) && !/auth|session|user/i.test(name));
      for (const collection of scannedCollections) {
        const entries = await db.collection(collection).find({ bookingId: { $exists: true } }, { ...options, projection: { bookingId: 1, amount: 1 } }).toArray();
        otherEntries.push(...entries.map((e) => ({ ...e, collection })));
      }
      return { auditedAt: new Date().toISOString(), database: db.databaseName, supportsTransactions,
        consistentSnapshot: Boolean(session), scannedReferenceCollections: ['expenses', ...scannedCollections],
        businessCollections: names.filter((name) => !/auth|session|user|system\./i.test(name)),
        ...reconcile({ bookings, expenses, vendors, otherEntries }) };
    };
    if (!supportsTransactions) return await read();
    const session = client.startSession();
    try { return await session.withTransaction(() => read(session), { readConcern: { level: 'snapshot' }, readPreference: 'primary' }); }
    finally { await session.endSession(); }
  } finally { await client.close(); }
}
audit().then((report) => console.log(JSON.stringify(report, null, 2))).catch((error) => {
  // Never emit raw driver errors, connection strings or credentials.
  console.error(JSON.stringify({ mode: 'READ_ONLY_DRY_RUN', status: 'AUDIT_UNAVAILABLE', errorType: error.name || 'Error', message: 'Could not read the configured database. No historical data was changed.' }));
  process.exitCode = 1;
});
