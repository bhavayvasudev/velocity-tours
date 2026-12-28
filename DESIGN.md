---
name: Velocity Tours
description: Apple-inspired travel business workspace
colors:
  accent-blue: "#007aff"
  action-blue: "#0071e9"
  selection-blue: "#0067d7"
  link-blue: "#0067d7"
  workspace: "#f1f5fa"
  surface: "#ffffff"
  surface-muted: "#f5f7fa"
  border-subtle: "#e6eaf1"
  text: "#202124"
  text-muted: "#626d7e"
  blue-tint: "#edf5ff"
  success: "#21824e"
  danger: "#c43830"
  warning: "#986018"
typography:
  balance:
    fontFamily: "-apple-system, BlinkMacSystemFont, \"SF Pro Display\", \"SF Pro Text\", \"Inter Variable\", \"Inter\", \"Segoe UI\", sans-serif"
    fontSize: "38px"
    fontWeight: 600
    lineHeight: 1.15
    letterSpacing: "-1.2px"
  headline:
    fontFamily: "-apple-system, BlinkMacSystemFont, \"SF Pro Display\", \"SF Pro Text\", \"Inter Variable\", \"Inter\", \"Segoe UI\", sans-serif"
    fontSize: "30px"
    fontWeight: 600
    lineHeight: 1.2
    letterSpacing: "-.9px"
  title:
    fontFamily: "-apple-system, BlinkMacSystemFont, \"SF Pro Display\", \"SF Pro Text\", \"Inter Variable\", \"Inter\", \"Segoe UI\", sans-serif"
    fontSize: "19px"
    fontWeight: 600
    letterSpacing: "-.45px"
  body:
    fontFamily: "-apple-system, BlinkMacSystemFont, \"SF Pro Text\", \"SF Pro Display\", \"Inter Variable\", \"Inter\", \"Segoe UI\", sans-serif"
    fontSize: "14px"
    lineHeight: 1.5
  label:
    fontFamily: "-apple-system, BlinkMacSystemFont, \"SF Pro Text\", \"SF Pro Display\", \"Inter Variable\", \"Inter\", \"Segoe UI\", sans-serif"
    fontSize: "13px"
    fontWeight: 500
  reference:
    fontFamily: "\"SF Mono\", ui-monospace, Consolas, monospace"
    fontSize: "12px"
  google-sign-in:
    fontFamily: "\"Google Sans\", Arial, sans-serif"
    fontSize: "14px"
    fontWeight: 500
    lineHeight: "20px"
    letterSpacing: ".25px"
rounded:
  control: "11px"
  input: "10px"
  panel: "22px"
  menu: "24px"
  balance: "26px"
  pill-item: "40px"
  pill: "50px"
spacing:
  control-gap: "8px"
  panel-padding: "22px"
  page-gap: "26px"
  page-inline: "40px"
  mobile-inline: "20px"
components:
  button-primary:
    backgroundColor: "{colors.action-blue}"
    textColor: "{colors.surface}"
    rounded: "{rounded.control}"
    padding: "0 14px"
    height: "38px"
  button-primary-hover:
    backgroundColor: "#0066d5"
  button-outline:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text}"
    rounded: "{rounded.control}"
    padding: "0 14px"
    height: "38px"
  input:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.input}"
    height: "40px"
  pill-navigation:
    rounded: "{rounded.pill}"
    padding: "6px"
  status:
    backgroundColor: "{colors.surface-muted}"
    textColor: "{colors.text-muted}"
    rounded: "6px"
    padding: "4px 8px"
  balance-card:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.balance}"
  context-menu:
    rounded: "{rounded.menu}"
    padding: "7px"
    width: "292px"
---

# Design System: Velocity Tours

## Overview

**Creative North Star: "The Native Financial Desk"**

Velocity Tours uses the user-pinned Apple-inspired productivity direction: cool neutral ground, white layered surfaces, blue actions and rounded Aura-inspired contextual menus. The visual reference is img1.webp; the native typography brief governs the system-font treatment because no separate macOS screenshot was supplied.

