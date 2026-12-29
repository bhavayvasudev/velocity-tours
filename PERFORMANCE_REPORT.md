# Velocity Tours — Booking Editing and Performance Report

Measured 29 December 2026. Changes are local and uncommitted; nothing was pushed or deployed. The existing finance work was preserved and extended. No production business records, historical records, credentials, OAuth settings, infrastructure regions or production indexes were changed.

## Booking value editing

Both the booking list's **Edit Booking** dialog and the booking detail editor prefill the existing INR value and accept up to two decimal places. The existing `PUT /api/bookings/:id` endpoint persists changes through the transactional finance service. There is no additional booking-write API.

Frontend and backend reject blank, nonnumeric, nonfinite, negative, zero, overprecise and excessively large booking values. The maximum accepted value is ₹999,999,999,999.99. A value cannot fall below recorded customer receipts. Recorded receipts cannot be reduced through editing. The server derives payment status instead of trusting a submitted status.

The editors submit the reviewed finance revision; a concurrent change returns a clear conflict instead of overwriting it. Transactions also prevent a concurrent receipt and value reduction from committing an overpayment. Existing receipts, linked costs, vendor payments, GST inputs, invoice references, payment references and other details remain intact. The list editor omits unchanged fields so editing only the value cannot truncate travel/payment timestamps to midnight.

All dependent views invalidate their memory snapshots after a successful mutation, including other open tabs. Mounted views revalidate without remounting the editor or losing a draft. Success and error feedback is visible. Amount displays and Excel currency formats retain paise precision. Existing GST rules, including whole-rupee rounding of the inclusive taxable base, are preserved; changing those accounting rules was outside this task.

## Baseline and measurement method

Raw measurements are saved in:

- [Before API, query plans and bundles](performance/before.json)
- [After API, query plans and bundles](performance/after.json)
- [Before browser run](performance/before-browser.json)
- [After browser run and integration results](performance/after-browser.json)
- [Public production probes](performance/public-production.json)

The baseline was captured before application optimizations. Local APIs used a disposable MongoDB replica set containing 1,000 synthetic bookings, 2,000 expenses and 1,000 cash entries. Requests passed through the real Express authentication middleware with a seeded test session and real local user queries. API timings include HTTP response-body download and text decoding in the benchmark, with an initial request followed by ten warm requests. The warm central sample is the upper median; the reported p95 is the largest of these ten warm samples. These are small samples, not production percentiles.

API requests use an injected MemoryStore session fixture, so they exclude an Atlas session-store round trip. Real connect-mongo initialization/reuse was measured separately against the disposable database. Local connection timing excludes Atlas DNS/TLS/WAN latency.

Browser measurements use a production Vite build in headless Chrome at 1440×1000, 40 ms simulated network latency, 1.6 Mbps download and 4× CPU throttling. The local static server does **not** compress responses. One cold-browser run was retained for each version. Service workers were blocked for the timing comparison; a separate integration context tested the generated service worker and its cache contents. A separate after-only desktop CPU sample retained the same simulated network but removed CPU throttling.

“Initial entry JavaScript” means the entry and module-preload files listed by the generated HTML. Authenticated workspace navigation then loads additional route/UI modules; those bytes are reported separately to avoid overstating savings. Gzip sizes are computed artifact sizes, not claims about production transfer.

## Local before-and-after results

| Measurement | Before | After |
|---|---:|---:|
| Initial entry JavaScript, raw | 729,433 B | 262,578 B |
| Initial entry JavaScript, gzip | 232,164 B | 85,575 B |
| All JS transferred during the cold authenticated overview, including response overhead | 756,754 B | 574,726 B |
| Stylesheet transfer, including response overhead | 484,548 B | 194,863 B |
| Dashboard JSON payload across its business requests | 1,346,958 B | 2,661 B |
| Booking list JSON per initial visit | 382,791 B for all 1,000 records | 3,874 B for 10 records plus count |
| Business GET requests to load the overview | 3 | 2 |
| Repeated GET requests during overview → bookings return navigation | 4 | 0 |
| Browser LCP, 4× CPU | 14,620 ms | 5,604 ms |
| Initial overview ready, including the harness's network-idle wait | 15,625 ms | 5,826 ms |
| CLS | 0.000065 | 0 |
| First Bookings navigation, harness timing to heading | 965 ms | 595 ms |
| Cached Bookings navigation, harness timing to heading | 279 ms | 322 ms |
| Largest sampled interaction duration | Not retained in baseline | 88 ms |

