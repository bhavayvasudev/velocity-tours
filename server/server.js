require("dotenv").config({ path: require("path").join(__dirname, ".env"), quiet: true });
const express = require("express");
const cors = require("cors");
const session = require("express-session");
const { csrfSync } = require("csrf-sync");
const { loadAuthConfig } = require("./config/auth");
const { createGoogleProvider } = require("./services/googleIdentity");
const { createAuthRouter } = require("./routes/auth");
const { verifyToken, databaseUnavailable } = require("./middleware/authMiddleware");
const { createDatabase } = require("./services/database");
const { createSessionInitializer } = require("./services/sessionStore");
const { summarizeDatabaseError } = require("./services/databaseDiagnostics");
const User = require("./models/User");

// One manager/pool per warm module instance; importing the function does no I/O.
const database = createDatabase();

function createApp({ config = loadAuthConfig(), store, provider, userModel = User, database: db = database, databaseReady = db.ready, logger = console } = {}) {
  const app = express();
  app.disable("x-powered-by");
  // One Vercel ingress hop. Callback/redirect URLs never use proxy Host headers.
  if (process.env.VERCEL) app.set("trust proxy", 1);
  app.locals.authConfig = config;
  app.locals.userModel = userModel;
  app.locals.databaseReady = databaseReady;
  const origins = new Set([config.appOrigin, config.apiOrigin].filter(Boolean));
  app.use((req, res, next) => {
    res.set({ "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer", "X-Frame-Options": "DENY" });
    if (config.production) res.set("Strict-Transport-Security", "max-age=31536000");
    const origin = req.headers.origin;
    if (origin && !origins.has(origin)) return res.status(403).json({ message: "Origin is not allowed." });
    if (!["GET", "HEAD", "OPTIONS"].includes(req.method) && !origins.has(origin)) return res.status(403).json({ code: "ORIGIN_REQUIRED", message: "A trusted request origin is required." });
    next();
  });
  app.use(cors({ origin: (origin, callback) => callback(null, origins.has(origin)), credentials: true,
    methods: ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"], allowedHeaders: ["Content-Type", "X-CSRF-Token"] }));
  app.use(express.json({ limit: "1mb" }));
  app.get("/api/health", async (req, res) => {
    if (config.ready && !store) {
      try { await db.connect(); } catch { /* Report degraded health below. */ }
    }
    const connected = databaseReady();
    res.status(connected && config.ready ? 200 : 503).json({ status: connected && config.ready ? "ok" : "degraded", database: connected ? "connected" : "unavailable", authentication: config.ready ? "configured" : "unavailable" });
  });
  // Removed routes stay removed, including when auth configuration is absent.
  app.use(["/api/ai", "/api/auth/login", "/api/auth/register", "/api/auth/reset-password", "/api/auth/forgot-password", "/api/auth/refresh"],
    (req, res) => res.status(404).json({ message: "Route not found." }));
  app.use("/api", (req, res, next) => config.ready ? next() : res.status(503).json({ code: "AUTH_NOT_CONFIGURED", message: "Google sign-in is not configured. Contact your administrator." }));
  if (config.ready) {
    const initializeStore = store ? async () => store : createSessionInitializer({ config, database: db, logger });
    let sessionMiddleware;
    let activeStore;
    app.use("/api", async (req, res, next) => {
      let sessionStore;
      try { sessionStore = await initializeStore(); }
      catch { return databaseUnavailable(res); }
      if (activeStore !== sessionStore) {
        activeStore = sessionStore;
        sessionMiddleware = session({ name: config.cookieName, secret: config.sessionSecret, store: sessionStore,
          resave: false, saveUninitialized: false, rolling: false,
          cookie: { ...config.cookie, maxAge: config.sessionMaxAge } });
      }
      return sessionMiddleware(req, res, next);
    });
    const csrf = csrfSync();
    app.use("/api/auth", createAuthRouter({ config, provider: provider || createGoogleProvider(config), csrf, User: userModel }));
    app.use("/api", verifyToken, csrf.csrfSynchronisedProtection);
    app.use("/api/bookings", require("./routes/bookings"));
    app.use("/api/expenses", require("./routes/expenses"));
    app.use("/api/vendors", require("./routes/vendors"));
    app.use("/api/customers", require("./routes/customers"));
    app.use("/api/cash", require("./routes/cash"));
    app.use("/api/gst", require("./routes/gst"));
    app.use("/api/data-cleanup", require("./routes/dataCleanup"));
  }
  app.use((req, res) => res.status(404).json({ message: "Route not found." }));
  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    if (error.code === "EBADCSRFTOKEN") return res.status(403).json({ code: "CSRF_INVALID", message: "Your session changed. Refresh the page and try again." });
    if (error.type === "entity.parse.failed") return res.status(400).json({ message: "Invalid JSON request." });
    logger.error("Request unavailable.", JSON.stringify(summarizeDatabaseError(error)));
    res.status(503).json({ code: "SERVICE_UNAVAILABLE", message: "The service is temporarily unavailable. Please try again." });
  });
  return app;
}

const app = createApp();
if (process.env.NODE_ENV !== "test") {
  if (!app.locals.authConfig.ready) console.error(`Authentication disabled; configure: ${app.locals.authConfig.errors.join(", ")}`);
}
if (require.main === module) {
  const port = process.env.PORT || 5000;
  app.listen(port, "127.0.0.1", () => console.log(`Server listening on http://localhost:${port}`));
}
module.exports = app;
module.exports.createApp = createApp;
