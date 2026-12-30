# Navigation, loader and Lighthouse verification

Implemented locally against baseline **f111d0fa2171eafcd9550ab15760ca007352a9a5**. No commit, push or deployment by this work. No application dependency, subscription or paid service was added. Only disposable synthetic records were used. The navigation changes did not edit financial formulas or server business/authentication implementation.

**Concurrent-work caveat:** Additional GST/profit calculation and UI changes appeared in the shared workspace after the measured candidate. They were not made or reverted by this navigation work. The shared dist was also rebuilt later. The saved measurements and screenshot comparison below apply to the tested navigation candidate, **not** to the current combined financial/navigation working tree. See [provenance.json](provenance.json). Current combined functionality, visual identity and performance require revalidation; the earlier test counts below are candidate results.

**Status: functional checks pass; performance targets are only partially met.** Native-CPU cached navigation is below 100 ms in every measured sample, with no loading-animation frames. Throttled CPU navigation does not universally meet 100/500 ms. The strict original all-samples LCP/financial-content budget still exits nonzero; this must not be described as an unconditional sub-two-second result or deployment sign-off.

## Conditions and definitions

Local production Vite build; Chrome; gzip HTML/JS/CSS; 40 ms network latency, 1.6 Mbps download, 750 Kbps upload; HTTP cache disabled; service workers blocked; desktop 1440×1000 and mobile 390×844, DPR 1. The primary comparison uses 4× CPU slowdown. A separately labeled native-CPU navigation comparison retains the same network settings. Three fresh authenticated sessions per navigation destination and three cold dashboard samples per viewport. Login Lighthouse has one sample per viewport and is directional rather than a percentile estimate.

The replica-set fixture contains 1,000 bookings, 2,000 expenses and 1,000 cash entries. API JSON responses are **uncompressed in this fixture**. Large ledger transfers therefore dominate cold Payments/Reports. Login uses the normal signed simulated OIDC exchange, session rotation and authorization middleware; real Google transport and production infrastructure latency are outside these measurements. These are local lab observations, not production field results.

Click capture starts the navigation clock. “Render” is the first route heading with a frame boundary; “usable” requires actual records/financial values or Settings controls and two animation-frame callbacks. Frame callbacks are an observation proxy, not proof of physical display presentation; LCP is separately observed. Accounts is a menu, so its first destination, Payments, is measured from menu-item activation, excluding menu opening. Overview is already loaded by the authenticated landing page. After startup, idle prefetch naturally primes Bookings/Settings before first activation; “first visit” therefore does **not** mean a forced application-cache miss. Hover is excluded by dispatching direct clicks.

## Navigation timings

Medians in milliseconds. Each first-visit cell is **render / usable**. All cached cells are usable-content timings.

| Destination | Before first visit, 4× CPU | After first visit, 4× CPU | Cached 4× CPU, before → after | Cached native CPU, before → after |
|---|---:|---:|---:|---:|
| Overview | 243 / 295 | 226 / 231 | 260 → 269 | 21 → 28 |
| Bookings | 759 / 1018 | 637 / 655 | 403 → 414 | 29 → 28 |
| Accounts → Payments | 3261 / 3268 | 669 / 2697 | 469 → 419 | 42 → 51 |
| Reports | 8930 / 8933 | 458 / 7735 | 676 → 442 | 43 → 43 |
| Settings | 510 / 517 | 242 / 248 | 113 → 204 | 20 → 20 |

All final cached samples recorded zero travel-animation frames and no authentication GET during navigation. Reports revalidates two aging but still-valid customer/vendor snapshots in the background in the throttled run. Other measured cached destinations perform no private data GET. Account/cache expiry and mutations still force fresh reads.

The tables show the limits as well as gains: several throttled cached values remain above 100 ms, and some cached medians regress. Cold full-ledger Payments/Reports remain above 500 ms even at native CPU speed. Rendering their heading/feedback and rendering all usable data are deliberately reported separately. The requested targets are not claimed universally.

## Lighthouse before and after

Lighthouse 13.9.1, identical custom DevTools throttling and cold HTTP cache for every run. Auth cookies are retained; public/static response caches are cleared between samples. Full reports, requests and Coverage evidence are under [lighthouse-before](lighthouse-before/) and [lighthouse-after](lighthouse-after/).

| Viewport | LCP ms | FCP ms | TBT ms | CLS | Network-tree longest chain ms |
|---|---:|---:|---:|---:|---:|
| Desktop | 2215 → 1715 | 1619 → 1715 | 591 → 147 | 0 → 0 | 2660 → 2798 |
| Mobile | 2418 → 1685 | 1681 → 1685 | 674 → 28 | 0 → 0 | 2894 → 2725 |

The reported longest chain includes **noncritical post-paint route warming**. It has not disappeared and must not be relabeled as a reduced critical-chain duration. Initial financial reads still follow the required successful session validation and run in parallel. The route-to-data waterfall on Payments/Reports is removed: intent starts data reads alongside code, rather than waiting for component mount. The initial balance render no longer depends on the table interaction module, and independent cash/filing reads no longer gate Overview's first frame.

