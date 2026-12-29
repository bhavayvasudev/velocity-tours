# Dashboard LCP audit and verification

The authenticated landing route is `/app` (`Overview`), as defined in `client/src/App.jsx` and the default Google callback return path. `/` redirects through `/app` to `/login` for anonymous visitors. The old marketing hero is not routed.

The local production build now meets the <2,000 ms budget for **actual authenticated financial content**, and for both public entry and direct login. Production verification is pending the owner's manual deployment: the available deployed browser had no authorized session and redirected to `/login`. No production authentication settings, OAuth credentials, callback URLs, database records or deployments were changed. Nothing was committed or pushed. No dependencies or paid services were added.

## 1. Identify the actual LCP element

Chrome's `largest-contentful-paint` observer reports this element on desktop and mobile:

```html
<p class="balance-value">₹1,08,00,500</p>
```

Its selector is `.customer-balance .balance-value`, in `client/src/components/DashboardHome.jsx`. The value above belongs exclusively to the disposable test database. LCP's `url` is empty and `loadTime` is zero: this is text, not the loading logo, a hero image, or a skeleton. The login LCP is `.login-content h1` (`Welcome back.`).

The benchmark separately observes the four financial summary values, waits two animation frames, and checks customer outstanding, vendor outstanding, monthly revenue, monthly accounting profit and cash against the authenticated APIs. A fast loader or heading cannot satisfy the dashboard budget.

## 2. Audit the four sub-parts

| LCP part | Finding for the actual balance text | Change |
| --- | --- | --- |
| TTFB / server | Static Vite HTML; no SSR or database work before HTML. Representative local HTML TTFB was 41.7 ms before and 41.8 ms after. The overview already runs booking and expense aggregations in parallel. API latency still delays client rendering. | Keep private API responses `no-store` and retain all authorization. Start session verification from HTML instead of waiting for React. No shared or edge caching of financial data. |
| Resource load delay | Text has no image resource, so its formal image-load delay is zero. Its dependencies were discovered late: session → layout/UI → dashboard → data. In the representative baseline, the dashboard graph began around 2,267 ms and its overview request around 2,594 ms. Inter was discovered only after JS mounted a loader. | Generate route-specific module hints from the production bundle before render-blocking stylesheets. Resolve layout and overview modules together before mounting. Preload the identical Inter WOFF2 font from HTML. Begin financial GETs only after the existing session endpoint succeeds. |
| Resource load duration | Formal text-LCP image duration is zero. The startup React bundle is ~75 KB gzip, the interaction bundle ~74.5 KB gzip, CSS was 31.5 KB gzip, and the Inter font is 49.1 KB. Repeated 35.3 KB PNG logo transfers competed for bandwidth. | Move the interaction bundle out of the financial render dependency graph. CSS is now 26.6 KB gzip after restricting the English-only Google sign-in font to Latin. Lossless WebP reduces the logo to 20.7 KB and Google mark to 18.5 KB, with original display dimensions and identical pixels. |
| Element render delay | The representative original text LCP was 2,980 ms: 41.7 ms TTFB plus 2,938.3 ms render delay. That delay includes dependency downloads, API waterfalls, nested `React.lazy` commits, mounting a loader despite already available data, and interaction widgets. No synchronous third-party SDK or hero animation is on this route. Fonts already used `font-display: swap`, so FOIT was not the main issue. | Initialize financial and GST state from decoded, verified, fresh private responses. Cash loads independently. Native controls keep the same CSS and functionality while the existing interaction components load. The representative final render delay is 1,706.2 ms, with 1,748 ms LCP. |

For this text LCP, formal breakdown values are TTFB + zero resource delay + zero resource duration + element render delay. CSS, fonts, JavaScript and API requests explain that render delay; they must not be mislabeled as a hero-image download.

## 3. Ranked high-impact fixes

These are overlapping engineering estimates, not independently measured additive savings. The initial estimates were refined during implementation; the combined before/after measurements below are the evidence.

1. **Remove nested module discovery and interaction rendering from the critical path** — estimated **600–900 ms**. Build-generated module hints, parallel layout/overview resolution, and progressive button/dropdown enhancement. The financial page can render while the interaction bundle is deliberately blocked.
2. **Start verified financial reads early and use them in the first dashboard frame** — estimated **300–600 ms**. Reuse the ordinary session endpoint and credentialed APIs, deduplicate responses through the existing account-scoped 15-second memory cache, initialize real balances/GST immediately, and avoid waiting on the separate cash request during later loads.
3. **Remove competing critical font/image work** — estimated **100–250 ms**. Preload the actual Inter font, ship only the Google font subset used by the sign-in button, and use lossless smaller logos. Fixed dimensions preserve layout.

The decoded JSON uses the same bounded cache, TTL and generation checks as the original responses. Edits, account changes, expiration and sign-out invalidate it. A response whose JSON finishes decoding after invalidation cannot refill the cache. The temporary HTML bootstrap is consumed once and discarded if more than 15 seconds old. No session tokens or financial snapshots enter persistent browser storage or service-worker caches.

## 4. Measurements and verification

Three cold browser contexts per row. Local Chrome, production Vite build, gzip for text, 40 ms network latency, 1.6 Mbps download, 4× CPU slowdown, HTTP cache disabled and service workers blocked. Desktop is 1440×1000; mobile is 390×844. The disposable MongoDB replica set has 1,000 bookings, 2,000 expenses and 1,000 cash entries.

