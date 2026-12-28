# Velocity Tours implementation review

28 December 2026. All changes remain local; no commit, push or production deployment was performed.

## Delivered

- Refined the approved UI, retaining navigation, routes, operational composition and accounting workflows. Brighter `#f1f5fa` workspace, softer shadows, 1440px desktop workspace, tighter balance cards, integrated monthly summary, refined tables and contextual menus. System SF/Inter typography and tabular financial numerals remain shared across pages.
- Retained the floating five-item pill. Accounts/Create/account menus keep keyboard navigation, focus restoration, Escape and click-outside dismissal. Select blue icons use secondary fills. No dashboard section, decorative chart or sidebar was added.
- Added a minimal login page: branding, welcome, official Google action and errors. Official Google artwork and OFL Google Sans apply to the button only. No proprietary Apple fonts were added. Asset provenance is in `client/public/GOOGLE_BRANDING.md`.
- Removed the assistant entry point, chat/drawer, fetch/stream client, report prompts/custom events, API routes, NVIDIA service/prompt and Conversation model. Preserved deterministic report summaries and all historical database collections, including conversations. There were no dedicated provider SDK dependencies to remove.
- Replaced incomplete Google/JWT and development-access authentication with server-side Google code flow, `openid-client` state/PKCE/nonce and ID-token signature/issuer/audience/expiry checks. Sessions use `express-session` + `connect-mongo`; CSRF uses `csrf-sync`. No OAuth protocol or cryptographic primitive was hand implemented.
- Enforced exact server email allowlists, verified email and existing-account association. Subject/email conflicts stop linking; explicit environment mappings preserve legacy IDs and roles. No public registration or unauthorized user creation. The server-only `ALLOWED_GOOGLE_EMAILS` list contains exactly the three owner-approved accounts locally; newly verified authorized identities are provisioned as staff in the same shared workspace. Existing roles and IDs remain unchanged.
- Replaced browser credential storage with first-party HttpOnly session cookies. Business requests use a shared credentialed fetch wrapper, memory-only CSRF tokens and expiration/denial handling. Logout invalidates the server session; backend requests reload the current user and role.
- Added a same-origin Vercel proxy for the verified existing split frontend/API domains. Kept hosting and MongoDB in place. Changed the existing cleanup action from GET to POST so cookie-based authentication can protect it with CSRF.
- Removed unused `cookie-parser`, `google-auth-library`, `jsonwebtoken`, `nodemailer` and `@react-oauth/google`. Retained the sign-in rate limiter. Patched vulnerable dependency resolutions without downgrading ExcelJS; workbook export was checked afterward.

## Verification

| Check | Result | Scope / evidence |
| --- | --- | --- |
| Backend authentication + workflow tests | **18 passed** | `npm test --prefix server`; isolated provider, signed fixture ID tokens, in-memory session/user data and mocked business writes |
| Authorized login | Pass in simulated-provider tests | Original user ID/role/email preserved, session ID rotated; not a real Google login |
| Unauthorized/unverified account | Pass in simulated-provider tests | No account creation or linking writes |
| State, nonce, PKCE, issuer, audience, token expiry, signature | Pass | Invalid responses rejected through the actual OpenID library |
| Persistence / reload / app-instance restart | Pass with shared test store | Session read repeatedly and through another app instance; real Mongo store persistence/revocation and TTL index also passed with a disposable session. Production cookie forwarding still requires real login |
| Logout, session expiry, allowlist removal, identity changes | Pass | Old cookie denied; absolute expiration checked before TTL cleanup |
| Protected APIs / CSRF / CORS / admin roles | Pass | No-cookie and obsolete bearer/dev headers rejected; unsafe mutations require CSRF + exact Origin |
| Booking / payment / expenses / GST / ledger writes | Pass with isolated model fixtures | Actual route handlers and auth/CSRF middleware; no real database writes |
| Real business reads | Pass | Actual booking/payment, customer/vendor ledger, expense, cash, GST and report pages through an isolated read-only review harness |
| Browser review | **59 checks passed** | Main pages at 1440, 1920, 390 and 320px, detail pages, Create paths, five empty-submit validations, menus, report tabs, dark theme, protected-route redirect and login errors |
| Menu contrast / keyboard / dismissal | Pass | Final focused text white on `#0067d7`; Arrow keys, Escape, focus return and click outside checked |
| Excel export | Pass | Downloaded and reopened real-data Reports workbook with ExcelJS; **8 sheets** |
| Google button / responsive login | Pass | Official asset loads; login checked at 1440, 390 and 320px; missing configuration disables sign-in visibly |
| Alignment measurement | Pass | Overview: 0 findings across 20 elements / 10 pairs; login: 0 across 9 elements / 7 pairs |
| Application JavaScript errors | None in business browser review | `errors: []` |
| Business mutation requests during live-data browser review | None | `mutations: []`; harness independently blocks non-GET and Google-linking endpoints |
| Database preservation | Pass | Before/after document fingerprints identical for users, bookings, expenses, vendors, cashentries and conversations |
| ESLint | Pass | `npm run lint --prefix client` |
| Production/PWA build | Pass | `npm run build --prefix client` |
| Dependency audits | **0 known vulnerabilities** | Both `npm audit --prefix server` and `npm audit --prefix client` |
| Assistant runtime removal | Pass | Source/build scan found no launcher, provider URL, Nemotron integration or report assistant event; removed endpoints tested as 404 |
| Git whitespace check | Pass | `git diff --check`; only Windows LF/CRLF notices |

