@AGENTS.md

## Change discipline
- Change only what the task asks for. Do not redesign, move, rename, restyle or remove any existing control, layout, text or behaviour that the task does not name. Unasked changes create rework.
- If it was not asked for, do not change it, even if it looks like an improvement, a cleanup or a fix you noticed on the way. Mention it in your reply instead and let the user decide.
- Watch for ripple: before editing a shared component, style, token, hook, type or API call, check where else it is used. If the edit would change any screen or flow the task does not name, scope the change to the asked screen (prop, variant or local style) or stop and ask.
- If a change seems to need a wider UI or flow change, stop and ask before doing it; list the extra change and why.
- When a task touches a screen, render it before and after and compare; anything that differs and was not asked for is a regression to revert.
- Approved layouts are the reference. Flights search uses the two-line form: line 1 = trip type segmented control (One-way | Round-trip | Multi-city), Travelers dropdown, Cabin dropdown; line 2 = From, swap, To, Departure date, Return date (Round-trip only), Provider, Search flights. Keep approved layouts unless a task says otherwise.

## UI rules (Design Standard)
Full standard: docs/DESIGN_STANDARD.md. It applies to the public site and the admin; follow it in all UI work.
- Every screen answers: Where am I? What can I do here? What happens next? One primary action per view.
- Spacing on the 4/8px grid; 12 columns desktop, 4 mobile; touch targets at least 44×44px.
- Two fonts (Plus Jakarta Sans headings, Inter text); weights 400/500/700; body 14–16px, line height 1.4–1.6, reading text 50–75 characters per line; nothing under 12px (admin tables/labels may use 13px). One H1 per page, headings in order.
- Colour 60-30-10 (neutral / supporting / brand+CTA), tokens only; semantic success green, warning amber, error red, info blue, always with an icon or text; contrast 4.5:1 text, 3:1 large text, icons and UI borders.
- Every interactive element has default, hover, visible keyboard focus, active, disabled, loading and error states; transitions 150–300ms; respect prefers-reduced-motion.
- Confirm destructive actions; errors say what went wrong and how to fix it.
- Test 390 / 768 / 1440 and wide screens with long names, empty, loading (skeleton after 1s) and error/offline states.
- Public SEO: unique title, description and canonical per page via `<SEO>`; checkout, account, My Bookings, sign-in and admin are noindex (src/lib/private-paths.ts + public/robots.txt). Static public pages are prerendered (PRERENDER_ROUTES in scripts/prerender.mjs, preloads in src/pages/public/prerendered-pages.ts); keep exactly one h1 on them or the prerender step fails.

## Verify before saying it is done
- Check the change on the real screen the user sees (browser, production after deploy), not only the API response or the tests. Do this for every screen the issue names: public site, admin and agency.
- Do not trust an issue's "where to look" or "nothing hard-coded" notes. Search both repos for the old value in every form (for 15 minutes: `15`, `900`, `TTL`) and follow the value from the API to the screen.
- Check every line of the issue's Wanted and Test sections, and report each as checked or not checked.

## Customer documents
All customer-facing documents (quotations, invoices, itineraries, vouchers, receipts) use ONE shared design on every surface. Visual reference docs/design/documents/; match layout, fonts, colours, spacing, tables. All documents render from the single shared module (gateway app/documents/: templates + one stylesheet); never a separate template, inline style or one-off layout elsewhere. PNG and PDF come from the same HTML template; the website shows the gateway's HTML. Letterhead: issuing agency's logo, name, tagline, contacts for B2B; Travelian's for its own; only these change. Never supplier names, cost or markup. Hide sections with no data. Vouchers and receipts have no reference yet: don't redesign them without one. Design changes are made once in the module; a design differing from the reference needs the owner's OK first. Add/update snapshot tests per document type.