Initial entry JS fell approximately **64%**, cold authenticated JS transfer approximately **24%**, stylesheet transfer approximately **60%**, dashboard JSON approximately **99.8%**, and local LCP approximately **62%**. The cached navigation harness measurement did not improve; the table intentionally includes that result.

Direct click-to-heading-paint instrumentation added to the after run measured approximately **236 ms** for cached Bookings navigation at 4× CPU. With desktop CPU speed, three cached Bookings samples painted in **35.3, 27.3 and 34.0 ms**. Harness timing includes Playwright locator/action overhead and must not be equated with these browser paint measurements.

The 88 ms interaction sample uses Event Timing entries from navigation and booking edits. It is a laboratory sample, **not field INP**. The baseline script did not retain interaction entries across reloads, so no before/after INP improvement is claimed.

### API latency

All values below are local milliseconds. The original dashboard loaded bookings, expenses and cash concurrently; its API portion was dominated by expenses at roughly 55 ms, before network payload transfer costs.

| Endpoint | First before | First after | Warm before | Warm after | After warm p95 |
|---|---:|---:|---:|---:|---:|
| Auth session | 33.07 | 34.06 | 3.08 | 3.12 | 5.94 |
| Full bookings, retained for reports/exports | 35.02 | 19.84 | 22.66 | 14.91 | 21.76 |
| Bookings page, 10 rows | — | 8.85 | — | 5.47 | 6.36 |
| Compact booking overview | — | 60.53 | — | 53.21 | 74.55 |
| Full expenses, retained for reports | 56.40 | 30.75 | 54.95 | 27.87 | 40.55 |
| Grouped booking costs for export | — | 8.12 | — | 7.59 | 9.29 |
| Cash summary | 16.25 | 3.80 | 12.90 | 3.99 | 4.51 |
| Vendor directory/totals | 9.83 | 5.77 | 6.87 | 5.41 | 10.96 |
| Booking detail | 3.48 | 5.30 | 2.26 | 3.87 | 4.95 |

Small endpoint differences include local scheduling/JIT noise; the booking-detail result is slightly slower. Authentication checks were deliberately preserved. The compact overview keeps server computation around the original dashboard's critical API time while removing almost all of its JSON transfer and client aggregation work.

Local MongoDB initialization measured **21.19 ms before / 24.22 ms after**; warm pool reuse measured **0.25 / 0.28 ms**. These differences are noise, not a connection optimization claim. Real local connect-mongo initialization measured **18.14 ms**, including the existing TTL setup, and reuse **0.015 ms**. These additional session-store measurements have no earlier baseline. The connection manager and session-store lifecycle hotfix files were left unchanged.

“First request” here is after local fixture setup. It does not include a full serverless process cold start. A verified Vercel cold-start versus warm-start comparison and authenticated Atlas session/query timings remain unavailable without an authenticated production measurement session and function logs.

## Bottlenecks identified and changes made

