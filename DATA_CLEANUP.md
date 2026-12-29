# Booking deletion and Data Cleanup

Administrators can permanently delete a booking after a compact confirmation. Recorded receipts, invoices, bills and legacy provenance no longer block booking deletion. A short warning explains that deleting internal records does not reverse bank transactions or statutory documents.

Deletion uses booking and expense IDs. It removes every expense with that booking ID, irrespective of provenance, and the payments and input GST embedded in those rows. Customer receipts and output GST disappear with the booking. Cash records with explicit exclusive links are removed; shared cash records retain their source amount and every allocation belonging to other bookings. Vendor master records, unrelated bookings, standalone expenses and unlinked cash entries remain intact. No associations are guessed from names or amounts.

## Settings → Data Cleanup

Only administrators can use the interface or any cleanup endpoint. Existing Google session, role, Origin and CSRF protections remain in place.

1. **Scan for issues** reads a consistent database snapshot without changing business records. It identifies deleted-booking expenses, orphaned embedded vendor payments and explicitly linked cash payments, broken vendor references, possible duplicates, likely test records, invalid source amounts, inconsistent itemized values, payment statuses and derived input GST. It shows record counts and orphan cost, GST, outstanding and possible profit impact without double counting embedded payments. Expenses without booking IDs are not classified as orphans.
2. Review detected issues or switch to bookings, vendor expenses, customer payments, vendor payments, general expenses or cash payments. Select individual rows, a page or all confirmed orphans. Duplicates and test candidates require individual review. Each cleanup accepts up to 500 selections; larger inventories can be processed in reviewed batches.
3. **Download backup** exports selected records, their deletion cascades, original shared allocations and related parents as JSON. Exports allow only known business fields, exclude user/session collections and unknown credential fields, and include no authentication credentials. A receipt ties the exported snapshot to the administrator for 30 minutes.
4. **Clean selected records** requires a separate permanent-deletion confirmation and a current backup receipt. Changes after download require a new backup. The receipt is consumed once, in the same transaction as the cleanup and administrative log. Selecting an embedded payment clears its recorded amount and payment details while retaining the source booking/expense and invoice/bill. Customer receipt corrections preserve vendor cash payments on the same booking. Selecting a shared orphan payment removes only its broken allocations.
5. **Recalculate totals** refreshes source-based totals and repairs derived payment statuses and input GST where source tax components are available. It preserves original booking amounts, expense whole amounts, receipts, vendor payments, TDS, invoice/bill documents and legacy GST without a component breakdown. Invalid source amounts are flagged for review. Outstanding balances, output GST and reports are calculated from source records rather than stored balance copies. Cleanup refreshes totals from remaining sources; global derived repairs require this explicit action, so cleanup does not change records omitted from its backup.

Changes invalidate account-scoped frontend caches, refresh mounted financial views and notify other open tabs. Settings remains loaded only on its existing route; booking pagination, grouped expense queries, vendor autocomplete and bounded overview calculations remain in place.

Writes use MongoDB transactions and parent write locks to avoid partial deletion and racing child records. The existing policy of rejecting financial writes on standalone MongoDB remains; no non-atomic fallback or infrastructure change was introduced. The configured database supports transactions. Logs record action, timestamp, administrator ID/email and affected record IDs/actions. No cleanup runs on startup or deployment. The legacy simulated ghost endpoint now returns the real read-only scan; the unrestricted database reset remains disabled.

## Existing data: read-only audit

The native-driver audit on **2026-12-29 at 08:43 UTC** read the configured database without Mongoose hooks, model initialization or writes:

- 1 booking, 4 expenses and 2 vendor master records.
- 3 expenses reference deleted bookings, totaling **₹77,031**. Their recorded payments also total **₹77,031**, leaving zero outstanding on those orphan rows.
- Orphan input GST: **₹0**.
- 3 broken expense-to-vendor references.
- No duplicate expense candidate groups under the existing audit's fingerprint.
- The existing audit reports ₹43,618 booking revenue and ₹83,517.26 whole expense costs, a **₹39,899.26 negative whole-amount margin**. This is not the GST-adjusted accounting profit. The orphan costs account for ₹77,031 of the included costs; they have not been deleted or treated as confirmed accounting errors.
- GST and payments are embedded in booking/expense records; no separate customer/vendor payment, balance or booking-level GST ledger collections were present. Filing settings and filing confirmations remain independent.

No existing business records were modified, no historical recovery was attempted, and no commit, push or deployment was performed.

## Verification

- Server: `cd server && npm test` — 82 passing tests, using disposable MongoDB replica sets and isolated authentication fixtures.
- Client: `cd client && npm test` — 26 passing tests, including cleanup/recalculation cache invalidation.
- Lint: `cd client && npm run lint`.
- Production build: `cd client && npm run build`. Existing third-party annotation and large ExcelJS chunk warnings remain non-blocking.
- Chrome integration: `node scripts/verify-cleanup-ui.cjs <path-to-playwright-module>` from `server`, after building the client. Verifies paid deletion, mobile confirmations, real JSON download, orphan cleanup, preserved standalone expenses, manual booking deletion, recalculation and staff visibility. It uses only a disposable synthetic database. Screenshots and results are in `performance/data-cleanup/`.

The server package has no lint or build script; its JavaScript syntax and the complete server test suite are checked directly. No dependencies, paid services, authentication settings or infrastructure were added or changed.
