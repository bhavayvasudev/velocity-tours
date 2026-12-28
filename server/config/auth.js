const CALLBACK_PATH = "/api/auth/google/callback";
const normalizeEmail = (value) => typeof value === "string" ? value.trim().toLowerCase() : "";

function loadAuthConfig(env = process.env) {
  const errors = [];
  const production = env.NODE_ENV === "production" || Boolean(env.VERCEL);
  const origin = (key) => {
    try {
      const url = new URL(env[key]);
      if (url.origin !== env[key] || url.username || url.password ||
        (url.protocol !== "https:" && (production || url.protocol !== "http:" || !["localhost", "127.0.0.1"].includes(url.hostname)))) throw new Error();
      return url.origin;
    } catch { errors.push(key); return ""; }
  };
  const appOrigin = origin("APP_ORIGIN");
  const apiOrigin = origin("API_ORIGIN");
  const allowedEmails = new Set((env.ALLOWED_GOOGLE_EMAILS || "").split(",").map(normalizeEmail).filter(Boolean));
  if (!allowedEmails.size || [...allowedEmails].some((email) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) errors.push("ALLOWED_GOOGLE_EMAILS");
  let userMap = {};
  try {
    const parsed = JSON.parse(env.AUTH_GOOGLE_USER_MAP || "{}");
    if (!parsed || Array.isArray(parsed) || typeof parsed !== "object") throw new Error();
    for (const [email, id] of Object.entries(parsed)) {
      const normalized = normalizeEmail(email);
      if (!allowedEmails.has(normalized) || typeof id !== "string" || !/^[a-f\d]{24}$/i.test(id) || userMap[normalized]) throw new Error();
      userMap[normalized] = id;
    }
    if (new Set(Object.values(userMap)).size !== Object.values(userMap).length) throw new Error();
  } catch { errors.push("AUTH_GOOGLE_USER_MAP"); }
  for (const key of ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "MONGO_URI"]) if (!env[key]?.trim()) errors.push(key);
  if (!env.SESSION_SECRET || env.SESSION_SECRET.length < 32) errors.push("SESSION_SECRET (at least 32 random characters)");
  const sameSite = env.SESSION_COOKIE_SAMESITE || "lax";
  if (!["lax", "none"].includes(sameSite) || (sameSite === "none" && (!appOrigin.startsWith("https:") || !apiOrigin.startsWith("https:")))) errors.push("SESSION_COOKIE_SAMESITE");
  const hours = Number(env.SESSION_MAX_AGE_HOURS || 12);
  if (!Number.isFinite(hours) || hours < 1 || hours > 168) errors.push("SESSION_MAX_AGE_HOURS (1–168)");
  const secure = production || apiOrigin.startsWith("https:");
  return {
    ready: errors.length === 0, errors, appOrigin, apiOrigin, production, allowedEmails, userMap,
    clientId: env.GOOGLE_CLIENT_ID, clientSecret: env.GOOGLE_CLIENT_SECRET,
    sessionSecret: env.SESSION_SECRET, sessionMaxAge: hours * 3600000,
    cookieName: secure ? "__Host-velocity.sid" : "velocity.sid",
    cookie: { httpOnly: true, secure, sameSite, path: "/" },
    redirectUri: apiOrigin ? `${apiOrigin}${CALLBACK_PATH}` : "",
  };
}

module.exports = { loadAuthConfig, normalizeEmail, CALLBACK_PATH };
