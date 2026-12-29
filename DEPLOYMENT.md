# Google-only authentication rollout

> **Current production investigation, 28 December 2026, 23:15 IST:** the two existing projects have successful deployments of `336cbb5`. Frontend API rewrites now reach Express; authentication endpoints return 503 `AUTH_NOT_CONFIGURED`, and requests carrying the canonical frontend Origin return 403. See [PRODUCTION_AUTH_INVESTIGATION.md](PRODUCTION_AUTH_INVESTIGATION.md) for live evidence, exact environment requirements, and the access blocker. The earlier rollout/hotfix notes below describe historical states. This investigation has changed no deployment configuration and has pushed or deployed nothing.

Implementation and read-only verification completed on 28 December 2026. **Real local Google sign-in and refresh persistence have now been verified for one approved existing admin account. Production OAuth and the remaining account scenarios still require verification. Do not push until the production configuration and rollout gates below are satisfied.** Nothing has been pushed or deployed by this task.

## Verified infrastructure

| Item | Repository / network evidence |
| --- | --- |
| Frontend | React 19, Vite 7, React Router, HeroUI/React Aria; `client/` |
| API | Express 5 / CommonJS, Mongoose 9; `server/server.js` |
| Database | Existing MongoDB Atlas database; original business collections retained |
| Frontend domain | `https://velocitytours.vercel.app` (confirmed by the owner, repository homepage and live HTTP response) |
| Existing backend domain | `https://velocity-tours.vercel.app` (extracted from the deployed frontend bundle; `/api/bookings` returns 401 without authentication) |
| Additional frontend alias | `https://velocity-tours-fsjn.vercel.app` redirects to the canonical frontend |
| Git remote | `https://github.com/bhavayvasudev/velocity-tours.git` |
| Branch | Local `main` tracks `origin/main`; GitHub/Vercel deployment history inspected |
| Vercel configurations | Root `vercel.json` builds API + frontend; `client/vercel.json` supports the existing separate frontend deployment with a same-origin API proxy |

GitHub has Vercel deployment entries for both `velocity-tours` and `velocity-tours-fsjn`, including failures on the latter. There is no local `.vercel/project.json` or dashboard access. Confirm which existing project owns each domain, its Root Directory and its Production Branch before rollout; do not create replacement projects. Public responses and repository configuration cannot prove dashboard settings.

The frontend project built from `client/` must use `client/vercel.json`. It forwards `/api/*` to the existing backend and serves the SPA for app routes. If the frontend project builds from repository root, the existing root configuration serves both API and client instead. Preserve its current root and confirm `/api/auth/session` reaches the new Express deployment through the canonical frontend domain after deployment.

Keep `VITE_API_URL` blank. The callback and business requests use the browser's frontend origin; Vercel forwards them to the existing backend. The session cookie has no Domain attribute and is first-party to the frontend. Production uses HTTPS, `__Host-velocity.sid`, Secure, HttpOnly, Path=/, SameSite=Lax. The top-level Google callback can carry a Lax cookie. Vercel ingress is trusted for one proxy hop; application redirects use configured origins, never incoming Host headers.

## 1. Google Cloud

Use the existing Google Cloud project, or create a no-cost OAuth project if none is available. In Google Auth Platform configure Branding, Audience, Data Access and a **Web application** OAuth client. Reuse the existing client ID if it belongs to that web client and you can obtain its secret. The current local client ID alone is insufficient for the code exchange.

Authorized redirect URIs for this implementation, exactly:

```text
http://localhost:5173/api/auth/google/callback
https://velocitytours.vercel.app/api/auth/google/callback
```

No Authorized JavaScript Origins are required: this is a server authorization-code redirect flow, without the Google browser SDK. If maintaining JavaScript origins on the existing client for other uses, the application origins are `http://localhost:5173` and `https://velocitytours.vercel.app`; do not add callback paths to that field. Do not register the API's backend hostname as this application's callback: the cookie transaction lives on the frontend proxy origin. Use `localhost`, consistently, during development.

