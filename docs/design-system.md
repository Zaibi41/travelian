# Travelian design system

**One design system for the public website and the admin** (issue #118; rules in
docs/DESIGN_STANDARD.md). It is being introduced in steps:

1. **One token file (done):** `src/styles/tokens.css` holds every token for both. Type scale,
   control sizes, radii, spacing, focus ring, motion and the airline-logo tile are shared and
   defined once in `:root`. Colours have the public values in `:root` and the admin values in a
   `:root[data-app-theme="admin"]` block with the same names.
2. **One component set (done):** buttons, fields, selects, date picker, cards, badges, tables,
   tabs, dialogs, alerts/toasts, skeletons, empty states and the airline logo live in
   `src/components/ui/` and are used by both. Colours come from the tokens, so the same component
   is blue on the public site and navy/teal in the admin. Admin screens import them from
   `src/components/ui/` directly (issue 289 retired the old admin re-exports); admin-only pieces
   (search form, airport pickers, product tabs, expiry pill) stay in `src/components/admin/ui/`.
3. **Screens moved one by one** in small PRs, with before/after screenshots.

Colours stay separate on purpose: the admin keeps its navy/teal palette and the public site its
blue (Zohaib, 2026-11-11, confirmed 2026-11-21). Unifying them later is a change to one block.
The admin keeps its own layout layer (sidebar, dense tables) in `src/styles/theme.css`.
Public pages that used Tailwind palette or hex colours (group ticketing, flight results, checkout, the Umrah showcase,
the toast) now use tokens holding the exact same shades (issue 289, "Public page colours" in `tokens.css`): surface,
line and ink greys, the included/positive greens, the alert reds, highlight blues and the Umrah navy and green.

## Where things live

| What | File |
| --- | --- |
| Every token, public and admin (colour, type, control heights, radii, shadows, spacing, focus ring, motion) | `src/styles/tokens.css` (`:root` shared + public colours; `:root[data-app-theme="admin"]` admin colours) |
| Admin layout layer (sidebar, header, dense table rows, page padding) | `src/styles/theme.css` |
| Tailwind names for the tokens (additive only) | `tailwind.config.ts` |
| Shared components (public and admin) | `src/components/ui/` |
| Admin-only pieces and the admin names for the shared components | `src/components/admin/ui/` |
| Guard test (sizes, colours, radii, public imports, pinned colours) | `src/styles/admin-type-scale.test.ts` |
| Visual regression (public and admin screenshots) | `e2e/visual.spec.ts`, `e2e/__screenshots__/` |

The admin colours sit under `:root[data-app-theme="admin"]`; `AdminLayout` sets that attribute on
`<html>` while it is mounted, so dropdowns, dialogs and toasts rendered into `<body>` get them too.

## Tokens

### Type (public site's fonts and Tailwind sizes)

Plus Jakarta Sans for headings, Inter for everything else. Nothing smaller than 12px.

| Tailwind | Size | Use |
| --- | --- | --- |
| `text-page-title` | 24px | Page titles (bold) |
| `text-kpi` / `text-kpi-sm` | 24 / 20px | Big and smaller numbers |
| `text-section` | 18px | Section and panel headings (semibold) |
| `text-body` / `text-nav` | 14px | Body, buttons, fields, sidebar |
| `text-label` / `text-table` | 13px | Field labels, table text |
| `text-helper` | 12px | Helper text, tags, badges |

Do not use `text-xs`, `text-sm`, `text-[13px]` or inline font sizes in admin files.

### Sizes, radii, spacing, focus, motion (copied from the public site)

| Token | Value | Tailwind | Public source |
| --- | --- | --- | --- |
| `--control-height` | 40px (44px on touch) | `h-control` | `h-10` buttons, inputs, selects |
| `--control-height-lg` | 48px | `h-control-lg` | search form fields and button `h-12` |
| `--badge-height`, `--badge-padding-x` | 22px, 10px | `h-badge`, `px-badge-x` | badge `px-2.5 py-0.5 text-xs` + border |
| `--radius` | 10px | `rounded-lg` | `--radius` |
| `--radius-md` | 8px | `rounded-md` | buttons, inputs, selects |
| `--radius-field` | 12px | `rounded-field` (also `rounded-xl`) | search fields, cards |
| `--radius-pill` | full | `rounded-pill` | badges, round swap |
| `--card-padding` | 20px | `px-card` | search card sides |
| `--card-gap`, `--section-gap` | 12px | `gap-card-gap`, `gap-section-gap` | search grid `gap-3` |
| `--space-1` … `--space-8` | 4px grid | | Tailwind spacing |
| `--focus-ring-width`, `--focus-ring-offset` | 2px, 2px | `ring-2 ring-offset-2` | every public control |
| `--motion-fast`, `--motion-base` | 150ms, 200ms | `transition-colors` | |

