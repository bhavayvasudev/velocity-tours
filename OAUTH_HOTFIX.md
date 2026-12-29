# Production OAuth hotfix — 28 December 2026

> **Historical report, superseded by a fresh check at 23:15 IST:** GitHub now records successful deployments of `336cbb5` for both existing projects. The frontend's same-origin API requests reach Express, which returns 503 `AUTH_NOT_CONFIGURED`; canonical frontend Origin requests return 403. The static-backend and doubled-API findings below describe the earlier deployment. Use [PRODUCTION_AUTH_INVESTIGATION.md](PRODUCTION_AUTH_INVESTIGATION.md) for the current diagnosis and remaining environment/access blocker. No deployment configuration was changed by the new investigation.

Implemented and verified locally. **Nothing pushed or deployed.** Production still serves the broken deployment. No production settings were changed, and no database records were read or modified by this investigation's tests.

## Confirmed root causes

1. The live frontend entry bundle, `/assets/index-DJViZTBW.js`, contains `https://velocity-tours.vercel.app/api` as its API base. Callers append `/api/auth/session`, generating the screenshot's `https://velocity-tours.vercel.app/api/api/auth/session`. This also bypasses the same-origin Vercel proxy and its first-party cookie origin. Local development hides this because the old client explicitly ignored `VITE_API_URL` in development and Vite forwards `/api` to the running local Express process.
2. The existing backend domain is publishing server files as static assets. `https://velocity-tours.vercel.app/server.js` returns HTTP 200, `Content-Type: application/javascript`, and the current Express source. `/api/health`, `/api/auth/session` and `/api/bookings` all return Vercel `NOT_FOUND`, so Express is not serving those requests. There was no `server/vercel.json` to build the app when Vercel's Root Directory is `server/`. The root configuration does not apply to a project rooted in that subdirectory.
3. The deployed service worker has an unrestricted navigation fallback to cached `index.html`. Google authorization and callback requests are document navigations, so an installed worker can replace them with the SPA. This was reproduced with the actual deployed worker and bundle in an isolated local browser.

The frontend already has a production rewrite in `client/vercel.json`; it forwards `/api/*` to the existing backend. That rewrite cannot fix an upstream static deployment, and the malformed frontend base URL bypasses it anyway. This is not solely a missing frontend rewrite.

The existing Express app exports `module.exports = app`, registers `/api/auth/session` through `/api/auth`, and derives the callback from `API_ORIGIN` plus `/api/auth/google/callback`. Missing backend authentication variables produce JSON 503, not the observed Vercel text 404. No auth bypass or error suppression is needed.

## Live HTTP evidence

Checked 28 December 2026 at 23:09 IST with fresh HTTP requests, independently of browser/service-worker caches:

| Origin | Path | HTTP result |
| --- | --- | --- |
| `https://velocitytours.vercel.app` | `/login` | 200 HTML |
| Same | `/api/auth/session` | 404 Vercel `NOT_FOUND` |
| Same | `/api/health` | 404 Vercel `NOT_FOUND` |
| Same | `/api/auth/google` | 404 Vercel `NOT_FOUND` |
| Same | `/api/auth/google/callback` | 404 Vercel `NOT_FOUND` |
| Same | `OPTIONS /api/auth/session` | 404; no CORS allow-origin/credentials headers |
| `https://velocity-tours.vercel.app` | `/api/auth/session` | 404 Vercel `NOT_FOUND` |
| Same | `/api/api/auth/session` | 404 Vercel `NOT_FOUND` |
| Same | `/api/health` | 404 Vercel `NOT_FOUND` |
| Same | `/api/bookings` | 404 Vercel `NOT_FOUND` |
| Same | `/server.js` | 200 JavaScript source, served statically |

The API failures have `Server: Vercel`, `X-Vercel-Error: NOT_FOUND`, `Content-Type: text/plain; charset=utf-8`, and `Cache-Control: public, max-age=0, must-revalidate`. Their body begins `The page could not be found` followed by `NOT_FOUND`. The explicit platform error header and body identify Vercel as the 404 source; the Server header alone would not distinguish Express behind Vercel. Express's own responses are JSON with `Cache-Control: no-store`.

Private local evidence: `.local/oauth-hotfix-http.json` and `.local/oauth-hotfix-browser.json`. Neither contains secrets; neither is staged for commit.

## Local changes

