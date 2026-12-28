const { normalizeEmail } = require("../config/auth");

class AccessError extends Error {
  constructor(code) { super(code); this.code = code; }
}

function createGoogleProvider(config, fetchImplementation) {
  let discovery;
  const getClient = async () => {
    const oidc = await import("openid-client");
    if (!discovery) discovery = oidc.discovery(new URL("https://accounts.google.com"), config.clientId, config.clientSecret, undefined,
      fetchImplementation ? { [oidc.customFetch]: fetchImplementation } : undefined)
      .then((client) => { oidc.enableNonRepudiationChecks(client); return client; })
      .catch((error) => { discovery = undefined; throw error; });
    return { oidc, client: await discovery };
  };
  return {
    async begin() {
      const { oidc, client } = await getClient();
      const verifier = oidc.randomPKCECodeVerifier();
      const state = oidc.randomState();
      const nonce = oidc.randomNonce();
      const url = oidc.buildAuthorizationUrl(client, {
        redirect_uri: config.redirectUri, scope: "openid email profile", response_type: "code",
        code_challenge: await oidc.calculatePKCECodeChallenge(verifier), code_challenge_method: "S256",
        state, nonce, prompt: "select_account",
      });
      return { url: url.href, verifier, state, nonce, createdAt: Date.now() };
    },
    async complete(url, transaction) {
      const { oidc, client } = await getClient();
      const tokens = await oidc.authorizationCodeGrant(client, url, {
        pkceCodeVerifier: transaction.verifier, expectedState: transaction.state,
        expectedNonce: transaction.nonce, idTokenExpected: true,
      });
      // Tokens remain on the server and are discarded after identity extraction.
      return tokens.claims();
    },
  };
}

async function associateIdentity(claims, config, User) {
  const email = normalizeEmail(claims?.email);
  if (claims?.email_verified !== true || typeof claims?.sub !== "string" || !claims.sub || !email) throw new AccessError("unverified_email");
  if (!config.allowedEmails.has(email)) throw new AccessError("access_denied");
  const escapedEmail = email.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const matches = await User.find({ $or: [{ googleId: claims.sub }, { email: new RegExp(`^${escapedEmail}$`, "i") }] }).limit(3);
  const mappedId = config.userMap[email];
  let user;
  if (mappedId) {
    user = await User.findById(mappedId);
    if (matches.some((candidate) => String(candidate._id) !== mappedId)) throw new AccessError("account_conflict");
  } else {
    if (matches.length > 1) throw new AccessError("account_conflict");
    user = matches[0];
  }
  if (!user && !mappedId) {
    // An allowlisted new identity gets staff access to the existing shared
    // workspace. Never guess whether an unlinked legacy account belongs to it.
    if ((!email.endsWith("@gmail.com") && !claims.hd) || await User.exists({ $or: [
      { googleId: { $exists: false } }, { googleId: null }, { googleId: "" },
    ] })) throw new AccessError("account_not_linked");
    try {
      user = await User.create({ email, googleId: claims.sub, role: "staff",
        name: typeof claims.name === "string" && claims.name.trim() ? claims.name.trim().slice(0, 200) : email });
    } catch (error) {
      if (error.code !== 11000) throw error;
      // A concurrent first sign-in may have already provisioned this identity.
      const concurrent = await User.find({ $or: [{ googleId: claims.sub }, { email: new RegExp(`^${escapedEmail}$`, "i") }] }).limit(3);
      if (concurrent.length !== 1 || concurrent[0].googleId !== claims.sub || normalizeEmail(concurrent[0].email) !== email) throw new AccessError("account_conflict");
      user = concurrent[0];
    }
  }
  if (!user) throw new AccessError("account_not_linked");
  if (user.googleId && user.googleId !== claims.sub) throw new AccessError("account_conflict");
  if (!user.googleId) {
    // Third-party addresses require the owner's explicit existing-user mapping.
    if (!mappedId && !email.endsWith("@gmail.com") && !claims.hd) throw new AccessError("account_not_linked");
    user = await User.findOneAndUpdate({ _id: user._id, $or: [{ googleId: { $exists: false } }, { googleId: null }, { googleId: "" }] },
      { $set: { googleId: claims.sub } }, { returnDocument: "after", runValidators: true });
    if (!user) throw new AccessError("account_conflict");
  }
  return { user, email };
}

function safePicture(value) {
  try { const url = new URL(value); return url.protocol === "https:" && (url.hostname === "googleusercontent.com" || url.hostname.endsWith(".googleusercontent.com")) ? url.href : ""; }
  catch { return ""; }
}

module.exports = { createGoogleProvider, associateIdentity, safePicture, AccessError };
