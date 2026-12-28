const express = require("express");
const rateLimit = require("express-rate-limit");
const mongoose = require("mongoose");
const { verifyToken, adminOnly, databaseUnavailable } = require("../middleware/authMiddleware");
const { associateIdentity, safePicture, AccessError } = require("../services/googleIdentity");

const save = (session) => new Promise((resolve, reject) => session.save((error) => error ? reject(error) : resolve()));
const regenerate = (req) => new Promise((resolve, reject) => req.session.regenerate((error) => error ? reject(error) : resolve()));
const destroy = (session) => new Promise((resolve, reject) => session.destroy((error) => error ? reject(error) : resolve()));
const safeReturnTo = (path) => typeof path === "string" && /^\/app(?:[/?#]|$)/.test(path) && !/[\\\r\n]/.test(path) ? path : "/app";

function publicUser(req) {
  const { user } = req;
  const identity = req.session.identity;
  return { id: String(user._id), name: identity.name || user.name, email: identity.email, role: user.role, picture: identity.picture || "" };
}

function createAuthRouter({ config, provider, csrf, User }) {
  const router = express.Router();
  const loginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 40, standardHeaders: "draft-8", legacyHeaders: false,
    message: { code: "RATE_LIMITED", message: "Too many sign-in attempts. Please try again in 15 minutes." } });
  const redirectError = (res, code) => res.redirect(303, `${config.appOrigin}/login?error=${code}`);

  router.get("/google", loginLimiter, async (req, res, next) => {
    try {
      if (!req.app.locals.databaseReady()) return databaseUnavailable(res);
      const transaction = await provider.begin();
      await regenerate(req);
      req.session.cookie.maxAge = 10 * 60 * 1000;
      req.session.oauth = { ...transaction, returnTo: safeReturnTo(req.query.returnTo) };
      await save(req.session);
      res.redirect(303, transaction.url);
    } catch (error) { next(error); }
  });

  router.get("/google/callback", loginLimiter, async (req, res, next) => {
    try {
      const transaction = req.session.oauth;
      delete req.session.oauth;
      await save(req.session);
      if (!transaction || !Number.isFinite(transaction.createdAt) || Date.now() - transaction.createdAt > 600000 || transaction.createdAt > Date.now()) {
        return redirectError(res, "session_expired");
      }
      const callbackUrl = new URL(config.redirectUri);
      callbackUrl.search = new URL(req.originalUrl, config.apiOrigin).search;
      const claims = await provider.complete(callbackUrl, transaction);
      if (!req.app.locals.databaseReady()) throw new AccessError("temporarily_unavailable");
      const { user, email } = await associateIdentity(claims, config, User);
      await regenerate(req);
      req.session.cookie.maxAge = config.sessionMaxAge;
      req.session.identity = { userId: String(user._id), googleId: claims.sub, email,
        name: typeof claims.name === "string" ? claims.name.slice(0, 200) : user.name,
        picture: safePicture(claims.picture), expiresAt: Date.now() + config.sessionMaxAge };
      csrf.generateToken(req);
      await save(req.session);
      res.redirect(303, `${config.appOrigin}${safeReturnTo(transaction.returnTo)}`);
    } catch (error) {
      const code = error instanceof AccessError ? error.code : "sign_in_failed";
      if (req.session) { try { await destroy(req.session); } catch (storeError) { return next(storeError); } }
      res.clearCookie(config.cookieName, config.cookie);
      redirectError(res, code);
    }
  });

  router.get("/session", verifyToken, (req, res) => res.json({ user: publicUser(req), csrfToken: csrf.generateToken(req), expiresAt: req.session.identity.expiresAt }));
  router.post("/logout", csrf.csrfSynchronisedProtection, async (req, res, next) => {
    try {
      await destroy(req.session);
      res.clearCookie(config.cookieName, config.cookie);
      res.clearCookie("refreshToken", { httpOnly: true, secure: config.cookie.secure, sameSite: "none", path: "/" });
      res.status(204).end();
    } catch (error) { next(error); }
  });
  router.get("/users", verifyToken, adminOnly, async (req, res, next) => {
    try { res.json(await User.find().select("_id name email role createdAt").sort({ createdAt: -1 })); } catch (error) { next(error); }
  });
  router.delete("/users/:id", verifyToken, csrf.csrfSynchronisedProtection, adminOnly, async (req, res, next) => {
    try {
      if (!mongoose.isObjectIdOrHexString(req.params.id)) return res.status(400).json({ message: "Invalid user ID." });
      if (String(req.user._id) === req.params.id) return res.status(400).json({ message: "You cannot delete your own account." });
      await User.findByIdAndDelete(req.params.id);
      res.json({ message: "User deleted successfully" });
    } catch (error) { next(error); }
  });
  router.use((req, res) => res.status(404).json({ message: "Authentication route not found." }));
  return router;
}

module.exports = { createAuthRouter, safeReturnTo };