- `server/vercel.json`: explicitly builds `server.js` with `@vercel/node` and sends every request to the exported Express app. There is no filesystem/static fallback publishing backend source.
- `client/src/lib/api.js`: all API calls and Google navigation use the browser origin. Retired `VITE_API_URL` is ignored, including malformed values still present in Vercel settings.
- `client/vercel.json`: retains the existing backend destination, prevents API/CDN caching, revalidates service-worker/entry files, and excludes both `/api` and `/api/*` from SPA fallback.
- `client/vite.config.js`: excludes API document navigations from Workbox's cached SPA fallback. Existing auto-update, immediate activation, client claiming and stale-precache cleanup remain enabled.
- Root `vercel.json`: mounts the static-build output at `/`, uses the emitted `/index.html`, keeps API routing ahead of SPA fallback, and revalidates service-worker/entry files. This also repairs the repository-root deployment variant.
- `server/test/auth.test.cjs`: adds a production HTTPS-proxy regression test. Default-app import is prevented from connecting to the real local MongoDB during tests.

Google-only auth, the existing three-account allowlist configuration, identity association, roles, MongoDB/session storage, business routes and UI are preserved. No new hosting project, provider or paid service is introduced.

## Required Vercel configuration

Use the two **existing** projects. Public HTTP proves the static-backend failure and malformed bundled base URL; authenticated Vercel settings and production secret values were not accessible, so their current dashboard values cannot be verified here.

### Existing backend project owning `velocity-tours.vercel.app`

Under **Settings → Build and Deployment**:

| Setting | Value |
| --- | --- |
| Root Directory | `server` |
| Framework Preset | `Other`; the committed `server/vercel.json` explicitly selects `@vercel/node` |
| Node.js Version | `24.x` |
| Build Command override | Disabled/default; do not publish server source as static output |
| Output Directory override | Disabled/default; do not set `.` |
| Install Command | Default `npm install`, or `npm ci` |

The next deployment must contain a Node function for `server.js`, rather than a static `server.js` download. Keep the existing domain and repository connection. Deploy the hotfix revision after approval; redeploying unchanged old code will not add the missing configuration.

Under **Settings → Environment Variables**, target **Production**:

| Variable | Required production value |
| --- | --- |
| `NODE_ENV` | `production` |
| `APP_ORIGIN` | `https://velocitytours.vercel.app` |
| `API_ORIGIN` | `https://velocitytours.vercel.app` |
| `MONGO_URI` | `<existing production MongoDB URI, preserving the current database>` |
| `GOOGLE_CLIENT_ID` | `<existing Google Web application OAuth client ID>` |
| `GOOGLE_CLIENT_SECRET` | `<secret belonging to that same OAuth client>` |
| `SESSION_SECRET` | `<existing strong production session secret, at least 32 characters>`; supply one if absent; do not rotate a valid existing secret unnecessarily |
| `ALLOWED_GOOGLE_EMAILS` | `<the existing exact three approved Google email addresses, comma-separated>`; copy the owner-configured list without adding accounts |
| `AUTH_GOOGLE_USER_MAP` | Preserve the current reviewed mapping; `{}` if no mapping is configured/needed |
| `SESSION_MAX_AGE_HOURS` | `12` unless an existing intentional value must be retained |
| `SESSION_COOKIE_SAMESITE` | `lax` |

`API_ORIGIN` is the browser-facing origin, not `https://velocity-tours.vercel.app`. Origins have no trailing slash. `VERCEL` is supplied automatically by Vercel; do not set it yourself. No separate callback-URL variable is consumed by the application.

MongoDB access must still permit `auth_sessions` and its TTL index. Preserve Atlas connection/access settings and all business collections. If health returns JSON 503 after routing is repaired, inspect backend logs and the named configuration/database problem; do not bypass authentication.

### Existing frontend project owning `velocitytours.vercel.app`

Under **Settings → Build and Deployment**:

| Setting | Value |
| --- | --- |
| Root Directory | `client` for the existing separate frontend deployment |
| Framework Preset | `Vite` |
| Build Command | `npm run build` |
| Output Directory | `dist` |
| Install Command | Default `npm install`, or `npm ci` |
| Node.js Version | `24.x` |

Under **Settings → Environment Variables → Production**, **delete `VITE_API_URL`**. The fixed client ignores it, but removing it prevents configuration drift. Do not put Google/session/MongoDB secrets in any `VITE_*` variable.

