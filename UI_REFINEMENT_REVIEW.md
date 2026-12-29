# UI refinement review — 29 December 2026

Changes are local and uncommitted. Nothing was pushed or deployed. Data findings
are separate in [DATA_ACCESS_INVESTIGATION.md](DATA_ACCESS_INVESTIGATION.md);
recovery investigation is paused at the owner's request.

## Settings

One simple surface retains Account, Appearance, Business and Sign out. Account
shows the Google profile picture with an initial fallback, name and email.
Appearance uses keyboard-accessible Light, Dark and System radio choices.
Business retains the existing device-local company name and makes that storage
scope clear. Admin-only Team access is collapsed inside Business, retaining the
existing user list/removal permission with visible load failures, retry and a
confirmation dialog. Staff do not see these administrative controls.

Technical cleanup/reset controls and authentication explanations were removed
from Settings. Existing backend permissions and business endpoints are unchanged;
no maintenance action was executed. Typography and floating navigation remain.

## Theme and branding

The dark palette uses #000000 page backgrounds, #111111 panels, #1C1C1E elevated
surfaces, #242424 secondary surfaces, #2C2C2E borders, #F5F5F7 primary text and
#A1A1AA secondary text. Navy surface tints and blue shadows were replaced across
navigation, tables, forms, menus, modals, reports and login. Chart fills use neutral
gray in dark mode; colored lines and meaningful status/interactive accents remain.
The existing light palette is preserved. Chart panels now constrain content during
desktop-to-mobile resizing, including a previously hovered tooltip.

Theme resolution applies before React renders and is shared across the whole app.
It persists across reloads, follows live OS preference changes in System mode,
synchronizes across tabs, and updates browser color scheme/theme color. Explicit
Light and Dark choices take precedence over the OS.

The original `client/public/logo.png` is reused in login, navigation/header,
loading and marketing branding. Its 159 × 155 aspect ratio and colors are
unchanged. The existing logo favicon is retained; touch/PWA references now use
that same real asset instead of missing placeholder icon files. No logo was
generated or recolored.

## Validation

- `npm test --prefix server`: 30 passed. The three-account test now also covers
  the actual legacy-email/Google-subject association pattern and verifies shared
  booking, expense, vendor, customer and cash reads. Admin/staff restrictions and
  unchanged legacy ID/email/role are checked using isolated fixtures.
- `npm test --prefix client`: 5 theme tests passed.
- `npm run lint --prefix client`: passed.
- `npm run build --prefix client`: passed, including PWA generation. Existing
  dependency annotation and large ExcelJS chunk warnings remain nonblocking.
- `git diff --check` and syntax check of the read-only audit script: passed.
- Local browser review: **39 checks passed**, with no runtime errors or page
  overflow. It uses synthetic responses and blocks real API network
  access. It covers all ten primary application routes at 1440px, 390px and
  320px, appearance persistence/system changes/tab sync, admin and staff Settings,
  team-load failure/retry, cancellable removal, sign out, chart resizing, forms,
  selects, floating menus and dark login. Screenshots were inspected visually.

This does not claim that three real Google accounts completed production login
or that missing historical records were restored. The original linked admin was
preserved; the owner deferred confirmation of other roles. Credentials, OAuth
settings, MongoDB connection infrastructure, business models and query scopes
were not modified.

Local review artifacts (ignored by Git):

- [Settings — dark desktop](.local/screenshots/settings-dark-desktop.png)
- [Settings — light desktop](.local/screenshots/settings-light-desktop.png)
- [Settings — dark mobile](.local/screenshots/settings-dark-mobile.png)
- [Dashboard — dark](.local/screenshots/dark.png)
- [Reports and charts — dark](.local/screenshots/reports-charts-dark.png)
- [Booking form — dark](.local/screenshots/booking-form-dark.png)
- [Floating Accounts menu — dark](.local/screenshots/navigation-menu-dark.png)
- [Select dropdown — dark](.local/screenshots/select-dark.png)
- [Login — dark](.local/screenshots/login-dark.png)
