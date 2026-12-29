# Booking deletion and financial integrity hotfix

Implemented locally on 2026-12-29. No commit, push, deployment or historical cleanup has been performed.

## Confirmed root cause and lifecycle

The old `DELETE /api/bookings/:id` called only `Booking.findByIdAndDelete`. It neither inspected nor removed linked expenses, checked receipts/payments/documents, nor used a transaction. MongoDB references do not cascade. The booking details screen also navigated away even when deletion failed. Its confirmation and the booking-list confirmation did not show financial impact.

Booking creation creates one Booking document. Costs are added in a separate request; creation does not automatically create a vendor cost, payment or GST document. Both the booking quick-cost form and general Expenses form previously wrote indistinguishable Expense documents. A stable `Expense.bookingId` link existed, but it did not prove whether the expense was an exclusively derived cost. Legacy ownership must therefore be reviewed rather than guessed.

| Record / calculation | Relationship and behavior |
| --- | --- |
| Booking | Revenue is `totalClientPayment`; receipts are the aggregate `clientPaidAmount`. There is no separate customer payment ledger model. |
| Expense | Cost is `amount`; vendor payments are the aggregate `paidAmount`. It references `bookingId` and optionally `vendorId`. |
| Vendor | Directory record. Creating a cost finds or creates a vendor; vendor existence is independent of any one booking. |
| Customer balances | Aggregated directly from Bookings by client name. Names are display/grouping fields, never deletion ownership keys. |
| Vendor balances | Aggregated directly from Expenses by vendor ID. Vendor detail running balances are calculated from the remaining bills. |
| CashEntry | Independent cash movements; the schema has no booking link. Preserved without matching names or amounts. |
| Invoice | Previously generated in the browser, even without an invoice number, with no issuance marker. New invoice viewing/printing records issuance before rendering. Existing numbered invoices conservatively block deletion. |
| GST | No separate GST collection or stored total exists. Output GST uses the application's existing inclusive-18% calculation on bookings; input GST sums recorded expense fields. |
| Dashboard / reports | Revenue, cost, profit and outstanding totals are derived from fetched bookings/expenses. Orphan expenses were still counted, producing cost with no booking revenue. Trend periods use booking dates, falling back to expense dates for orphans; GST views use bill/expense dates for input GST. |
| Transaction model | `models/Transcation.js` is empty and has no active route. It does not provide independent payment history. |

## Implemented safeguards

- `GET /api/bookings/:id/deletion-impact` reads a consistent MongoDB snapshot. It returns value, associated costs, received/paid amounts, outstanding balances, input/output GST, profit contribution, blockers and a confirmation token for that exact snapshot.
- `DELETE /api/bookings/:id` rechecks the current state inside a transaction. It requires the reviewed confirmation token and removes only explicitly `booking-generated` Expense rows for that stable booking ID. It then removes the Booking in the same transaction.
- The booking-cost creation endpoint is `POST /api/expenses/booking/:bookingId`. The booking details form uses it. General `POST /api/expenses` creates independent expenses. Clients cannot reclassify existing costs through an update. Missing legacy provenance blocks ordinary booking deletion.
- Actual receipts, vendor payments, payment references/history, issued invoices and vendor bills block ordinary deletion. No flag can override these blockers. Direct expense deletion also checks payments/documents. Ordinary edits cannot reduce recorded payments or clear document/payment references.
- No in-app refund/cancellation ledger exists. The UI explicitly says that a confirmed cancellation/reversal/refund must be arranged; it does not pretend that deleting or zeroing payment fields performs a reversal. Supporting an approved cancellation workflow is separate from this safe-deletion hotfix.
- Every booking/expense mutation participates in a MongoDB transaction. Child creation/update/deletion writes the parent booking revision, which serializes it with deletion and prevents snapshot write-skew from producing new orphans. Invalid/missing booking links and reassignment of existing expenses are rejected.
- If MongoDB transactions are unavailable, financial mutation fails closed with `TRANSACTIONS_REQUIRED`; there is no unsafe sequential-write fallback. The audited configured deployment supports transactions. Infrastructure and connection settings were not changed.
- GST totals and payment status are derived server-side when costs/values are edited. Base-plus-GST expenses retain their calculation basis; direct-cost edits remain direct. Balances and reports recalculate from the committed rows rather than maintaining duplicate totals.
- A successful financial mutation invalidates route-local financial state in this tab and broadcasts invalidation to other tabs supporting BroadcastChannel. API fetches bypass browser caching. No financial API cache exists in the service worker. Routes also fetch afresh on navigation.
- The existing bulk database reset route now returns a reconciliation-required conflict. It cannot bypass the payment/document guards by erasing all bookings and expenses.
- No cleanup endpoint or script was added that writes historical data. The new reconciliation script uses only native-driver reads and a snapshot transaction where supported; no model hooks or auto-indexing run during the audit.