If this project is actually rooted at the repository root, retain that topology and use the corrected root `vercel.json` instead of switching hosting projects. In that combined variant, set the backend variables above on that same project. The separate-project frontend rewrite stays `https://velocity-tours.vercel.app/api/:path*`.

## Google Cloud callback

In **Google Cloud Console → Google Auth Platform → Clients → the existing Web application client → Authorized redirect URIs**, ensure this exact URI is registered:

```text
https://velocitytours.vercel.app/api/auth/google/callback
```

Retain `http://localhost:5173/api/auth/google/callback` for local use. The production backend's `API_ORIGIN` produces the exact production URI above; do not register `/api/api/...` or change the callback to the upstream backend domain. This server redirect flow does not require a JavaScript SDK/origin. Preserve the three-account app allowlist and any Google consent-screen test-user entries needed by that client's audience configuration.

## Verification completed

- `npm test --prefix server`: **19 tests passed**, covering Google verification, allowlist/roles, sessions, CSRF, business workflows and the new production proxy test. The production test verifies the exact HTTPS callback, Secure/HttpOnly/host-only/SameSite=Lax cookie, session persistence, CORS rejection and logout revocation. All identity/storage fixtures are isolated from MongoDB.
- `npm run lint --prefix client`: passed.
- `npm run build --prefix client`: passed, including Workbox generation. Also passed with the old malformed `VITE_API_URL=https://velocity-tours.vercel.app/api` explicitly supplied; output remains same-origin. Existing chunk-size and upstream comment-annotation warnings are non-fatal.
- Official Vercel `@vercel/node` builder: produced a `nodejs24.x` Lambda containing the auth router and `openid-client`; no `.env` files were bundled in the isolated build.
- Official Vercel `@vercel/static-build` builder: successfully built the frontend and emitted `index.html`, `sw.js` and assets at the corrected root mount. Vercel routing utilities accepted all three configuration files.
- Chromium/Playwright: reproduced the old worker and double-API failure, upgraded the installed worker to the hotfix, verified same-origin JSON 401 and enabled login UI, passed API callback/query through the frontend proxy to Express, verified API navigations avoid cached HTML, and retained offline SPA navigation. This harness uses fixture auth/storage and a local proxy; it does not constitute a real production Google login.
- `git diff --check`: passed.

The exact local builder/browser harnesses are in ignored `.local/vercel-build/verify.cjs` and `.local/qa/oauth-hotfix.cjs`. Their tooling is installed only under ignored `.local/`; application dependencies and lockfiles were not changed.

## After approval and deployment

Configure the existing projects before deploying the hotfix revision. Verify the backend function first, then the canonical frontend. From a signed-out browser/client:

```powershell
curl.exe -i https://velocity-tours.vercel.app/api/health
curl.exe -i https://velocitytours.vercel.app/api/health
curl.exe -i https://velocitytours.vercel.app/api/auth/session
curl.exe -i https://velocitytours.vercel.app/api/auth/google/callback
curl.exe -i https://velocity-tours.vercel.app/server.js
```

Expected: health **200 JSON** with connected database/configured authentication; session **401 JSON** with `AUTH_REQUIRED` and `Cache-Control: no-store`; callback without a transaction **303** to `https://velocitytours.vercel.app/login?error=session_expired`; `/server.js` **404 JSON**, with no source download. Google start should return **303** with `redirect_uri=https://velocitytours.vercel.app/api/auth/google/callback` (URL-encoded within Google's authorization URL), and set the secure transaction cookie. Do not publish complete authorization URLs/cookie values in logs or screenshots.

Reopen/reload existing app tabs so the auto-updating worker activates; the local browser test verified this upgrade. If a particular browser still has the old worker, use DevTools → Application → Service Workers → Update, then reload. As a recovery step, unregister only this site's old worker and clear only its Cache Storage entries, leaving cookies and other site data intact. Clearing caches cannot repair the static backend and is not the primary fix.

Finally perform a real approved-account Google login, refresh/new-tab persistence, logout, and a rejected non-allowlisted login through the canonical frontend. Check existing business screens with read-only operations. Production Google Cloud credentials, MongoDB connectivity, real ingress cookie forwarding and these live account scenarios remain to be verified after deployment; no claim of production recovery is made before that check.

References: [Vercel Express deployment](https://vercel.com/docs/frameworks/backend/express), [Vercel external rewrites and caching](https://vercel.com/docs/routing/rewrites), [Vite PWA Workbox configuration](https://vite-pwa-org.netlify.app/workbox/generate-sw).
