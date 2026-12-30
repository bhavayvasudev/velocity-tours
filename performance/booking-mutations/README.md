# Booking mutation performance and regression results

Measured on 30 December 2026. Changes are local and uncommitted. Nothing was pushed or deployed. No dependencies, paid services, hosting changes or database configuration changes were added.

## Click-to-confirmation measurements

These are actual browser clicks against production client builds, Express routes and a disposable MongoDB replica set with real persisted writes. Each phase has 12 samples after two excluded warmups. The browser, HTTP connection and database pool are warm. The same fixture was used before and after.

| Operation | Before median | After median | Before p95 | After p95 |
| --- | ---: | ---: | ---: | ---: |
| Create booking | 28.3 ms | 23.1 ms | 34.0 ms | 28.2 ms |
| Confirm deletion | 137.4 ms | 22.7 ms | 171.0 ms | 28.1 ms |

All 24 measured final mutations completed below 200 ms. Timing starts at the browser's click event on Create Booking or Delete and ends at a rendering opportunity after the confirmed row appears/disappears and the dialog closes or begins exiting. It excludes filling the form, reading the confirmation dialog and Playwright's pre-click actionability waits. Each confirmation is followed by direct database assertions. Deletion samples include one associated vendor cost and one associated cash payment.

For completeness, automation wall time to open the deletion dialog and observe an enabled Delete button was 235.9 ms median before and 219.6 ms after. This separate measurement includes menu/modal animation and browser automation waits; it is not the confirmed-deletion timing above. Shared animations were preserved.

Default creation used 3–4 HTTP requests / 7–9 MongoDB commands before and uses 1 HTTP request / 2 commands after. Deletion, including opening its former review, used 4 HTTP requests / 18 commands before and uses 1 HTTP request / 8 commands after. Command counts include the authenticated user lookup and transaction commits. See [before.json](before.json) and [after.json](after.json) for every request and database command duration.

The test session uses Express's in-memory session store with a seeded local identity; business requests still run the existing database user lookup and administrator checks. OAuth, a production Mongo-backed session store, hosting/proxy latency, cold connections and a large production dataset are outside these measurements. These local numbers do not establish a hosted 200 ms SLA.

## Changes

- New bookings use one majority-acknowledged atomic document insert. The former extra transaction commit is unnecessary because creation changes only the booking document. Editing and cascading deletion retain transactions.
- The deletion dialog contains Cancel and Delete and performs no review request. The DELETE path performs no financial impact calculation or confirmation-token comparison. The existing read-only review endpoint remains available for compatibility; the mutation UI does not use it.
- Deleting the parent inside the transaction acquires the same conflicting write lock used by child mutations. Only linked expenses and cash relationships are selected. Payment changes are batched, and all deletion, allocation pruning and audit logging commit together. Failures roll back the whole operation. Vendors and unrelated records are retained; shared payment amounts and surviving allocations are preserved. Fully allocated exclusive payments are deleted; any unallocated source cash remains.
- Confirmed rows and record counts update immediately. The current list cache is seeded only for the authenticated account that initiated the mutation. Other financial snapshots are invalidated, mounted peers refresh and other tabs receive notifications. Same-tab broadcasts no longer trigger redundant remote refreshes.
- A single background list read remains where server filtering, sorting, backdated insertion or page boundaries require reconciliation. Deleting the final row on a later page returns to the prior page. No page reload is used.
- Existing button spinners appear while requests are pending. Synchronous guards block repeated click/Enter/form submissions. Failed writes keep the form or booking visible and permit retry. Success is shown only after database acknowledgement.

GST, TDS, whole amount/profit formulas, authentication/session implementation, loader components, styles, lazy loading, startup preloads and navigation warming were preserved. The workspace notification listener changed only to distinguish local saves from other tabs.

## Infrastructure finding

A separate read-only probe used the configured MongoDB connection. The final eight warm primary pings from this workstation measured **44.8–82.6 ms**, median **77.7 ms**. The first probe also observed a 108.5 ms warm ping. Connection plus first ping in the final probe was 868.8 ms; this is excluded from warm timings.

Read-only explains of the expense and cash relationship queries took 79.7 ms and 77.9 ms end to end, while MongoDB reported 0 ms and 1 ms of server execution. The observed bottleneck on this path is database round-trip latency, rather than financial arithmetic or query execution. The explains examined zero documents, so they establish neither a scaling problem nor a scaling guarantee. Both plans show collection scans; relationship indexes should be reviewed against the actual populated deployment before any database rollout.

An eight-command deletion cannot reliably fit a 200 ms budget on this measured workstation-to-database path. The hosted API-to-database path may differ and has not been measured with the new code because deployment requires approval. Browser-to-API, persisted session lookup, user lookup, relationship operations and majority commit must be measured from that environment before promising the hosted SLA. No production records, indexes or settings were changed by the probe. See [infrastructure.json](infrastructure.json).

## Verification

- Server regression suite: **92 passed**, including financial formulas, cookie/CSRF/role authorization, rollback after payment and expense changes, uncertain commits, concurrent child writers, repeated deletes, shared payments and standalone MongoDB behavior.
- Client regression suite: **43 passed**, including cache invalidation, account isolation, late responses and confirmed snapshot reuse.
- Client ESLint and production build: passed. The build retains existing dependency annotation and bundle-size warnings.
- Browser checks: **10 passed**, recorded in `after.json`: delayed and failed writes, duplicate submissions, no early success, Cancel without requests, mobile/tablet/desktop dialog bounds, cross-tab updates, pagination, sorted insertion/page refill, and deletion from booking details without refetching the deleted records. No uncaught page errors. Injected 503 responses are expected failure tests.
- Dialog screenshots: [375 px](delete-375.png), [768 px](delete-768.png), [1440 px](delete-1440.png). An exact before/after screenshot baseline was not captured, so a pixel-level visual regression verdict is inconclusive. Dialog bounds and button visibility passed at all three widths; no shared CSS or loader source changed.

## Reproduce

From the repository root:

```powershell
npm --prefix server test
npm --prefix client test
npm --prefix client run lint
npm --prefix client run build
node performance/booking-mutations/benchmark.cjs after
```

The benchmark requires the existing local Playwright installation at `.local/qa/node_modules/playwright` and installed Chrome. Set `PLAYWRIGHT_MODULE` to another existing Playwright module path if necessary. It never reads `server/.env` and deletes only its own disposable replica set when it exits. To reproduce the baseline, use the original source and its client build in an isolated checkout, then run the same benchmark with `before` (which skips the new UI regression checks).

The optional read-only configured-database diagnostic is separate:

```powershell
node performance/booking-mutations/infrastructure.cjs
```

This diagnostic reads `server/.env`, runs primary pings and read-only explains, and writes only sanitized local results. Credentials, connection strings and source documents are never included in the report.
