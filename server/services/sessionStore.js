const { MongoStore } = require("connect-mongo");
const { summarizeDatabaseError } = require("./databaseDiagnostics");

function createSessionInitializer({ config, database, createStore = (options) => MongoStore.create(options), logger = console }) {
  let pending;
  let current;
  function initialize() {
    if (pending) return pending;
    pending = (async () => {
      try {
        await Promise.resolve();
        const client = await database.connect();
        if (current?.client === client) return current.store;
        const store = createStore({
          client, collectionName: "auth_sessions", ttl: config.sessionMaxAge / 1000,
          autoRemove: "native", touchAfter: 300,
        });
        store.on("error", (error) => logger.error("Session store unavailable.", JSON.stringify(summarizeDatabaseError(error))));
        // connect-mongo 6 exposes collectionP: this includes TTL index creation.
        // A store 'error' listener does not handle this promise's rejection.
        await store.collectionP;
        current = { client, store };
        return store;
      } catch (error) {
        logger.error("Session store initialization failed.", JSON.stringify(summarizeDatabaseError(error)));
        throw error;
      } finally {
        pending = undefined;
      }
    })();
    return pending;
  }
  return initialize;
}

module.exports = { createSessionInitializer };