Previously issued, unnumbered browser invoices and payment history erased before this hotfix cannot be reconstructed from the current schema. Legacy ownership, deleted revenue and missing documents require external records/backups. These limitations are recorded in the dry-run report.

## Read-only audit result

The configured `velocity_tracker` database was audited without writes. See the ignored local artifacts `.local/booking-finance-audit.json` and `.local/BOOKING_FINANCE_RECONCILIATION.md` for exact record IDs and the audit timestamp.

- 0 bookings, 3 expenses, 0 vendor directory records.
- All 3 expenses reference nonexistent booking and vendor IDs and lack provenance.
- Orphan costs: INR 77,031. Recorded vendor payments: INR 77,031. Recorded input GST: INR 0.
- Reported remaining cost with no revenue: INR 27,765 in July 2026 and INR 49,266 in December 2026; total profit is INR -77,031.
- Surviving payment fields imply no outstanding vendor amount, but missing Vendor records hide the bills from the vendor directory.
- No duplicate candidates were found. No additional dangling booking references were found in the scanned cash entries. Unlinked cash transactions cannot be associated safely.

The report's potential profit adjustment is a diagnostic scenario, **not an approved correction**. All orphan rows record actual payments and must be preserved pending an approved plan. Deleted booking revenue, customer receipts and original accounting periods cannot be inferred reliably from the surviving costs. Removing these rows to make profit zero would destroy payment evidence.

Reconciliation requires reviewing source documents/backups for the listed IDs, determining whether to restore missing bookings/vendors or record approved credits/refunds/reversals, and explicitly approving the concrete adjustments before executing them. No cleanup is authorized or performed by this report.

## Affected files

| Files | Change |
| --- | --- |
| `server/services/bookingFinance.js` | Transactional creation/editing/deletion, ownership and payment/document guards, impact preview and confirmation. |
| `server/models/Booking.js`, `server/models/Expense.js` | Parent revision, protected-history/issuance fields and explicit cost provenance/calculation basis. |
| `server/routes/bookings.js`, `server/routes/expenses.js` | Wire finance service, impact and issuance endpoints; block bulk reset bypass. |
| `server/services/bookingReconciliation.js`, `server/scripts/audit-booking-finance.cjs` | Read-only orphan/reference/duplicate/vendor/period reconciliation. |
| `client/src/components/BookingDeletionDialog.jsx` | Shared financial-impact confirmation and blocking explanation. |
| `client/src/components/Bookings.jsx`, `client/src/components/BookingDetails.jsx` | Use shared confirmation; explicit booking-cost creation and correct cost-edit basis. |
| `client/src/components/Expenses.jsx` | Explain independent-expense ownership in the existing form. |
| `client/src/components/AdminLayout.jsx`, `client/src/lib/api.js` | Invalidate financial state and cross-tab snapshots; bypass HTTP cache. |
| `client/src/lib/invoice.js` | Persist invoice issuance before rendering a printable document. |
| `server/test/booking-finance.test.cjs` | 17 regression cases using disposable MongoDB replica-set/standalone instances. |
| `server/test/auth.test.cjs` | Adapt the existing isolated business-data test fixture to session/query APIs; production authentication unchanged. |
| `client/test/finance-cache.test.mjs` | Mutation invalidation, cross-tab notification, no-cache and failed-request behavior. |
| `server/package.json`, `server/package-lock.json` | Add development-only MongoDB test dependency. No runtime dependency upgrade. |

## Validation

- `cd server; npm test`: **47 passed, 0 failed**, including all 17 new financial tests. No real database or credentials are used by these tests.
- `cd client; npm test`: **7 passed, 0 failed**.
- `cd client; npm run lint`: passed.
- `cd client; npm run build`: passed, including service-worker generation. Existing bundle-size and dependency annotation warnings remain.
- `git diff --check`: passed.
- Browser smoke check on local Vite with an isolated mocked API: financial impact displayed, confirmed deletion sent the reviewed token and refreshed the list, another booking/cost survived, and a paid booking showed the blocker with deletion disabled. No live API writes were made during browser QA.

New regression coverage includes single/multiple cost deletion; preserving another booking for the same vendor and independent expenses/cash; booking-value and vendor-cost/GST edits; receipt/payment/document guards; stale preview rejection; real transactional rollback of cost removal when booking removal fails; concurrent cost/payment/deletion races; concurrent and repeated deletion; vendor/customer ledgers, dashboard trends and GST consistency; invalid links/amounts; provenance spoofing; and refusing financial writes on standalone MongoDB.

Test setup downloads a disposable MongoDB binary on first install/run. Keep tests isolated; do not point them at the application's configured database. The reconciliation script alone reads `server/.env`, never logs credentials, and is read-only.
