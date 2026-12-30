# Orphan deletion fix and verification

The disabled action came from `DataCleanup.jsx`: the old `Clean selected records` button required `backup` as well as a selection. Scanning and selecting records never set `backup`; only a successful separate download did. Changing selection or rescanning cleared it again. The backend `/execute` endpoint also required a matching, unexpired backup receipt. The scan already supplied the correct source record IDs, and the administrator checks were working.

Orphan deletion now needs one ordinary confirmation. Each eligible row has Delete, checkboxes support Delete selected records, and Delete all confirmed orphans handles the complete database regardless of the active filter or pagination. The all action is not constrained by the 500-row selection/export limit. Backup download remains optional. Embedded vendor payments and their expense share one source ID and are deleted once.

The backend rebuilds the orphan plan inside the MongoDB transaction immediately before writing. It ignores browser eligibility flags. Existing bookings, expenses attached to existing bookings, independent expenses (even with broken optional booking references), and expenses without proof of a deleted booking cannot be deleted through cleanup. Review-only issues have an explicit reason. The old receipt-based endpoint also enforces these protections; normal booking deletion remains available on the booking page.

Cash cleanup deletes exclusively orphaned direct entries and repairs broken references in shared entries. It preserves source cash amounts, valid bookings, valid expense links, independent allocations and the valid part of a partially broken allocation. Expense removal also cleans associated cash references. Audit writes and mutations commit or roll back together.

The response contains the updated cleanup report and recalculated source-based totals. Existing financial calculations are unchanged. The existing `/execute` cache invalidation clears financial query snapshots and refreshes local and other open tabs. No production database, authentication configuration or deployment was changed. Nothing was committed or pushed.

## Verification

- All 88 server tests pass, including 23 cleanup tests against a disposable MongoDB replica set.
- All 29 client tests pass, including cache invalidation after individual, selected and all-orphan deletion.
- ESLint and the production build pass. The build retains the existing dependency annotation and large chunk warnings.
- The production-build browser check uses the normal session, administrator and CSRF middleware with an isolated signed Google provider and disposable database. It verifies cancellation, individual deletion without backup, selected deletion, optional export, deletion across filtered rows, preserved independent expenses and shared allocations, rejected deletion after restoring a booking, explicit protection reasons, staff restrictions and persistence after page reload. There are no page errors. See [results.json](results.json) and the screenshots in this directory.
- The existing LCP interaction regression passes: financial content renders while interaction code is blocked, controls retain dimensions, navigation works, logout revokes API access and anonymous sessions do not prefetch financial data. See [lcp-ui-checks.json](lcp-ui-checks.json).

The 501-orphan test exercises deletion in one confirmation/transaction beyond the ordinary selection limit. Failure injection verifies rollback, and finance assertions compare expense, GST, TDS, vendor outstanding, profit and dashboard aggregates after deletion. A fresh scan and actual browser reload both verify persistence.

## LCP comparison

The earlier strict under-2,000 ms timing assertion was **not reproduced** on this machine for either the unchanged baseline or the fixed build. Baseline source is commit `72582dd961557eae72e9c0fd4a0a1978787c464d`, built in a separate directory using the same installed dependencies. Both measurements use the existing cold-browser benchmark: three samples per viewport, 40 ms latency, 1.6 Mbps, 4x CPU slowdown, disabled HTTP cache, blocked service workers, production assets and a disposable database.

| Dashboard | Baseline median LCP | Fixed median LCP | Difference |
| --- | ---: | ---: | ---: |
| Desktop | 2,136 ms | 2,192 ms | +56 ms |
| Mobile | 1,968 ms | 1,980 ms | +12 ms |

Dashboard CLS is zero in all samples. These small-sample measurements do not establish a performance improvement or prove identical timing. The startup source, preloads, authenticated financial bootstrap, cache behavior and deferred interaction design are preserved; changes are confined to cleanup, one spacing rule, and tests. Raw measurements are [lcp-baseline.json](lcp-baseline.json) and [lcp-regression.json](lcp-regression.json). The fixed-build budget command exits nonzero because some samples exceed 2,000 ms; it must not be reported as passing.

## Repeat locally

From the repository root, using this machine's existing tooling:

```powershell
$env:MONGOMS_SYSTEM_BINARY = 'D:/velocity-tracker/server/node_modules/.cache/mongodb-memory-server/mongod-x64-win32-7.0.24.exe'
$pw = 'D:/velocity-tracker/.local/qa/node_modules/playwright'
npm test --prefix server
npm test --prefix client
npm run lint --prefix client
npm run build --prefix client
node server/scripts/verify-cleanup-ui.cjs $pw
node server/scripts/verify-lcp-ui.cjs $pw
# Run timing alone, with no other CPU-heavy checks:
node server/scripts/measure-lcp.cjs performance/data-cleanup/lcp-recheck.json $pw --no-screenshots --assert-budget
```

These fixtures never use the configured production database. The browser test closes its server, session store connection and disposable MongoDB instance on completion.