The shipped interface uses one floating primary navigation surface and a shared control language across business routes. Depth is soft and ambient; clear typographic hierarchy and tabular figures carry the financial information. System SF faces are used where available, with the imported Inter Variable package providing a portable fallback; proprietary Apple font files are not bundled.

**Key Characteristics:**
- One floating five-item pill navigation.
- White rounded surfaces on a cool neutral workspace.
- Blue action and selected states with soft ambient elevation.
- System typography and tabular financial figures.
- Shared inset-row contextual menus and labelled controls.

## Colors

A cool neutral workspace supports white surfaces and vivid interaction blue; status colors remain contextual.

### Primary

- **Accent Blue** (#007aff): focus ring and canonical accent token.
- **Action Blue** (#0071e9): primary button fill; hover deepens to #0066d5.
- **Selection Blue** (#0067d7): selected primary navigation and focused/hovered contextual rows.
- **Link Blue** (#0067d7): shared text links.
- **Blue Tint** (#edf5ff): icon wells, current menu rows and subtle hover layers.

### Neutral

- **Workspace** (#f1f5fa): app shell and body ground. The #f5f6f8 app-bg variables remain defined but do not set the shell background.
- **Surface** (#ffffff): cards, controls and inset menu rows.
- **Surface Muted** (#f5f7fa): card footers, secondary areas and tonal separation.
- **Border Subtle** (#e6eaf1): row and section dividers.
- **Text** (#202124) and **Text Muted** (#626d7e): primary and secondary app copy. HeroUI field/foreground aliases use #25272d and #686d76.

Success (#21824e), danger (#c43830) and warning (#986018) support financial status and reminders. Status chips also use their dedicated light tints. Dark mode is implemented through root overrides: surface #23252a, workspace #191b1f, text #eceef2, muted text #acb1bc and border #373a41; blue, mint and semantic chips receive darker tonal backgrounds.

**The Blue Interaction Rule.** Use blue for primary actions, navigation selection, menu focus and links; reserve green, amber and red for semantic status.

## Typography

**Display / Body / Label-Mono Fonts:** Display uses the SF Pro Display-first system stack; body and labels use the SF Pro Text-first system stack. Both fall back to imported Inter Variable, Inter and Segoe UI. References use SF Mono, ui-monospace, Consolas, monospace. The actual face depends on the platform; no claim of an exact macOS font match on Windows is made.

### Hierarchy

- **Balance** (600, 38px, 1.15, -1.2px): primary outstanding amounts; 32px below 768px.
- **Headline** (600, 30px, 1.2, -.9px): page titles; 28px and -.8px tracking below 768px.
- **Title** (600, 19px, -.45px): section headings; 18px on mobile. Settings headings use 18px and -.4px; modal headings use 21px and -.5px.
- **Body** (14px, 1.5): tables, buttons and form inputs. Supporting copy uses 12?13px.
- **Label** (500, 13px): field labels; table headers use 12px/500. Status chips use 11px/500.
- **Reference** (12px, mono stack): record references. Monthly amounts use 25px/600; shared financial summary amounts use 32px/600.
- **Google sign-in** (Google Sans Medium, 14px/20px, .25px tracking): the official Google action only. This licensed brand requirement is intentionally separate from the workspace's system SF/Inter typography.

The ramp is role-based rather than a single geometric ratio. Shared headings use weight 600, control labels 500, and supporting copy generally 400.

**The Financial Alignment Rule.** Use lining, tabular numerals for amounts and tables, and right-align numeric table columns.

## Layout

The header inner container caps at 1440px; main content caps at 1440px. Desktop pages use 28px 40px 80px padding and 26px section gaps. The overview uses a 28px gap, two equal primary balance columns and a minmax(235px,.77fr) monthly column, separated by 22px. Settings caps at 920px with a 210px label column, flexible form column and 32px gap. The account menu occupies the header utility row.

At 1120px and above the primary pill is centered absolutely within the header. Below 1120px it moves to a full-width second header row; the monthly statement spans beneath the two balance columns. At 1700px and above top padding and balance spacing grow slightly.

Below 768px pages use 23px 20px 90px padding and 24px gaps; navigation labels stack beneath icons in 52px items. The two primary balances remain side by side. Shared summary grids become two columns; settings becomes one column and toolbar search becomes full width. Most tables retain a 720px minimum inside local horizontal scrolling. The overview table instead uses fixed layout, hides Travel date, and retains Booking/Customer, Amount and Payment. Below 400px page gutters become 16px, header gutters 14px, and navigation labels become 10px. Financial values permit wrapping rather than overflowing. Booking metadata wraps as whole items on desktop and permits text wrapping on mobile. Below 768px booking-detail actions move to their own row, profit and tax become a single column, and the tax breakdown moves from a left divider to a top divider. Tax rows retain a 12px label/amount gap and keep amounts unbroken.

## Elevation & Depth

The application uses tonal layering with ambient shadows, translucent chrome and backdrop blur. White content surfaces have no heavy perimeter border.

**Shadow Vocabulary**

- **Soft panel:** `0 2px 4px -2px rgb(34 54 87 / 4%), 0 8px 22px -12px rgb(34 54 87 / 12%), 0 22px 44px -28px rgb(34 54 87 / 13%)` for cards, tables and settings.
- **Raised notice:** `0 10px 20px -12px rgb(34 54 87 / 14%), 0 25px 65px -25px rgb(34 54 87 / 25%)` for app notices.
- **Menu:** `0 8px 18px -10px #182b4540, 0 24px 64px -18px #182b4540, inset 0 1px 0 #ffffffa6` with 24px backdrop blur.
- **Modal:** `0 12px 30px -16px #10182730, 0 40px 110px -24px #10182750`.

The header uses 22px backdrop blur; the pill uses 20px. Dropdown, sticky, modal and toast layers are 30, 40, 50 and 60. Shared transitions run 130?160ms; skeletons pulse over 1.5s. Reduced-motion CSS reduces animation and transition duration to .01ms and disables smooth scrolling.

**The Soft Layer Rule.** Use ambient shadows and tonal inset surfaces to distinguish panels and overlays; keep fine borders for rows, fields and separators.

## Shapes

Panels and tables use 22px corners, balance surfaces and dialogs 26px, settings surfaces and contextual menus 24px. The navigation shell uses 50px corners and its items 40px; Accounts explicitly inherits the same pill shape as links. Create uses a 40px radius. Standard buttons use 11px, small buttons 9px, fields 10px and status chips 6px. Contextual rows have 22px corners with 34px icon wells at 11px radius. At narrow widths balance surfaces use 22px corners and inset footers 16px.

## Components

**Buttons ? compact native actions.** Primary buttons are 38px tall with 14px/500 labels, 14px horizontal padding and blue fill; hover uses #0066d5. Outline buttons use a white surface, a faint inset border and muted-surface hover. Small buttons are 32px tall with 12px type. Create is a 40px pill with 17px horizontal padding. Pending buttons show a spinner and disable; data-dependent buttons disable on session failure through the shared Button wrapper. Standard keyboard focus is a 3px #007aff outline at 3px offset.

**Navigation ? one floating pill.** The translucent white shell has 6px padding and 4px gaps. Desktop items are 40px tall with 17px horizontal padding; the active route is white on blue with a small inset highlight. Hover uses muted surface. Accounts opens the shared contextual menu and preserves route selection; mobile stacks each SVG icon above its label.

**Context menus ? rounded inset rows.** Accounts and Create are 292px wide, capped to viewport minus 24px. A 7px padded translucent surface contains separate white 48px-minimum rows with 12px 15px padding and 5px gaps. Labels are 14px/500; descriptions 12px/1.45. Focus and hover fill the row blue, recolor icons white and description pale blue. Current destinations use a tinted row and a small dot; groups are separated by a fine rule. HeroUI/React Aria provides menu semantics, keyboard movement, dismissal and disabled behavior.

**Inputs ? labelled quiet fields.** Text inputs use a 40px minimum height, 10px corners and 14px type; selects are 38px tall with 13px type and a subtle border. Search is 38px tall with a 12px radius, inset border and left SVG icon. Search focus adds a blue border and 3px translucent blue halo. Field aliases provide white ground, #d8dce2 border and #6b717b placeholder. Validation and disabled behavior come from the existing form and HeroUI controls; no new global error treatment is defined here.

**Cards ? layered financial surfaces.** Balance cards use white 26px surfaces with 23px 26px 20px main padding and a muted inset footer. Secondary panels and tables use 22px corners. Settings wraps divided sections in a white 24px surface with 26px side padding. Linkable areas receive a light blue hover layer.

**Tables ? readable operational records.** Semantic headers use 15px 22px padding and 12px/500 muted text; cells use 17px 22px and 14px type. Hover adds a light blue tonal layer. Sorting exposes aria-sort; clickable rows support Enter; pagination uses the shared small outline buttons. Loading uses five skeleton rows, empty records use centered explanatory copy, and failed requests retain the unavailable state. Overview mobile cells use 15px 10px padding and 12px type.

**Status chips ? quiet semantic markers.** A 6px rounded label with a 5px current-color dot uses 4px 8px padding and 11px/500 type. Success, warning, danger and accent each pair colored text with a pale background; dark mode supplies corresponding dark tints. These are informational labels rather than buttons.

**Dialogs and notices ? focused recovery and editing.** Dialogs use a white 26px clipped surface, 26px 28px 20px heading padding, scrollable body and muted divided footer; below 400px corners become 22px and horizontal padding 20px. Connection notices use amber-tinted ground, 14px corners, readable explanatory copy and Retry. Inline notices stay in document flow. App notices use the raised shadow and 13px radius.

## Do's and Don'ts

### Do:

- **Do** use the shared 38px controls and 40px Create pill with the 14px body foundation.
- **Do** preserve one five-item primary pill and the common Accounts/Create menu treatment.
- **Do** use 22px panel corners, 26px balance corners and 24px contextual-menu corners in their established roles.
- **Do** retain visible recovery notices and unavailable amounts when business requests fail.
- **Do** use SVG outline icons and the existing system/Inter font stacks.

### Don't:

- **Don't** replace unavailable financial data with demonstration records or zero balances.
- **Don't** bundle proprietary SF font files or replace the shared type stacks with decorative display faces.
- **Don't** flatten the native rounded controls into square buttons or add competing primary navigation surfaces.
- **Don't** hide the overview Amount or Payment columns to fit mobile; the Travel date column is the one hidden below 768px.

Evidence: `client/src/main.css`, `AdminLayout.jsx`, `DashboardHome.jsx`, `ui/PillNav.jsx`, `ui/Dropdown.jsx`, `ui/CreateMenu.jsx`, `ui/Button.jsx`, and `ui/DataTable.jsx`; product and direction constraints in `PRODUCT.md` and `.impeccable/surfaces/workspace.md`.

## December refinement and sign-in

The monthly statement now shares the financial row with a softly raised, near-white 26px surface. Balance amounts start 18px below their headings; white cards use three soft offset shadow layers. Select calendar, receipt and wallet paths use pale blue fills against blue strokes. Financial tables use blue hover, inset keyboard focus and pressed states without altering row actions.

Sign-in uses a centered 340px column on the workspace ground, 32px SF/Inter heading, branding and a single official Google action. The Google button alone uses licensed Google Sans Medium, official unmodified Google artwork and documented light-theme colors. Error messages stay in flow. Account menus show the authenticated Google name/email and picture when available, with initials as an image-failure fallback.