For configuring or rotating the OAuth credential (the local secret is now supplied and one real login has passed): open Google Cloud Console → Google Auth Platform → Clients → the existing Web application client matching `GOOGLE_CLIENT_ID`. Copy its client secret from your securely saved credential download, or add/reset a secret if it is unavailable. Preserve any secret still needed by the current production deployment until rollout/rollback is complete. Put the secret directly into `GOOGLE_CLIENT_SECRET` in ignored `server/.env`; do not paste it into source or commit it. Restart the local backend, then open `http://localhost:5173/login`. Add the same secret to the existing backend Vercel project's Production environment before deploying.

Consent configuration:

- Name: Velocity Tours; select your actual support and developer contact emails.
- Request only `openid`, `email`, `profile`. No Gmail, Drive, billing or offline-access scopes.
- Choose Internal only if every account belongs to the same eligible Google Workspace organization. Otherwise choose External.
- For External/Testing, explicitly add every intended Google account as a test user in Google Cloud **and** add it to the backend allowlist. Google's audience setting is separate from application authorization. Move to Production when ready for the intended audience; follow any branding/verification requirements shown by Google.
- Use the existing canonical frontend as the app homepage where requested. Do not claim ownership of the shared `vercel.app` domain or invent privacy-policy URLs. Resolve any domain/brand verification requirement in the existing Cloud project before launch.

