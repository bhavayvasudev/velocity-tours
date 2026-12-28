const mongoose = require("mongoose");
const User = require("../models/User");
const { normalizeEmail } = require("../config/auth");

const databaseUnavailable = (res) => res.status(503).json({ code: "DATABASE_UNAVAILABLE", message: "Business data is temporarily unavailable. Please try again." });

// Role and account existence are reloaded on every request; no JWT or bypass.
async function verifyToken(req, res, next) {
  if (req.user) return next();
  const config = req.app.locals.authConfig;
  if (!config?.ready) return res.status(503).json({ code: "AUTH_NOT_CONFIGURED", message: "Google sign-in is not configured. Contact your administrator." });
  const identity = req.session?.identity;
  if (!identity) return res.status(401).json({ code: "AUTH_REQUIRED", message: "Sign in with Google to continue." });
  const reject = (status, code, message) => {
    req.session.destroy((error) => {
      if (error) return next(error);
      res.clearCookie(config.cookieName, config.cookie);
      res.status(status).json({ code, message });
    });
  };
  if (!Number.isFinite(identity.expiresAt) || Date.now() >= identity.expiresAt) return reject(401, "SESSION_EXPIRED", "Your session expired. Sign in again.");
  const email = normalizeEmail(identity.email);
  if (!email || !config.allowedEmails.has(email) || (config.userMap[email] && config.userMap[email] !== identity.userId)) return reject(403, "ACCESS_DENIED", "This Google account is not authorized to access Velocity Tours. Please sign in with an authorized account.");
  if (!mongoose.isObjectIdOrHexString(identity.userId)) return reject(401, "INVALID_SESSION", "Sign in again.");
  if (!req.app.locals.databaseReady()) return databaseUnavailable(res);
  try {
    const users = req.app.locals.userModel || User;
    const user = await users.findById(identity.userId);
    if (!user || user.googleId !== identity.googleId) return reject(401, "INVALID_SESSION", "Your account access changed. Sign in again.");
    req.user = user;
    return next();
  } catch { return databaseUnavailable(res); }
}

const adminOnly = (req, res, next) => req.user?.role === "admin" ? next() : res.status(403).json({ message: "Access denied. Admins only." });
module.exports = { verifyToken, adminOnly, databaseUnavailable };
