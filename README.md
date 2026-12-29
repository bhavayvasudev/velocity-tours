# Velocity Tours

Private travel business management with React 19/Vite, Express 5 and MongoDB. Bookings, payments, customer/vendor ledgers, expenses, cash, GST, reports and Excel exports share the existing financial calculations and records.

Authentication uses Google OpenID Connect authorization code flow through `openid-client`, PKCE S256, state, nonce and signed ID token verification. Only emails explicitly listed in the server-only `ALLOWED_GOOGLE_EMAILS` setting can sign in. Existing verified identities keep their user IDs and roles; new allowlisted identities receive staff access to the same existing workspace after Google verification. Ambiguous legacy associations stop for review. There is no registration, password login or development bypass. Sessions live in MongoDB's `auth_sessions` collection; the browser receives a signed opaque HttpOnly session cookie. Cookies expire after 12 hours by default; logout deletes the server session. Role, account and allowlist checks apply on protected requests. Mutations require a trusted Origin and a session-bound CSRF header.

## Run locally

Use Node.js 22.12+ (24 LTS recommended).

```powershell
npm ci --prefix server
npm ci --prefix client
```

Copy `server/.env.example` to `server/.env` and `client/.env.example` to `client/.env` only if those files do not already exist. Preserve the existing MongoDB URI. Configure the Google client ID/secret, random session secret and email allowlist as described in [DEPLOYMENT.md](DEPLOYMENT.md). Use `http://localhost:5173` for both canonical origins locally. Never commit `.env` files.

```powershell
npm run dev --prefix server
# In a second terminal:
npm run dev --prefix client
```

Open http://localhost:5173/login. The API listens on http://127.0.0.1:5000 and Vite proxies `/api`. Missing auth configuration returns HTTP 503 and a visible login error. Unauthenticated configured APIs return 401; unauthorized accounts return 403 or an access-denied login screen. Business-data failures remain visible.

```powershell
npm test --prefix server
npm test --prefix client
npm run lint --prefix client
npm run build --prefix client
npm audit --prefix server
npm audit --prefix client
```

Authentication tests use an isolated simulated Google provider, signed fixture tokens, in-memory sessions and fixture users. They never access MongoDB or prove real Google Cloud configuration. A real authorized and unauthorized account must be tested before production rollout. See [DEPLOYMENT.md](DEPLOYMENT.md) for exact URLs, environment settings, rollout and rollback.
