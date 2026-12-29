# Vendor autocomplete and financial upgrade

## Implemented features

- Shared `VendorAutocomplete` in Create/Edit Booking, booking detail editing, Create/Edit Vendor Expense, booking cost entry/editing, and the vendor directory form.
- Suggestions appear on focus, filter locally, and rank by recency and frequency. Mouse selection, Up/Down, Enter, Escape, free text and suggestion removal are supported.
- Names are remembered only after a successful server response. Storage contains only names, usage counts, last-use timestamps and removal markers, with a versioned envelope and a maximum of 200 entries.
- Storage is scoped to the authenticated account and this application's shared `velocity-tours` workspace. Browser origins isolate deployments. Unauthenticated views cannot read or display history. Corrupt, unavailable or full localStorage cannot prevent a financial save.
- Suggestions merge with a cached, names-and-IDs-only vendor directory request. Typing makes no API requests. Removing suggestions preserves database records; a subsequent successful use restores the suggestion.

## Database schema changes

- `Booking`: optional `vendorName` and `vendorId` association. A booking's optional payee does not automatically create a directory record or an expense.
- `Expense`: optional `tdsAmount`, defaulting to zero. Existing `baseAmount`, `inputCgst`, `inputSgst`, `inputIgst`, derived `inputGst` and `amount` remain the source of financial data.
- `Vendor`: optional normalized name and a partial unique index for new writes, preventing differently cased concurrent submissions from creating duplicate directory records. Registered IDs are validated and retained. Existing records are looked up without backfilling or merging them.
- `GstSettings`: the shared business's filing frequency, state, first tracked period and per-return/per-period date overrides.
- `GstFiling`: independent filing confirmations, timestamp and confirming account, uniquely indexed by workspace, return and period.

## Financial calculations

- Raw backend monetary inputs reject negatives, invalid types, exponent notation, more than two decimal places and values above INR 999999999999.99. Booking values remain positive and recorded payments cannot be reduced through ordinary editing.
- Additions and subtractions use integer paise. The 18% inclusive output-GST model is retained, with the taxable base rounded at the final paise boundary rather than to whole rupees. The CGST and SGST split reconciles exactly to total tax.
- Both expense editors show five editable components and a read-only live total:

  `Whole amount = Base + CGST + SGST + IGST + TDS`

- The backend calculates the authoritative amount and GST independently of submitted totals. Optional tax/TDS fields default to zero. Customer receipts, cash entries, outstanding balances and vendor summaries retain paise.
- Whole amounts continue to drive vendor ledgers and outstanding balances. Dashboard/report profit additionally separates output GST, recoverable input GST and TDS from income and costs. Booking details label the whole-amount margin separately from this accounting profit estimate.
- Spreadsheet exports include TDS. Service-tax exports use recorded vendor GST components rather than estimating input GST from a TDS-inclusive whole amount.

## GST integration

- The existing GST page and Reports GST center read vendor expenses directly. No duplicate GST entry collection or second tax calculation system was introduced.
- Expense creation, editing and deletion invalidate the existing financial cache, including other open tabs. GST summaries use the bill/invoice date, falling back to expense date. Reports apply GST period filters independently from booking-earned cost dates.
- TDS never enters input or output GST. The existing recorded-input-credit and 18% inclusive output-tax assumptions are retained.
- Booking deletion still uses transactions, parent locks, provenance checks, reviewed confirmation and payment/document safeguards. Unpaid booking-generated costs disappear with eligible bookings; independent expenses and actual payments remain protected.

## Filing deadlines and reminders

- Initial settings reflect the owner's confirmed configuration: **Quarterly QRMP, Delhi, starting October–December 2026**.
- Monthly standard dates: GSTR-1 on the following month's 11th and GSTR-3B on the 20th. Quarterly dates: GSTR-1 on the following month's 13th and GSTR-3B on the state's 22nd or 24th. Delhi uses the 24th.
- The first configured quarter therefore has standard deadlines of **13 January 2027** and **24 January 2027**. Administrators can change filing settings and override dates on the GST page.
- Each return shows its tax period, due date, calendar days remaining and persisted filing status. Mark as Filed and Mark as Pending operate independently for each return and period.
- Dashboard reminders appear only below ten days: upcoming at 4–9 days, urgent at 2–3, tomorrow at 1, today at 0 and overdue while unfiled. Filing confirmations suppress only their own reminders. Overdue returns never roll away or automatically become filed.
- Calendar calculations use Asia/Kolkata. An open tab refreshes at the next Indian midnight. Existing cache invalidation handles edits and cross-tab refresh; no external notification service or background job is used.
- Official references checked during implementation: [GSTR-1 guide](https://tutorial.gst.gov.in/userguide/returns/GSTR_1.htm), [GSTR-3B guide](https://tutorial.gst.gov.in/userguide/returns/GSTR3B.htm), [QRMP advisory and state groups](https://tutorial.gst.gov.in/offlineutilities/returns/QRMP_Advisory.pdf).

## Backward compatibility

- No production data was accessed or migrated. Existing monetary Number fields and business relationships remain compatible.
- Legacy direct expenses retain their totals. Opening them in an itemized editor derives the base from the existing amount and recorded taxes.
- A legacy bill containing only an aggregate GST amount must receive its CGST/SGST/IGST allocation before itemized editing can save. A visible explanation and backend validation prevent silently erasing that credit.
- Existing vendor duplicates are not merged, deleted or reassigned. Suggestions deduplicate display names; the new optional normalized index protects new writes.
- Google OAuth, authentication implementation, credentials, environment files, database connection management and hosting configuration were not changed.

## Validation

- Client automated suite: **26 passed, 0 failed**.
- Server automated suite: **65 passed, 0 failed**, including disposable MongoDB replica-set tests, financial rollback/concurrency tests, legacy records, paise calculations, concurrent vendor deduplication, filing persistence, date overrides, authentication protection and date-boundary scenarios.
- Frontend ESLint: **passed with zero warnings and zero errors**.
- Vite production/PWA build: **passed**.
- Chrome browser regression script: `server/scripts/verify-vendor-ui.cjs`. It uses disposable synthetic data and an external Playwright installation, so application dependencies are unchanged. It verifies focus/filtering, no per-keystroke requests, failure/success storage behavior, keyboard controls, refresh persistence, registered IDs, removal, booking forms, expense forms, filing persistence and unauthenticated views. Light, OLED dark and mobile captures are saved in `performance/vendor-autocomplete/`.

To rerun standard checks:

```powershell
Set-Location D:\velocity-tracker\server
npm test
Set-Location D:\velocity-tracker\client
npm test
npm run lint
npm run build
```

To rerun browser checks, run from `server` after building the client and supply a Playwright module path if it is installed outside the project:

```powershell
node scripts/verify-vendor-ui.cjs <path-to-playwright-module>
```

## Remaining issues and delivery state

- No known blocking functional issues remain. The build reports dependency annotation notices from Zod and the existing large ExcelJS export chunk warning; these do not fail the build.
- Filing overrides are administrator-maintained; the application does not fetch government notifications or submit returns to the GST portal.
- No commit, push or deployment was performed.