Admin-only layout (`theme.css`): sidebar 248px, sidebar rows 36px, page padding 24px, KPI stripe
4px, and **dense tables** (28px header, 30px rows): the one place the admin is denser than the
public site.

### Colours (admin values, unchanged)

Primary action buttons are teal (`--action-primary` = `--brand-teal` = `#01747E`, Tailwind
`bg-action`); the guard test fails if that changes. Navy (`--brand-navy`, `#00245D`) is the
sidebar, headings, links, active tabs and the remaining filled buttons. Status colours always come
with a text label: critical (red), needs action (amber), fine (green), each with a `*-text` shade
on a `*-soft` background.

Where the public site uses a different colour for the same role (not unified; Zohaib to decide):

| Role | Public site | Admin | Where |
| --- | --- | --- | --- |
| Primary / links / active tab / focus ring (`--primary`, `--ring`) | `217 91% 30%` (#073C92 blue) | navy `216.8 100% 18.2%` (#00245D) | buttons, links, tabs, focus |
| Search button | `--primary` blue (home search) | navy (`--primary`) | Search > Flights / Group Ticketing |
| Primary action button | blue `--primary` (sign-in, search) | teal `#01747E` (Hold, Continue, View booking) | admin actions |
| Teal (`--teal`) | `184 70% 34%` | `184.8 98.4% 24.9%` (#01747E) | accents |
| Page background | `220 20% 97%` | `217 33% 97%` (#F5F7FA) | page |
| Border / input | `220 13% 91%` | `217 30% 90%` (#DEE4ED) | cards, fields |
| Muted text | `220 9% 46%` | `217 12% 42%` (#5E6878) | labels, hints |
| Muted / secondary surface | `220 14% 96%` | `217 33% 95%` (#EEF1F6) | table header, soft fills |
| Accent | `217 91% 95%` / text `217 91% 25%` | `217 60% 95%` / navy | hover, selected rows |
| Warning / success text on fill | white | dark amber / dark green (contrast) | badges |
| Sidebar | `222 47% 11%`, active `217 91% 50%` | navy, active teal | sidebar |
| Shadows, gradients | tinted `222 47% 11%` | tinted navy | cards, hero |

Palette colours kept on older pages (not unified; the guard lists them by file and class, so a new
one fails): Flight Operations status chips (`bg-amber-500/10 text-amber-700`,
`bg-emerald-500/10 text-emerald-700`), Wallet "Pending verification" (`text-amber-600`), Provider
Systems "Group Ticketing" badge (`border-blue-200 bg-blue-50 text-blue-700`, icon `text-blue-600`),
Booking Requests age badge (`bg-amber-500 text-white`). Moving them to the status tokens would shift
their shade slightly, so it waits for the colour decision.

Inside the admin itself, filled buttons are still of two colours: teal for the main actions
(Hold, Continue at new price, Search again, View booking, Book) and navy for the rest (Save, Add
Customer, Search flights / Search group fares). Unifying them is a colour decision, so it is left
as it is.

## Shared components (`src/components/ui/`)

Files are in `src/components/ui/` unless the row says `admin/ui`. Admin and public screens import
them from there.

| Component | File | Use it for |
| --- | --- | --- |
| `Button` (`primary` action colour, `default` primary, `secondary`, `outline`, `ghost`, `danger`/`destructive`, `link`; public sizes `default` 40px, `sm` 36px, `lg` 44px, `icon`; token sizes `control` 40px/44px on touch, `control-sm` 36px, `control-icon`, `search` 48px). Admin screens use the token sizes (`control` for a normal button). | `button.tsx` | every button; `primary` for the one main action on an admin screen |
| `Input`, `Textarea`, `FieldShell` (label above, leading icon, hint, error), `FieldLabel`, `describedBy`, `FormCard`, `FormRow` | `field.tsx` | forms and filters |
| `LabeledSelect` (label above), `FilterSelect` (compact "Date All ▾") | `labeled-select.tsx`, `filter-select.tsx` | selects |
| `DayFirstDateField` ("24 Nov 2026", typed day first or picked; value stays ISO; `variant="search"` for the search look) | `day-first-date-field.tsx` | every date |
| `TabLinks` (page tabs, each a URL) | `tab-links.tsx` | Bookings, booking detail, Customers |
| `SearchProductTabs` (Flights, Group Ticketing, Hotels, Umrah with the public icons) | `admin/ui/search-form.tsx`, `admin/ui/product-tabs.ts`, `UmrahIcon.tsx` | Search |
| `RouteRow` + `SwapButton` (From, round outlined swap, To; stacks below 900px with up/down arrows), `AirportLines`, `SelectedAirportCard` (two-line airport card), `SearchSubmitButton` (magnifier), `FieldLabel`, `SEARCH_FIELD`, `AIRPORT_FIELD` | `admin/ui/search-form.tsx` | search forms |
| `AirportCombobox` (free airport search), `SectorAirportSelect` (only the given sectors) | `admin/ui/AirportCombobox.tsx`, `admin/ui/SectorAirportSelect.tsx` | From / To |
| `Chip` (pressed state) | `feedback.tsx` | Suggested routes, quick filters |
| `StatusBadge` (critical / needs action / fine, always with text), `Tag` (neutral, navy, teal) | `status-badge.tsx` | statuses and labels |
| `Notice` (info, critical, action, fine), `Panel`, `PanelHeader`, `EmptyState`, `LoadingCards` | `feedback.tsx` | notices, cards, empty and loading states |
| Class builders: `buttonVariants`, `chipClass`, `TABLE` (dense table classes), `describedBy`, `DIALOG_PANEL` | `button.tsx`, `classes.ts` | custom buttons, chips, tables, field descriptions |
| `Dialog` … and `PanelDialogContent` (max 85% of the viewport, scrolls inside, rounded-xl; the admin's `DialogContent`) | `dialog.tsx`, `panel-dialog.tsx` | every dialog |
| `SimplePagination` (Previous, "Page 2 of 5", Next; the admin's `Pagination`) | `simple-pagination.tsx` | paged lists |
| `Checkbox`, `Switch`, `RadioGroup` (the shared Radix primitives the public site also uses) | `checkbox.tsx`, `switch.tsx`, `radio-group.tsx` | choices and toggles |
| `Card` … (admin cards add `rounded-xl`; admin `CardTitle` `font-display text-section`, `CardDescription` `text-body`), `Label` (13px, in `field.tsx`) | `card.tsx` | drop-ins for the older pages that used the shared ui/card and ui/label |
| `AirlineLogo` (one tile for the public site and the admin; IATA code badge 12px when there is no logo) | `airline-logo.tsx` | flight results, booking pages |

Cards are `rounded-xl border border-border bg-card px-card py-3.5 shadow-card` (or `Panel`).

Search and filter fields share one look across the admin (`SEARCH_FIELD`: 56px, rounded-xl, soft
fill, darker border): the Search forms, the Bookings filters and the Customers & Travelers search.
The Search forms put every field and the button on one line when the form is wide enough
(`.admin-search-fields` in `theme.css`, a container query on the form's own width): dates and the
button have compact fixed widths and From / To take the rest. One line only while From and To stay
about 260px each, so a chosen airport's full name still fits in two lines: Group Ticketing (From,
swap, To, Departure Date, search; Airline and Adults sit on the top row) from 930px of form, which
is a 1280px screen; Flights from 1080px of form (a 1440px screen, or 1280px with the sidebar
collapsed); below that, From / To on one row and the rest under them.
Select, badge, tabs, table, tooltip, popover and dropdown menus are the shared Radix primitives in
`src/components/ui` (the same components the public site uses, so the same look); admin pieces
wrap them where the admin needs its own size or label (`FilterSelect`, `LabeledSelect`, `Tag`).

Every admin screen uses this system: the main screens (sign-in is the public page; Dashboard,
Search, Bookings list and detail, hold form and result, Customers & Travelers, header, sidebar,
profile dialog, access denied) and the older pages (Agencies, Packages, Users, RBAC, Hotels and
Flights inventory, Flight Operations, Booking Requests, Wallet, Payments, Coupons, Blog,
Notifications, Announcements, Settings, Provider Systems, Group Ticketing collections, Reports,
Customer portal, roadmap placeholders).
Header and sidebar are structural and keep their own layout.

## Rules

1. Admin files use tokens only: no hex / `rgb()` / `hsl()` colours, no Tailwind palette colours
   (`bg-amber-500`), no arbitrary pixel font sizes, no arbitrary radii, no imports from public
   folders. The guard test enforces it for `src/components/admin/**` and the main admin pages.
2. Do not change a colour value without Zohaib's decision; the guard pins the main ones.
3. Status colour always with text. Money shown as "Rs". No supplier names or environment
   variable names in anything shown to users.
4. Public site: read it, never edit it for admin work. Its screenshots in `e2e/visual.spec.ts`
   must stay identical.
5. Anything shown must still pass `e2e/admin-type-scale.spec.ts` (sizes, no sideways scroll).

## Adding a token or a component

- **Token:** add it to `src/styles/tokens.css` (`:root` when shared, the admin block for an admin colour; with a comment saying where the value comes
  from), add a Tailwind name in `tailwind.config.ts` only if needed (new name, never change an
  existing one), and teach `cn` the name in `src/lib/utils.ts` if it is a size or radius.
- **Component:** add it to `src/components/ui/` (shared) or `src/components/admin/ui/` (admin only), built from the tokens, with a unit test in
  `admin-ui.test.tsx` (or its own test file), and list it in the table above. Replace one-off
  copies in admin screens with it.
- Run `npx vitest run`, `npx playwright test e2e/admin-*.spec.ts e2e/visual.spec.ts`, and update
  the admin screenshots only for an intended change (`--update-snapshots`, then review the images).
