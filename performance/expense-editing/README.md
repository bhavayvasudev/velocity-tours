# Vendor expense editing verification

Bookings and Expenses now mount the same expense editor, monetary validation and save function. Amount Paid is a cumulative decimal value sent to the existing `PUT /api/expenses/:id` transaction. The booking link and expense provenance remain intact. No payment insertion path was added.

The saving page replaces its expense with the database-confirmed response, updating paid amounts, outstanding totals and status immediately. Existing cache invalidation and cross-tab notifications refresh Bookings, Expenses, vendor ledgers and other financial views. Booking details also refresh the parent booking revision in the background, preserving subsequent booking edits. No page reload or expense-list refetch is needed to show the successful save.

GST, TDS, Whole Amount, margin/profit formulas and the server payment-update logic were preserved. Existing payment-reduction/reversal safeguards remain in effect. A synchronous submission guard covers both button and form submissions before asynchronous validation starts.

## Verification

- Client: 48 tests passed, including identical PUT payloads from both entry points, decimal validation, failed saves, cache invalidation, creation provenance and immediate response application.
- Server: 93 tests passed. The added integration test compares booking expenses, the Expenses list, vendor ledgers, outstanding balances and financial formulas after decimal edits from both creation paths. Concurrent identical retries preserve record counts and existing cash payment records.
- Client lint and production build passed. The build retains dependency annotation and large-chunk warnings.
- Browser: both pages persist the same values, refresh peer tabs without reloading, reject invalid payments before writing, retain drafts after failure and support retry. Delayed repeated submissions issue one PUT. Subsequent booking editing and mobile/tablet/desktop layouts pass. No uncaught browser errors.

## Warm save timing

Measured on 30 December 2026 with the production client build, actual Express routes, authenticated user lookup, MemoryStore sessions and a disposable MongoDB replica set. Each entry point has 12 measured samples after two excluded warmups.

| Entry point | Median click to confirmed UI | p95 click to confirmed UI | Median API | p95 API |
| --- | ---: | ---: | ---: | ---: |
| Booking details | 81.8 ms | 90.2 ms | 58.9 ms | 65.3 ms |
| Expenses | 83.0 ms | 133.4 ms | 57.5 ms | 107.3 ms |

All 24 measured saves were under 200 ms. UI timing starts at the Save Expense click and ends at a rendering opportunity after the confirmed value appears and the editor closes. Peer-tab ledger updates are asserted separately. Form entry, opening animations, automation actionability waits, cold connections, production session storage and hosted network/database latency are outside this timing. Hosted performance remains unverified; no deployment was performed.

Raw measurements and database command durations are in [results.json](results.json). Reproduce with `npm --prefix client run build` followed by `node performance/expense-editing/verify.cjs`. The harness uses the existing local QA Playwright installation, or `PLAYWRIGHT_MODULE` can point to one. It never reads the production database configuration.

Changes are uncommitted. Nothing was pushed or deployed.