Reference: [Google OpenID Connect](https://developers.google.com/identity/openid-connect/openid-connect), [web-server OAuth](https://developers.google.com/identity/protocols/oauth2/web-server), [Google sign-in branding](https://developers.google.com/identity/branding-guidelines).

## 2. Environment variables

Configure these in **the existing backend Vercel project's Settings → Environment Variables → Production**, and in `server/.env` for local verification. Preview environments need their own explicit, registered canonical origins; do not allow arbitrary preview domains or wildcard CORS.

| Name | Local value | Production value |
| --- | --- | --- |
| `MONGO_URI` | Preserve existing URI | Preserve existing URI |
| `NODE_ENV` | `development` | `production` |
| `APP_ORIGIN` | `http://localhost:5173` | `https://velocitytours.vercel.app` |
| `API_ORIGIN` | `http://localhost:5173` | `https://velocitytours.vercel.app` |
| `GOOGLE_CLIENT_ID` | Your Web OAuth client ID | Your Web OAuth client ID |
| `GOOGLE_CLIENT_SECRET` | Secret from that OAuth client | Secret from that OAuth client; server only |
| `SESSION_SECRET` | Random secret, at least 32 characters | Independently generated random secret, at least 32 characters |
| `ALLOWED_GOOGLE_EMAILS` | Exact three-account list supplied by the owner (configured in ignored `server/.env`) | Copy that same exact three-entry list to the backend project; no wildcards or extra accounts |
| `AUTH_GOOGLE_USER_MAP` | `{}` or explicit JSON email → existing user ID | `{}` or owner-reviewed JSON mapping |
| `SESSION_MAX_AGE_HOURS` | `12` by default | `12` by default; range 1–168 |
| `SESSION_COOKIE_SAMESITE` | `lax` | `lax` with the supplied proxy |

`API_ORIGIN` means the browser-facing API origin, **not** the upstream proxy destination. Both are the frontend origin in the supplied deployment. In the existing frontend Vercel project's environment settings, remove or blank `VITE_API_URL`; a stale backend URL would bypass the first-party proxy. No Google secret or session secret is sent to Vite.

Generate a secret locally and paste it directly into the backend environment settings:

```powershell
node -e "console.log(require('node:crypto').randomBytes(48).toString('base64url'))"
```

The application fails closed when a required setting is missing or invalid. Allowlist entries are exact normalized emails, not domains or patterns. Every protected request checks the allowlist and reloads the original user/role. Removing an email revokes its access on the next request; logout destroys the stored session. Rotating `SESSION_SECRET` invalidates all cookies. Server sessions have an absolute expiry, independent of MongoDB TTL cleanup.

The hotfix enforces same-origin frontend requests and ignores the retired `VITE_API_URL`; delete that setting from the frontend project. Use the supplied proxy and canonical frontend callback. Keep production `APP_ORIGIN` and `API_ORIGIN` set to `https://velocitytours.vercel.app`, with `SESSION_COOKIE_SAMESITE=lax`. CORS still accepts only the configured origins, and frontend requests include credentials and CSRF headers.

## 3. Existing users and multiple Google accounts

The read-only local audit found **one user, one admin, already linked to Google**, no duplicate normalized emails, and no missing emails. User documents and business records were not changed. Bookings are identified by their existing IDs; expenses reference bookings/vendors; customers derive from booking names; cash records keep their existing shape. Business records have workspace-wide access with existing role checks, rather than per-user ownership fields. This change does not add a tenant partition or rewrite ownership.

For each of the three allowlisted Google accounts:

1. Existing identities are resolved by matching Google `sub` or a single exact normalized email. Google subject IDs remain the durable identity. There is no automatic promotion: an existing account keeps its role, and a new allowlisted identity defaults to staff.
2. If a legacy email differs, set `AUTH_GOOGLE_USER_MAP` to explicitly map the authorized Google email to that existing MongoDB user `_id`. The existing name/email/role/ID remain intact. A subject conflict or a second matching user stops linking. Never map another Google identity to the already-linked admin to share its role.
3. A newly verified allowlisted identity with no existing account is provisioned with `role: "staff"` only. Provisioning happens only after server-side Google verification and exact allowlist approval, and only when no unresolved unlinked legacy user exists. Conflicts stop for owner review. Repeat sign-ins reuse the same identity; there is no public registration and unauthorized identities cannot create users. The existing admin ID and role remain unchanged.
4. First association using a non-Gmail/non-Workspace email requires the explicit mapping even when its text matches an existing email, because Google may not be authoritative for third-party mailbox ownership.

Do not guess mappings from the sole admin or `ADMIN_BOOTSTRAP_EMAIL`. Empty allowlist denies everyone. The three approved Google emails are configured locally via `ALLOWED_GOOGLE_EMAILS`; no address is hardcoded in application source. Each identity keeps a separate user/role while reading the same existing bookings, expenses, cash and ledgers. No business workspace, financial records or ownership references are duplicated. No actual account provisioning or migration has occurred because real Google credentials are still unavailable.

## 4. Local verification and build

```powershell
Set-Location D:\velocity-tracker
npm ci --prefix server
npm ci --prefix client
npm test --prefix server
npm run lint --prefix client
npm run build --prefix client
npm audit --prefix server
npm audit --prefix client
```

Start both development servers as described in README. Configure local Cloud redirect, credentials and allowlist first. If this Windows resolver still fails Atlas SRV lookups, the existing ignored process-only helper can be used:

```powershell
node --require ./.local/local-dns.cjs server/server.js
# Separate terminal:
npm run dev --prefix client
```

Open `http://localhost:5173/login`. Test with real authorized credentials, refresh, a new tab, expiration, sign out, then a non-allowlisted Google account. Test expired/cancelled sign-in and direct unauthenticated API access. Use read-only business checks and exports against real data; use isolated fixtures for write tests. Do not submit real booking/payment/expense changes to test authentication.

Automated coverage is documented in [IMPLEMENTATION_REVIEW.md](IMPLEMENTATION_REVIEW.md). Simulated-provider tests do not replace this real Google test. Browser review used an isolated in-memory fixture session and the actual business read routes, blocked mutations, and verified database fingerprints before/after. That fixture session is not shipped or available in the running app.

## 5. Commit and deploy only after real login passes

Both existing Vercel projects may auto-deploy on a `main` push. Set all production variables **before** pushing; do not click Redeploy on old code merely to activate them. Record each domain's current successful deployment for rollback. Confirm both projects use `main`, their current roots, and that both will deploy the same revision. Schedule a short coordinated rollout window; the old frontend/bearer flow and new backend/session flow are not compatible during a mixed deployment. Keep the current production deployments serving users until the replacement is configured and locally verified.

There is extensive approved UI work already in this working tree. Review the staged diff before committing. These commands target the actual checked-out deployment branch; they have **not** been run:

```powershell
Set-Location D:\velocity-tracker
git branch --show-current
git fetch origin
git status --short
git diff --check
git add -- .gitignore README.md DEPLOYMENT.md IMPLEMENTATION_REVIEW.md PRODUCT.md DESIGN.md UI_REDESIGN_REVIEW.md .impeccable/design.json .impeccable/surfaces/workspace.md vercel.json client server
git diff --cached --check
git diff --cached --stat
git diff --cached
git commit -m "feat: refine workspace and secure Google-only access"
git push origin main
```

Expected branch output: `main`. If `origin/main` advanced, integrate it locally, resolve conflicts and rerun checks before pushing; do not force-push. Never stage `.local/` or any `.env` file. Monitor the builds for **both** existing Vercel projects and wait for both to serve the matching revision before reopening the workspace. No hosting or database migration is required.

## 6. Post-deployment checks

At `https://velocitytours.vercel.app`:

- `/api/health` returns 200 with connected database and configured authentication.
- `/api/auth/session` without a cookie returns 401 JSON, not an SPA, 404 or a cached response.
- Continue with Google uses the exact registered frontend callback above. An allowlisted, associated account reaches its original records and role; a non-allowlisted account receives the access-denied screen and cannot read any API.
- Confirm the host-only `__Host-velocity.sid` cookie is Secure, HttpOnly, SameSite=Lax, Path=/ and survives refresh. No session credential appears in localStorage or API JSON.
- Check bookings, payments, both ledgers, expenses, cash, GST, reports, exports and phone layouts without saving real records.
- Confirm missing CSRF headers cannot mutate APIs, expired sessions are denied, logout invalidates the old cookie, and assistant URLs return 404.
- Check backend logs for configuration/storage errors without logging authorization codes, tokens or credentials. The MongoDB principal must permit the new `auth_sessions` collection and its TTL index; no business index rebuild is performed.

Only a successful real login through the deployed proxy verifies Google Cloud configuration, cookie forwarding and Vercel integration. Existing legacy sessions will need to sign in again.

## 7. Rollback

If authentication fails, restore **both** recorded successful Vercel deployments using each existing project's deployment rollback/promotion controls. Restore the prior frontend build-time `VITE_API_URL` and old backend secrets if the old deployment requires them. Retain legacy production variables during the rollout window so rollback remains possible. New Google/session variables can remain unused by old code.

Reconcile Git after restoring service. If the only commit added to `main` is the feature commit above, the exact Git rollback is:

```powershell
git switch main
git pull --ff-only origin main
git log -1 --oneline
# Verify HEAD is the feature commit above before the following command.
git revert --no-edit HEAD
git push origin main
```

If other commits have landed, revert the actual feature SHA from `git log`, not an unrelated HEAD. Never reset/force-push the shared branch. No database rollback is needed: no business data was migrated, legacy password hashes were retained, and first Google associations only set `googleId` on the original user. Do not delete the historical `conversations` collection or `auth_sessions` during rollback.

## Obsolete production variables: remove manually after the rollback window

Unused provider configuration: `NVIDIA_API_KEY`, `AI_MODEL`, `AI_BASE_URL`, `EMBEDDING_PROVIDER`, `NVIDIA_EMBEDDING_MODEL`. No AI provider SDK was installed; the removed integration used native fetch. Delete any other assistant-only provider variables only after checking other apps do not use them. Revoke the unused provider key in its provider console if it is dedicated to this app.

Retired auth/dev configuration: `AUTH_ALLOWED_EMAILS` (replaced by `ALLOWED_GOOGLE_EMAILS`), `JWT_SECRET`, `JWT_REFRESH_SECRET`, `ADMIN_BOOTSTRAP_EMAIL`, `DEV_AUTH_BYPASS`, `DEV_USER_ID`, `CLIENT_ORIGIN`, `VITE_DEV_AUTH_BYPASS`, `VITE_GOOGLE_CLIENT_ID`. Keep the server's `GOOGLE_CLIENT_ID`, MongoDB settings and new session configuration. Leave `VITE_API_URL` blank. `cookie-parser`, `google-auth-library`, `jsonwebtoken`, `nodemailer` and `@react-oauth/google` were unused after the new flow and removed. `express-rate-limit` remains for Google sign-in attempts.

Local obsolete variables were removed without printing their values. The pre-change local configuration backup remains only in ignored `.local/`; do not commit or publish it.