1. **Dashboard collection downloads.** The original overview fetched every booking and expense to calculate a small set of balances. `/api/bookings/overview` now uses parallel MongoDB aggregates with projections, bounded recent/top results, counts and monthly totals. Costs retain their linked booking's month; orphan costs retain their own month. Browser timezone boundaries are respected. Repeated costs are grouped before the indexed booking join. The UI receives about 2.5 kB plus the existing cash summary.
2. **Full list downloads.** The existing bookings GET supports validated pagination, literal search, date ranges and server sorting, including outstanding balance. The visible list requests ten rows. Exact counts, filtering and sorting cover the complete selection. Reports and exports can still request all selected records; exports never silently truncate to the current page. The financial year end includes the entire final day through an exclusive next-year boundary.
3. **N+1 export requests.** Service-tax export requested expenses once for each selected booking. It now uses one grouped cost request and a map, plus the selected bookings request. With 1,000 bookings this removes 999 cost requests. Failed cost retrieval cancels the export instead of silently treating missing costs as zero.
4. **Document hydration and sequential reads.** Read-only booking, expense, customer, vendor and cash queries use lean results where document methods are unnecessary. Vendor directory and cost aggregation run concurrently. Cash summary groups in MongoDB instead of transferring every cash entry to Express. Financial writes retain hydrated documents, validation and transactions.
5. **Repeated navigation requests.** Financial GETs share in-flight requests and a bounded, account-scoped, 15-second memory cache. Consumers receive independent response bodies and abort signals. Mutation, logout, session expiry, account switching and other-tab changes invalidate the cache. Late responses cannot refill a newer account's cache. Focus revalidation updates mounted pages in the background. There is no periodic polling and no persistent private-data cache.
6. **Unnecessary remounts and work while editing.** Successful financial writes previously changed the layout's outlet key and remounted the active route. Views now apply the committed response and revalidate without replacing active forms. Browser integration verifies the detail heading DOM node survives a save. Account changes still discard route state. The booking editor, form library and validation schema load only when opened; the booking list no longer initializes them on each render. INR formatters are constructed once and shared across tables and charts.
7. **Startup bundles and service-worker traffic.** Route splitting already existed and was retained. Catch-all vendor chunking was removed; motion configuration moved into the authenticated layout; shared icons are grouped. Charts, reports, forms and Excel stay deferred. Service-worker installation precaches the public shell, with static JS modules cached only when requested. Precache fell from **46 entries / 2,587.17 KiB** to **10 entries / 516.68 KiB**. No `/api/` response is eligible for service-worker caching.
8. **Styles and fonts.** Chrome resource timings showed the full HeroUI stylesheet was a major transfer bottleneck. The build now imports the same theme and the component styles actually used by the application. Inter uses one variable Latin font with system fallback for other glyphs, avoiding an additional roughly 82 kB font request in the measured overview. The premium layout, floating navigation, black dark theme, light theme and reduced-motion behavior remain. Shared assets already had explicit logo dimensions, so those were preserved. No unmeasured blur/shadow redesign was introduced. Unused direct `clsx` and `tailwind-merge` dependencies were removed; the already-present style/animation packages used directly by the selective CSS imports are declared explicitly.

## Query/index audit

The synthetic baseline had no extra business indexes. Explain plans showed the booking date query performing a collection scan and blocking sort, and fetching two expenses for a booking examining **2,000 documents**.

Proposed indexes were created **only on the disposable benchmark database**, after normal endpoint timings were collected:

| Local candidate | Before | With candidate |
|---|---|---|
| Booking `{ date: -1, _id: -1 }` | Scan and blocking date sort | Ordered index scan; no blocking sort |
| Expense `{ bookingId: 1 }` | 2,000 documents examined for 2 matches | 2 keys / 2 documents examined |

Both tiny explain executions rounded to 1 ms; no latency improvement is claimed from that resolution. The reduction in examined documents is the useful evidence. Actual production index inventory was not accessed, and no production index creation or schema auto-indexing was enabled.

After reviewing the real inventory and query statistics, the first index candidates for approval are the two above. Other patterns to inspect are customer history by `{ clientName: 1, date: 1 }`, vendor bill history by `{ vendorId: 1, date: -1 }`, and vendor directory sorting by name. Substring search and computed outstanding sorting still require scans/calculation; ordinary indexes will not magically eliminate those costs. Full financial summaries and exact counts remain proportional to matched record volume.

## Verified observations from the existing production deployment

Only public, unauthenticated GETs were made. They read health and rejected session responses; no private bookings or reports were accessed. This deployment has **not** received the local changes, so these are observations of the existing deployment, not an after-deployment comparison.