Observed compressed transfer totals in KiB, including headers and idle-prefetched resources:

| Route | JavaScript, before → after | CSS, before → after | Image URLs including favicon, before → after |
|---|---:|---:|---:|
| Dashboard | 188.4 → 211.9 | 26.2 → 28.0 | 20.8 → 4.9 |
| Login | 85.6 → 86.7 | 26.2 → 21.7 | 39.1 → 8.1 |

Total observed dashboard JS/CSS can increase because Bookings/Settings are intentionally warmed after first paint. Critical initial CSS instead drops from **187,236 raw / 26,584 gzip bytes** to **133,277 raw / 21,907 gzip bytes** (see exact build entries in [bundles.json](bundles.json)). Route-specific Dialog and Select CSS loads with those controls. Lighthouse classifies an old logo request as “Other” when the favicon shares its URL; image totals above sum image URLs directly to avoid that misleading category change.

The initial login Lighthouse LCP/FCP is 1219 → 1255 ms desktop and 1338 → 1208 ms mobile; TBT stays zero and CLS remains below 0.000053. Login changes are mixed in this single-sample comparison; both remain below two seconds.

## Original strict LCP budget

The existing benchmark checks the actual customer-balance text and independently validates all five displayed financial values against authorized APIs. It does not count a heading, skeleton or animation as financial content.

| Viewport | Median LCP before → after ms | Final LCP range ms | Median financial frame ms | Worst financial frame ms |
|---|---:|---:|---:|---:|
| Desktop | 2232 → 2136 | 1864–2164 | 1962 | 2158 |
| Mobile | 2224 → 1644 | 1640–1652 | 1649 | 1650 |

Dashboard CLS is zero throughout. **The budget command failed** because one or more cold LCP/financial-content samples reached 2,000 ms. The original pre-change build also exceeds two seconds in this fresh run; historical figures in ../lcp/README.md are not substituted for the current baseline. Lighthouse median improvements do not override this failing gate. Remaining work is needed before claiming the prior all-samples budget is preserved.

## Bottlenecks and implemented changes

- Navigation did not repeat session verification, and the shared header was already mounted. Those security checks remain; the unnecessary pathname key was removed for primary pages while record-detail keys and account keys still reset the appropriate state.
- Route bundle discovery delayed financial GETs on Payments and Reports. Shared primary-route import promises now cover all navigation destinations. Hover, keyboard focus and activation start code and essential data together. Main-content links participate too.
- The existing 15-second, 40-entry, account-scoped cache remains the only private query cache. All financial GETs retain parsed JSON, initial state reads only valid entries, and consumers reuse the same decoded references instead of parsing/replacing identical arrays. Aging valid entries (7.5–15 seconds) revalidate behind visible content; expired or invalidated entries cannot seed first render.
- Existing request coalescing, independent cancellation and generation guards remain. Financial mutations, account changes, expiration, logout and cross-tab changes clear the same cache. No financial data enters localStorage, service-worker storage, a CDN or a shared server cache.
- Verified HTML startup responses are decoded while public modules evaluate when possible, without waiting to mount for a slow session. Anonymous/revoked/expired cases are tested. Only the essential Overview read gates the first financial frame; cash and GST reminders proceed independently.
- The six-row Overview table uses identical columns/CSS while the existing interaction table loads after a paint opportunity. Early sort intent is retained. No financial calculation is duplicated. Existing progressive buttons/menus also give content a paint opportunity before enhancing.
- Idle warming is bounded to Bookings (including its ten-row query) and Settings, after actual first contentful paint and settled private reads. Heavy form/full-ledger/chart routes stay on explicit intent. Save-Data/2G sessions skip speculative warming. No API is prefetched for an anonymous visitor.
- Report chart markup is moved unchanged into an on-demand module. The approximately 111.5 KB gzip chart dependency is absent from Reports Overview's entry graph and is prefetched on chart-tab intent. Excel remains export-only. Production bundle analysis and Chrome Coverage are retained rather than deleting accessibility/form code based on one route's coverage.
- Vendor-name history initializes from its existing scoped snapshot and ignores identical refreshes, avoiding a redundant populated-table render. Storage keys, history contents and vendor financial records are unchanged.

## Image delivery and CSS

The exact **38 KiB image warning** is reproduced on the original login audit: **/logo.webp** (159×155) and **/google-g.webp** (200×204) were oversized for their displayed logo/20px mark. Original source assets remain. Lossless WebP derivatives provide 40/52/80/104-pixel logo widths with responsive source selection; higher-density displays retain the original source. Google uses a 40-pixel variant and retains the original high-density fallback. A dedicated 1,860-byte favicon avoids refetching the full logo on history navigation. Critical images are not lazy-loaded. The final dashboard/login image-delivery warning is resolved.

