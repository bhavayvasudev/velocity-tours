# Business data access investigation — 29 December 2026

## Status

**Paused at the owner's request.** No further recovery investigation or database
changes will proceed under this task. The findings below are retained for reference.

The selected database contains two **test** bookings; the historical business
bookings described by the owner were not found there. No database write, migration, reseed, account
creation, role change, environment change, credential change or deployment was
performed. The owner reports that production successfully displays a test booking
without authentication or loading errors. A signed-in production API response has
not been inspected. The inspected code has no ownership filter that can hide
historical bookings. Why those records are absent from this database remains
unverified; no successful production recovery is claimed.

## Database identity and counts

The local URI selects `velocity_tracker` on the existing Atlas cluster. The owner
confirmed that production uses the identical Atlas hostname and database name.
`server/services/database.js` passes the unchanged `MONGO_URI` to Mongoose;
there is no `dbName`, `useDb` or alternate connection overriding that selection.
The pre-OAuth version also connected directly to `process.env.MONGO_URI`.
Mongoose still uses `bookings`, `expenses`, `vendors`, `cashentries` and `users`.

Read-only native-driver counts from the existing database:

| Collection / derived data | Count | Meaning |
| --- | ---: | --- |
| bookings | 2 | Both named `test`, dated July 21 and July 23, 2026 |
| vendors | 2 | Existing vendor documents |
| expenses | 2 | Both reference existing bookings and vendor IDs |
| cashentries | 0 | No stored cash entries |
| users | 1 | Original admin, created December 18, 2025 |
| auth_sessions | 2 | Sessions observed during the audit; expiry/TTL can change this |
| conversations | 0 | Legacy collection, no records |
| customers (derived) | 1 | Distinct booking client; no separate customers collection |
| bookings with customer payments | 2 | Payments live in `clientPaidAmount` |
| expenses with vendor payments | 2 | Payments live in `paidAmount` |

There is no standalone payments collection or active Transaction model;
`server/models/Transcation.js` is empty. No collection was created by this audit.
No orphan booking references were found on expenses. Required booking names and
customer names are strings, financial values are numeric, and dates are valid.
The historical business bookings the owner expects are not among these two
documents. This establishes absence from the selected collection, not when or
why they became absent or whether another original source/backup contains them.

| Stored booking | Name | Ownership/tenant fields |
| --- | --- | --- |
| `6a5f7b8d922be64df34f872a` | test | None |
| `6a62136b6510c72aed7904d2` | test | None |

Both documents lack `userId`, `ownerId`, `workspaceId`, `createdBy`, `tenantId`
and `accountId`. They still load because no such field is required by the model,
authentication middleware or GET query. There are no historical booking
documents in this collection to compare against them.

## Identity, workspace and mapping findings

- Original admin ID: `69442e34a5da7bf6f0ae2370`. This remains the only stored user.
  It has a Google subject and retains `role: admin`. No duplicate Google-created
  user or separate workspace was found.
- The stored legacy email differs from all three local allowlist emails. That
  difference alone does not break sign-in: `associateIdentity` searches by Google
  subject **or** exact normalized email, and preserves the original email/ID/role.
- Both observed sessions belong to authorized account 1 (allowlist order), point
  to the original admin ID, and have the same Google subject as that user. Neither
  session's Google email matches the stored legacy email. No raw session cookie,
  Google subject or token was copied into this report.
- Accounts 2 and 3 have no stored user documents or sessions yet. Existing code
  provisions an unmatched verified allowlisted Gmail/Workspace identity as staff
  after all legacy users are linked. This is normal login behavior, not a separate
  business dataset. The audit did not invoke it or create accounts. The owner will
  confirm intended roles separately; no role assignments were changed.
- No workspace/tenant/owner/user/account fields were found on any business
  document. Booking, expense and vendor schemas contain no ownership scoping.
  Listing routes use shared `find()` queries; customer and vendor totals aggregate
  the same booking/expense collections. Cash filters use only date, bank, type and
  search. No route adds the authenticated user ID or workspace ID to these queries.

### AUTH_GOOGLE_USER_MAP

The local map is `{}`. The deployed map remains uninspected because the Vercel
dashboard requires sign-in and no authenticated Vercel connector/CLI is available.
Public production health is healthy, so deployed configuration passed validation;
this does not prove that every mapping points to the intended existing user.

The map accepts allowlisted email → existing ObjectId associations. IDs must be
unique across entries. It cannot map all three emails to one admin: configuration
rejects duplicate IDs, and one user has one Google subject. `associateIdentity`
also refuses conflicting subjects, missing mapped users and ambiguous matches.
The protected-request middleware checks the mapping again on each request.

The first authorized account is already linked by subject and does **not** need a
new mapping to access the existing records. Mapping is needed for a genuinely
unlinked legacy account with a different email, or first association of a
third-party email without Google-hosted email authority. Accounts 2/3 cannot be
classified that way without confirming their production login outcomes. Do not
point them to the original admin or invent existing user IDs.

## Production and frontend observations

Both production `/api/health` endpoints return 200 with database connected and
authentication configured. Anonymous `/api/auth/session` returns 401 AUTH_REQUIRED.
The inspected browser is signed out, so it cannot establish account-specific
business API outcomes. Production source assets use same-origin `/api`, include
cookies, and contain no retired external API base URL. The deployed Bookings
component defaults to all dates and has no ownership filtering. The July records
will correctly contribute zero to a December-only reporting period; this does not
explain an empty all-time Bookings list. No speculative UI filter change was made.

## Proposed next step; no database modifications indicated

Locate the historical source before considering recovery: confirm the exact
original deployment's cluster/database metadata and any Atlas snapshots,
exports, former environment configuration or trusted pre-OAuth record counts.
The two test records cannot be turned into the missing historical records by
adding ownership fields. Do not recreate business bookings from guesses. No
backup or alternate historical database is currently available in this workspace.
The existing local review workbook was inspected read-only: its Revenue sheet
contains only the same two `test` trips, so it supplies no missing history.

Capture, from the affected **signed-in browser**, only the status/code and record
counts of GET `/api/auth/session`, `/api/bookings`, `/api/vendors`, `/api/expenses`,
`/api/customers` and `/api/cash`. Check each authorized account without exporting
cookies, CSRF tokens or Google tokens. Compare the returned session user ID/role
with the original admin above, and inspect the non-secret production mapping
entries. Confirm whether the problem is sign-in denial, a failed API response, an
empty API array, or only a reporting period. These distinguish an account-link
failure from rendering/filtering without touching records.

Expected shared counts are 2 bookings, 2 vendors, 2 expenses and 1 derived
customer for every authorized account. The original account must remain admin;
other intended roles await owner confirmation. Only then apply a narrowly scoped
code or owner-reviewed mapping correction if the evidence identifies one.

No migration is currently justified. If a later finding requires changing stored
identities/ownership, first provide an ID-by-ID dry run and affected counts, take
an Atlas snapshot or consistent backup of the existing database plus verified
restore procedure, and obtain explicit approval. Do not copy, delete, reassign or
reseed business data as an authentication repair.

Reproduce the read-only inventory with:

```powershell
node server/scripts/audit-business-data.cjs
```

This uses the existing environment configuration, bypasses Mongoose model hooks
and session-store initialization, and performs only reads. It never prints the
connection URI, credentials, emails, Google subjects or session contents.