The PWA build retains the existing large, lazily loaded ExcelJS chunk warning. Rollup also reports third-party Zod comment annotations, which it removes during bundling. These warnings did not fail the build. Backend tests never open MongoDB. The separate live-data browser review used a temporary in-memory fixture session only in the ignored test harness; it is not a runtime bypass or a real Google test.

Local evidence (ignored; contains private business screenshots and workbook data, so do not publish):

- `.local/review-final/results.json`
- `.local/review-final/overview-1440.png`, `overview-390.png`
- `.local/review-final/login-final-1440.png`, `login-final-390.png`, `login-final-320.png`
- `.local/review-final/` contains menu/form/route screenshots and the downloaded workbook.

## Database and ownership audit

Read-only inspection found one user/admin already linked to Google, zero duplicate normalized emails, and no missing email. Existing roles and IDs remain unchanged. No migration, seeding, historical-record deletion or collection removal occurred. Google association only sets `googleId` on a uniquely identified existing user during a successful real login; the owner must explicitly resolve conflicts or legacy email mismatches.

The business models remain those supplied at task start. In particular, the pre-existing uncommitted Expense schema work was preserved, not introduced by this authentication task. No financial helper was changed as part of this task.

## Remaining gates

1. Configure the actual Web OAuth client secret. The client ID and exact three-entry `ALLOWED_GOOGLE_EMAILS` list are present locally; the secret is still missing. One existing linked admin is preserved, and new approved identities receive staff roles after real verification. Ambiguous legacy mappings require owner review.
2. Run a real authorized and unauthorized Google login locally. Simulated-provider tests are not evidence that the real credentials, Cloud consent screen or registered redirect works.
3. Confirm existing Vercel project roots/production branches and apply production environment variables. Public endpoints verified the frontend/API domains, but authenticated dashboard configuration is unavailable from this checkout.
4. Deploy both existing projects at the same revision, then verify real Google login, Mongo session persistence and callback/cookie forwarding through the production frontend proxy. The live frontend currently lacks the new proxy; it cannot be tested there until deployment.

The replacement has not been pushed, so existing production authentication has not been disabled by this task. The local review app remains running at `http://localhost:5173/login`; the API is on `http://127.0.0.1:5000`. It reports missing auth configuration and denies business access until the required settings are supplied. The backend uses the existing ignored process-only Atlas DNS helper; no Windows network setting or production resolver was changed.

Exact Cloud URLs, environment values, Git commands, coordinated deployment steps and rollback are in [DEPLOYMENT.md](DEPLOYMENT.md).

## Resume verification

The working tree and completed UI/AI/session work were preserved. The allowlist variable is now exactly `ALLOWED_GOOGLE_EMAILS`, with the three supplied accounts configured only in ignored local environment configuration. Tests cover all three normalized fixture identities sharing the same business records, existing admin preservation, new staff restrictions, repeat-login deduplication and rejection of partial, alias and domain-suffix matches before user queries. The unauthorized screen uses the owner's exact message and provides the Google action with account selection (`prompt=select_account`). Google Sans is declared as a button-only design token and the reviewed sidecar is synchronized; no global font suppression was added.

Resume results: all **18** backend tests passed; **5 focused browser checks** passed with zero JavaScript errors; client ESLint and production/PWA build passed; both dependency audits still report zero vulnerabilities. The live MongoDB session store successfully persisted and restored a disposable session, then revoked it; its TTL index exists, the disposable record was removed, and before/after fingerprints confirm users and all business/historical collections were unchanged. The new `auth_sessions` collection contains no application identity created by these checks. Evidence: `.local/review-final/resume-access-results.json` and `.local/review-final/session-store-readiness.json`.

## Real local Google sign-in verification

The owner supplied a new Web OAuth client ID and secret in ignored `server/.env`. A duplicate blank `GOOGLE_CLIENT_SECRET` assignment was overriding the populated entry; only that blank duplicate was removed, without displaying credentials. Both local servers were restarted. Required configuration and Google discovery passed; the generated request uses the configured localhost callback, authorization code flow, S256 PKCE, state, nonce and explicit account selection.

A real Google sign-in then created an approved, unexpired session matching the original existing admin identity. The owner refreshed the signed-in workspace and opened Bookings, confirming the session persisted and existing records loaded. Server-side checks confirmed HttpOnly, SameSite=Lax, a 12-hour lifetime and a session CSRF token; Secure=false is the expected setting for local HTTP. Provider access/ID/refresh tokens are not retained in the application session. Anonymous protected APIs return 401 with no-store, and an untrusted Origin returns 403. Business and conversation document fingerprints before/after sign-in were identical, and the existing user count remained one.

This verifies one approved account locally. The two other approved accounts, real unauthorized-account rejection, interactive logout/expiration and the production callback/cookie topology remain outside this manual check; isolated automated coverage for those behaviors remains as recorded above. The current signed-in session was left active. No application source, business records, Git commit, push or deployment was changed during the manual sign-in check. Earlier missing-credential and real-login blockers above describe the historical pre-credential state; the local client-secret blocker is now resolved.