Form/select/modal styles are delivered with their components; optional Drawer/marketing Accordion styles remain attached to their own components. Only genuinely unused imports and obsolete skeleton/logo declarations were removed. Responsive/theme/interactive declarations were not deleted because they were absent from the audited route. Default component JS subpath imports reduce unnecessary module traversal; React and UI dependencies remain for actual functionality.

## Restored animation

Recovered from **a0b019d:client/src/components/BookingsLoader.jsx**, before the skeleton replacement in **572c2ea**, using the original retained BookingsLoader.css. It cycles Plane, Building2, Map, Ticket, Compass and Briefcase every **600 ms**, with the original pop effect, text and blue **1.5-second** sliding progress bar. OLED surfaces use black/theme colors; reduced-motion users receive a static icon/bar.

The animation mounts only after **150 ms**, without delaying requests or ready content and without a minimum visible duration. Measured appearance was **154.8 ms** after status mount; measured hide delay was **0.0 ms**. Active navigation and the route heading provide feedback before the animation. Every final cached-navigation sample recorded zero animation frames. Screenshots: [light](restored-loader-light.png), [OLED](restored-loader-dark.png).

## Verification and remaining warnings

- For the measured candidate, production build, lint, **38 client tests** and **90 server tests** pass. These are not a test count or validation claim for the later concurrent financial changes. Existing build warnings remain for dependency PURE annotations and the deferred large Excel chunk.
- Browser checks pass for all report tabs/charts, normal menu/navigation behavior, persistent header identity, no per-route auth fetch, real CSRF-protected payment/cache refresh, mobile overflow/appearance controls, logout rejection and anonymous prefetch rejection. The progressive-control check also passes with the UI bundle deliberately blocked. A separate vendor/GST regression passes registered-name lookup, account isolation, local-history persistence/removal, create/edit forms, bill component persistence, filing confirmations and theme/mobile checks. These tests exercise existing calculations without changing their implementation. Evidence: [ui-checks.json](ui-checks.json), [lcp-ui-checks.json](lcp-ui-checks.json), [vendor-regression/results.json](vendor-regression/results.json).
- Eight candidate before/after screenshots have identical dimensions and zero differing pixels outside the resized logo at a 16-channel-value comparison threshold. [visual-comparison.json](visual-comparison.json). Source branding is retained; resampling changes only logo pixels. This comparison does not certify the later financial UI edits.
- Image delivery is resolved. Render-blocking service-worker registration is deferred. Initial/form CSS and chart delivery improve measurably.
- **Remaining:** network-tree warning (including idle route warming); dashboard unused JS approximately **82 → 83 KiB** and login unused JS **36 → 36 KiB** (shared React/UI functionality retained); login unused CSS approximately **22 → 16 KiB**; the main initial CSS render-blocking request; local static-cache/bfcache warnings. These were not suppressed. Total prefetched JS/CSS and some navigation medians increase, as the tables show.
- **Not passed:** universal 100 ms cached / 500 ms uncached timings under CPU/network throttling, and the strict all-samples sub-two-second budget. Production authenticated verification and field percentiles have not been measured. Nothing was deployed.

Machine-readable results: [summary.json](summary.json), [before.json](before.json), [after.json](after.json), [native-before.json](native-before.json), [native-after.json](native-after.json), [lcp-before.json](lcp-before.json), [lcp-after.json](lcp-after.json), [verification-status.json](verification-status.json).

## Repeat locally

Run from D:/velocity-tracker using the installed free tooling paths below. Fixture scripts clear real Mongo configuration and close their disposable replica set/browser/server afterward. Do not run timing scripts alongside builds/tests or each other; timing scripts use port 4175 and the vendor regression uses 4173. The baseline production bundle is preserved locally in .local/navigation-before and is not a deployed artifact.

```powershell
$navigationPlaywright = 'C:/Users/bhava/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'
$navigationLighthouse = 'C:/Users/bhava/AppData/Local/npm-cache/_npx/0f94ee7615faf582/node_modules/lighthouse'
$env:MONGOMS_SYSTEM_BINARY = 'D:/velocity-tracker/server/node_modules/.cache/mongodb-memory-server/mongod-x64-win32-7.0.24.exe'
npm run build --prefix client
npm run lint --prefix client
npm test --prefix client
npm test --prefix server
node server/scripts/measure-navigation.cjs performance/navigation/recheck.json $navigationPlaywright
node server/scripts/measure-navigation.cjs performance/navigation/recheck-native.json $navigationPlaywright client/dist --native-cpu
node server/scripts/audit-navigation.cjs performance/navigation/recheck-lighthouse $navigationPlaywright $navigationLighthouse
node server/scripts/audit-navigation.cjs performance/navigation/recheck-login $navigationPlaywright $navigationLighthouse client/dist --login-only
node server/scripts/verify-navigation.cjs $navigationPlaywright performance/navigation/recheck-ui
node server/scripts/verify-vendor-ui.cjs $navigationPlaywright performance/navigation/recheck-vendor
node server/scripts/measure-lcp.cjs performance/navigation/recheck-lcp.json $navigationPlaywright --no-screenshots --assert-budget
```