The fixture obtains its session through the normal OAuth begin/callback handlers using a signed simulated Google OIDC provider, including PKCE, state, nonce, signature verification, allowlist/account checks and session rotation. The normal authorization middleware protects every financial request. It neither uses real Google credentials nor adds a production bypass. Fixture startup/database connection and the Google sign-in exchange are outside the navigation timing. These are local lab results, not production field percentiles or production cold-start measurements.

| Route / viewport | Before median LCP | After median LCP | After range | Latest financial-content paint |
| --- | ---: | ---: | ---: | ---: |
| `/app` desktop | 2,896 ms | **1,748 ms** | 1,644–1,784 ms | 1,797 ms |
| `/app` mobile | 2,948 ms | **1,736 ms** | 1,664–1,756 ms | 1,792 ms |
| `/` → `/login`, desktop | 1,128 ms | **1,244 ms** | 1,224–1,244 ms | n/a |
| `/` → `/login`, mobile | 1,052 ms | **1,260 ms** | 1,236–1,328 ms | n/a |
| `/login` directly, desktop | not separately captured | **1,292 ms** | 1,272–1,348 ms | n/a |
| `/login` directly, mobile | not separately captured | **1,208 ms** | 1,160–1,220 ms | n/a |

Dashboard median savings are **1,148 ms desktop** and **1,212 ms mobile**. All six dashboard LCPs and all six actual financial-content observations are under two seconds. Font preloading increases public-entry medians by 116/208 ms; both remain comfortably under the requested budget, with smaller font-swap shifts.

Dashboard CLS is **0** in every measured sample. Login CLS is at most **0.000053**, below the original measurements. Stable before/after screenshots have **zero differing pixels** at the comparison threshold in all eight combinations of route, viewport and theme. Both builds were captured with the theme set before navigation, fonts loaded, and transitions settled. The baseline build came from the pre-existing Git index, including the owner's staged changes; the working tree and index were not reset. Screenshot dimensions also match exactly.

Validation completed:

- Production build and ESLint pass. The build still reports existing noncritical large chart/Excel chunks and dependency annotation warnings.
- All **28 client tests** and **82 server tests** pass, including financial calculations, authorization, CSRF, cache expiry/account separation and late-response invalidation.
- The browser regression check confirms real balances render while the interaction bundle is blocked, an early menu click is retained, header/control/financial dimensions do not change when enhanced, Create opens, sorting and navigation work, normal logout revokes API access, and rejected anonymous sessions start no financial prefetches.
- The benchmark checks all five displayed financial values against the real fixture APIs. There are no page errors or horizontal overflows.

Evidence: [summary.json](summary.json), [before.json](before.json), [after.json](after.json), [login-direct.json](login-direct.json), [ui-checks.json](ui-checks.json), [visual-comparison.json](visual-comparison.json), and the before/after PNGs in this folder.

### Repeat locally

Run from the repository root. This machine already has the following free browser tooling and MongoDB test binary; adjust those two paths on another machine. No real database or OAuth credentials are needed.

```powershell
$pw = 'C:/Users/bhava/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'
$env:MONGOMS_SYSTEM_BINARY = 'D:/velocity-tracker/server/node_modules/.cache/mongodb-memory-server/mongod-x64-win32-7.0.24.exe'
npm run build --prefix client
node server/scripts/measure-lcp.cjs performance/lcp/recheck.json $pw --no-screenshots --assert-budget
node server/scripts/measure-lcp.cjs performance/lcp/recheck-login.json $pw --login-only --no-screenshots --assert-budget
node server/scripts/verify-lcp-ui.cjs $pw
npm run lint --prefix client
npm test --prefix client
npm test --prefix server
```

The budget command exits nonzero if any LCP is >=2,000 ms, any dashboard financial-content observation is >=2,000 ms, CLS exceeds 0.01, any financial assertion fails, or the page has an uncaught error/overflow. Do not run CPU-heavy builds or tests alongside the timing benchmark. Ports 4175 and 4176 are used only by the isolated scripts and are closed afterward.

### Verify production after manual deployment

1. Sign in normally at `https://velocitytours.vercel.app` with an allowlisted Google account and confirm arrival at `/app`. Preserve the authenticated cookie.
2. Open Chrome DevTools. Disable HTTP cache; enable service-worker network bypass for a cold-network comparison. Set a custom 1.6 Mbps download / 40 ms latency profile and 4× CPU slowdown. Test both viewports above.
3. Record a **Performance → reload** trace. Wait for financial and cash values to settle without clicking or scrolling. Select the LCP marker and confirm the actual financial text is its candidate, LCP is <2,000 ms, and CLS is zero. Inspect the filmstrip to confirm real balances/revenue/profit are visible before two seconds.
4. Repeat three times per viewport. Separately test `/login` and anonymous `/`. Use the Network waterfall to confirm session verification starts early, financial reads follow successful authorization, and the interaction bundle does not gate balances.
5. Also test the normal service-worker path after update, navigation, menus and sign-out. Record production results separately. If the API or a cold function is slower than the local fixture, inspect those timings before claiming production success.

For a quick check after loading a page, DevTools Console can read the buffered LCP entry:

```js
new PerformanceObserver(list => {
  const entry = list.getEntries().at(-1);
  console.log({ lcpMs: entry.startTime, element: entry.element, url: entry.url });
}).observe({ type: 'largest-contentful-paint', buffered: true });
```

This console check does not replace the financial-content/CLS checks or repeated cold traces.
