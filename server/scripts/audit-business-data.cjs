// Read-only audit. Uses the native driver so model hooks, indexes and session
// initialization cannot write to the database. Never print the URI or tokens.
require("dotenv").config({ path: require("path").join(__dirname, "../.env"), quiet: true });
const { MongoClient } = require("mongodb");
const { loadAuthConfig, normalizeEmail } = require("../config/auth");
const { summarizeDatabaseError } = require("../services/databaseDiagnostics");

async function audit() {
  const client = new MongoClient(process.env.MONGO_URI, { serverSelectionTimeoutMS: 15000, connectTimeoutMS: 15000 });
  try {
    await client.connect();
    const db = client.db();
    const config = loadAuthConfig();
    const names = (await db.listCollections({}, { nameOnly: true }).toArray()).map(({ name }) => name);
    const collections = [];
    for (const name of names.filter((name) => !name.startsWith("system."))) {
      const collection = db.collection(name);
      collections.push({
        name,
        count: await collection.countDocuments({}, { maxTimeMS: 15000 }),
        ownershipFields: await collection.aggregate([
          { $project: { keys: { $map: { input: { $objectToArray: "$$ROOT" }, as: "field", in: "$$field.k" } } } },
          { $unwind: "$keys" },
          { $match: { keys: /user|owner|workspace|tenant|account|createdBy/i } },
          { $group: { _id: "$keys", count: { $sum: 1 } } },
        ], { maxTimeMS: 15000 }).toArray(),
      });
    }
    const users = await db.collection("users").find({}, {
      projection: { _id: 1, email: 1, role: 1, googleId: 1, createdAt: 1 }, maxTimeMS: 15000,
    }).toArray();
    const allowed = [...config.allowedEmails];
    const sessions = names.includes("auth_sessions") ? await db.collection("auth_sessions").find({}, {
      projection: { session: 1, expires: 1 }, maxTimeMS: 15000,
    }).toArray() : [];
    const groupCount = async (collection, expression) => {
      const result = await db.collection(collection).aggregate([
        { $group: { _id: expression } }, { $count: "count" },
      ], { maxTimeMS: 15000 }).toArray();
      return result[0]?.count || 0;
    };
    return {
      auditedAt: new Date().toISOString(),
      database: db.databaseName,
      authConfigValid: config.ready,
      collections,
      bookingInventory: await db.collection("bookings").find({}, {
        projection: { name: 1, date: 1, userId: 1, ownerId: 1, workspaceId: 1, createdBy: 1, tenantId: 1, accountId: 1 }, maxTimeMS: 15000,
      }).toArray(),
      users: users.map((user) => ({
        id: String(user._id), role: user.role, createdAt: user.createdAt,
        hasGoogleIdentity: !!user.googleId,
        authorizedAccount: allowed.indexOf(normalizeEmail(user.email)) + 1 || null,
      })),
      authorizedAccounts: allowed.map((email, index) => ({
        account: index + 1,
        emailMatchedUserIds: users.filter((user) => normalizeEmail(user.email) === email).map((user) => String(user._id)),
        mappedUserId: config.userMap[email] || null,
        mappedUserExists: config.userMap[email] ? users.some((user) => String(user._id) === config.userMap[email]) : null,
      })),
      sessions: sessions.map((record) => {
        const session = typeof record.session === "string" ? JSON.parse(record.session) : record.session;
        const identity = session?.identity;
        const user = identity && users.find((user) => String(user._id) === identity.userId);
        return {
          expires: record.expires, hasIdentity: !!identity,
          ...(identity ? {
            userId: identity.userId, role: user?.role,
            authorizedAccount: allowed.indexOf(normalizeEmail(identity.email)) + 1 || null,
            googleIdentityMatchesUser: !!user && user.googleId === identity.googleId,
            emailMatchesStoredUser: !!user && normalizeEmail(user.email) === normalizeEmail(identity.email),
          } : {}),
        };
      }),
      derived: {
        customers: await groupCount("bookings", "$clientName"),
        bookingsWithClientPayments: await db.collection("bookings").countDocuments({ clientPaidAmount: { $gt: 0 } }),
        expensesWithVendorPayments: await db.collection("expenses").countDocuments({ paidAmount: { $gt: 0 } }),
        standaloneCustomersCollection: names.includes("customers"),
        standalonePaymentsCollection: names.includes("payments"),
      },
      orphanExpenses: await db.collection("expenses").aggregate([
        { $lookup: { from: "bookings", localField: "bookingId", foreignField: "_id", as: "booking" } },
        { $match: { booking: { $size: 0 } } }, { $count: "count" },
      ], { maxTimeMS: 15000 }).toArray().then((rows) => rows[0]?.count || 0),
    };
  } finally { await client.close(); }
}

audit().then((result) => console.log(JSON.stringify(result, null, 2))).catch((error) => {
  console.error(JSON.stringify(summarizeDatabaseError(error)));
  process.exitCode = 1;
});
