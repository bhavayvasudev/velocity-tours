const mongoose = require("mongoose");
const { summarizeDatabaseError, summarizeConnectionOptions } = require("./databaseDiagnostics");

// Restore the driver's normal connection/selection budgets. Socket inactivity
// is not an initial-connect deadline; leave it at the driver's default (0).
const CONNECTION_OPTIONS = Object.freeze({
  serverSelectionTimeoutMS: 30000,
  connectTimeoutMS: 30000,
  autoIndex: false,
});

function createDatabase({ driver = mongoose, uri = () => process.env.MONGO_URI, logger = console } = {}) {
  let pending;
  let attempt = 0;
  const ready = () => driver.connection.readyState === 1;
  const settings = () => summarizeConnectionOptions(driver.connection.getClient()?.options);
  // An error event is separate from the connect() rejection. Handle both, and
  // never forward the raw event/error to the logger.
  driver.connection.on("error", (error) => {
    logger.error("MongoDB connection event.", JSON.stringify(summarizeDatabaseError(error)));
  });

  function connect() {
    if (pending) return pending;
    if (ready()) return Promise.resolve(driver.connection.getClient());
    const started = Date.now();
    const currentAttempt = ++attempt;
    pending = (async () => {
      try {
        // Defer until pending is assigned, including synchronous driver throws.
        await Promise.resolve();
        await driver.connect(uri(), CONNECTION_OPTIONS);
        logger.log("MongoDB connected.", { attempt: currentAttempt, elapsedMs: Date.now() - started, node: process.version, options: settings() });
        return driver.connection.getClient();
      } catch (error) {
        logger.error("MongoDB connection failed.", JSON.stringify({
          attempt: currentAttempt, elapsedMs: Date.now() - started, node: process.version,
          serverSelectionTimeoutMS: CONNECTION_OPTIONS.serverSelectionTimeoutMS,
          connectTimeoutMS: CONNECTION_OPTIONS.connectTimeoutMS,
          options: settings(),
          ...summarizeDatabaseError(error),
        }));
        throw error;
      } finally {
        // Neither rejected nor resolved attempts survive here. A live driver's
        // pool is reused; a disconnected warm instance can start a new attempt.
        pending = undefined;
      }
    })();
    return pending;
  }
  return { connect, ready };
}

module.exports = { createDatabase, CONNECTION_OPTIONS };