| Public URL | Observed statuses | Three timings |
|---|---|---|
| Frontend `/api/health` | 200 | 2,199 / 497 / 446 ms |
| Frontend `/api/auth/session` without a cookie | 401 | 615 / 387 / 280 ms |
| Backend `/api/health` | 200 | 620 / 540 / 332 ms |
| Backend `/api/auth/session` without a cookie | 401 | 324 / 309 / 310 ms |

All returned `Cache-Control: no-store`. The first observation is not proof of a cold function; elapsed times include this machine's DNS, connection, TLS, proxy and network overhead. No Server-Timing breakdown was exposed.

The observed `x-vercel-id` headers contain `bom1` and `iad1`, showing Mumbai ingress and a Washington, D.C. function-region hop. Vercel documents this header as including routing and function regions in its [response-header documentation](https://vercel.com/docs/headers/response-headers) and lists the region locations in its [regions documentation](https://vercel.com/docs/regions). The repository does not pin a function region. Atlas's configured region and actual function-to-database RTT were not available from these public probes. Region proximity therefore remains a concrete investigation item; changing regions requires approval and was not performed.

## Validation and limitations

- **52 server tests pass**, including cookie authentication/CSRF/authorization, connection and session lifecycle regressions, transactional finance workflows, decimal persistence, unchanged costs/receipts, GST/report/ledger agreement, stale edits, concurrent receipt/value writes, pagination, literal search and monthly/timezone attribution.
- **15 client tests pass**, including private cache isolation, expiry, mutation invalidation, abort independence, late responses, session rejection, INR validation/formatting, period filters and themes.
- Client lint passes without warnings; server syntax checks and `git diff --check` pass. The production client build passes. Build warnings remain for third-party Zod purity annotations and the intentionally deferred Excel chunk exceeding 500 kB. Express has no separate server compilation step or configured server lint command.
- Browser integration passes for both edit interfaces, prefilled values, frontend overpayment rejection, decimal updates, success feedback, refresh persistence, preserved receipt/notes/timestamps, pagination/search, preserved DOM after a save, cross-tab balance refresh, cross-tab sign-out and anonymous sign-in readiness. Separate service-worker cache inspection finds static resources and **no private API entries**.
- Light, black dark and mobile screenshots are in [performance/booking-light.png](performance/booking-light.png), [performance/booking-dark.png](performance/booking-dark.png) and [performance/booking-mobile.png](performance/booking-mobile.png); these contain synthetic records only.
- The throttled local **LCP target of 2.5 seconds is not met**. Cached route paint meets the 100 ms target in the desktop CPU samples, but not at 4× throttling. CLS meets the target. Sampled interactions are below 200 ms, but production field INP is unverified. All measured local warm APIs are below 300 ms; the public production observations often exceed it. No production improvement is claimed before deployment.
- Full-report screens still need selected raw records for their existing calculations and exports. Very large ledgers may need a later report-specific aggregation/streaming design. No financial rules or historical data were changed to hide that limitation. True production React render counts/field vitals were not profiled; remount removal is supported by source inspection and the browser DOM-retention assertion, not an invented profiler count.
- No paid service, infrastructure upgrade or recurring background polling was introduced. Existing Vercel/Atlas hosting and OAuth remain in place. Financial writes use confirmed server responses rather than speculative optimistic amounts.

## Reproducing the local checks

From `client`, run `npm run lint`, `npm test` and `npm run build`. From `server`, run `npm test`, then `node scripts/measure-performance.cjs ../performance/after.json`.

For the browser benchmark, install Playwright in a temporary tools directory outside the repository, use the installed Chrome browser, and run from `server`:

```text
node scripts/measure-browser.cjs ../performance/after-browser.json <path-to-playwright-module>
```

The local benchmarks bind port 4173 and create/stop their own disposable database. Run them sequentially and keep unrelated CPU-heavy work out of the timing run. They never use the production MongoDB URI. The optional public production probe is `node scripts/measure-public-production.cjs ../performance/public-production.json`; it performs unauthenticated GETs only. Preserve the before artifacts when repeating measurements.
