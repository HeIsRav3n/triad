# TRIAD design review and implementation report

Date: 2026-12-16, deadline day. Sample mode screenshots, live mode uses the
same shell with real Centaur records and the Live pill.

Skills applied as constraints, read before building: frontend-design,
ui-ux-pro-max, web-design-guidelines, emil-design-eng, and
design-taste-frontend read only with its hook and scripts never run.
Emil rules shaped motion: one orchestrated brand moment, no animation on
the keyboard command palette, transform and opacity only, custom ease out
curves, press scale 0.97, hover gated to fine pointers, reduced motion
keeps comprehension and removes movement.

## Stack deviation, honest

The prompt asked for Next.js App Router, TypeScript, Tailwind, shadcn/ui,
Supabase, Recharts, Three.js or React Three Fiber, and Framer Motion or
GSAP. TRIAD shipped this pass on its existing zero dependency Node app
instead. Reasons: the challenge closes today 2026-12-16 23:59 UTC, the
Vercel team is blocked by an unpaid invoice, the shadcn skill was skipped
by user choice, and a rewrite would have risked the verified Centaur
integration, 58 existing tests, three layer labelling and sample or live
honesty for framework cosmetics. Supabase schema already ships in
`supabase/migrations/20261216000000_triad.sql` and the app runs fully
without it. Migration options and order live in
`docs/stack-migration-options.md`. Three.js was not added: the metallic
emblem, light sweep and engine convergence are SVG and CSS transforms,
GPU friendly, lazy by construction, static under reduced motion, and the
app stays fast with motion disabled.

## Brand identity

Original symbol: three machined segments form one triangle with corner
gaps and a central node. Teal segment SignalProof, blue CrowdShift,
violet ThesisRadar. Silhouette reads at favicon size and in monochrome.

Assets in `public/brand/`:

- `logo-primary.svg` symbol, wordmark, Powered by Centaur line
- `logo-mono.svg` currentColor monochrome
- `logo-icon.svg` sidebar icon, wired in the shell
- `favicon.svg` wired as site icon
- `app-icon.svg` rounded square app icon, wired as touch icon and og image
- `logo-metallic.svg` brushed titanium gradients, blue violet edge light,
  soft shadow, wordmark
- `logo-animated.svg` segments assemble, blue light sweep, node and
  wordmark reveal, settles stationary, static under reduced motion

The app intro plays the animated emblem once per session for about 1.7
seconds and completes on its own, never under reduced motion. Escape is
the quiet keyboard exit; there is no visible skip control.

## Design system

Exact palette tokens in `public/styles.css`: background #080B12,
secondary #101522, card #151C2B, elevated #1B2435, accent #448AFF,
positive #20C997, negative #FF5C70, AI accent #A78BFA, primary text
#F4F7FC, secondary text #929DB0, borders #273145. Spacing, radius,
shadow, focus ring and motion tokens beside them. Inter or Geist first in
the interface stack with system fallbacks, Geist Mono or IBM Plex Mono for
scores and sync time, tabular numerals everywhere numbers matter. No web
font download, so first paint never waits on a font host.

## Shell

Grouped sidebar exactly as specified: Overview Dashboard; Intelligence
Discover Traders, SignalProof, CrowdShift, ThesisRadar, Asset Explorer;
Research TRIAD Intelligence, TRIAD AI, Evidence Explorer, Reports;
Personal Watchlists, Alerts; System Settings. Minimal stroke icons,
animated collapse with tooltips when collapsed, workspace selector that
navigates to research, watchlist or evidence focus, mobile drawer with
scrim plus five item bottom nav. Topbar: global search with results,
command palette on Ctrl or Cmd K with arrow keys and Enter across views,
assets, traders and theses, honest Sample or Live pill that never claims
live when disconnected, last sync time, refresh with progress and toast,
alerts badge, avatar menu with data status and real destinations and no
fake account.

## Route by route review

Screenshots: `docs/screenshots/design-review/desktop-*.png` at 1440 by
1000 and `mobile-*.png` at true 390 by 844 device emulation, 17 routes
each, overflow measured zero on every route both sizes. Findings fixed
during the pass are noted per route.

- Dashboard: header "Market intelligence, without the noise." with the
  specified subtitle, second opinion hero retained, metric strip only
  from retrieved or labelled sample counts with source under each number,
  engine convergence visual, editorial panels at varied widths for
  positioning, smart against crowd, trending, early, specialists, leaders
  book, trader activity, emerging theses, evidence and watchlist. Fixed:
  metric source wrapping, convergence scale, sidebar label truncation.
- Discover Traders: search, sort, skill rows, watch actions, label rules.
- SignalProof: directory, trader check, receipts profile with windows,
  bias bar, best and worst calls, methodology note, compare.
- CrowdShift: all six Position Intelligence views named as documented
  with endpoint and calculation time, quick scores labelled calculated.
- ThesisRadar and thesis detail: bullish and bearish columns, filters,
  must be true, wrong if, backers, importance named as a Centaur metric,
  context check labelled interpretation with citations.
- Asset Explorer and asset page: consolidated sections 01 asset overview,
  02 trader intelligence, 03 market positioning, 04 trading theses, 05
  supporting evidence, 06 historical developments, 07 TRIAD AI analysis,
  verdict with gauge and components inside. Fixed: empty stacked section
  headings became a three card strip.
- TRIAD Intelligence: convergence visual, report with executive reading,
  positioning, theses, evidence, coverage, methodology, print and copy
  link actions that work.
- TRIAD AI: suggested questions from retrieved examples, grounded answers
  with interpretation badge and cited verified records, refusal on thin
  evidence, no oversized bubbles. Fixed: long suggestion chips wrap.
- Evidence Explorer: feed, events and messages as verified records,
  filters, sanitized source text.
- Watchlists, Alerts, Reports, Settings: create, rename, delete, remove,
  preference toggles, mark read, report generation with print, data
  status, three layers, six views, pending positioning note, auth
  distinction. Every button audited: no placeholder links, no decorative
  dead buttons, enforced by `test/design.test.js`.
- Compare, trader profile, thesis detail: covered above, screenshot
  checked both sizes.

States: skeleton loading with status text, honest empty states, error
card that never dresses failure as data, success toasts on refresh and
copy confirmations inline, disabled refresh while running, visible focus
rings, 44 pixel minimum touch targets on primary controls.

Motion: sidebar transition, staggered card entrance under 150ms total
delay, positioning and component bars reveal, gauge needle transition,
search and palette instant for keyboard speed, avatar menu origin aware,
toast enter and exit, convergence flow lines restrained, all movement
removed under prefers reduced motion.

## Deliverables checklist against the prompt 20

1. Complete visual identity: done, symbol, palette, type, motion.
2. Primary SVG logo: done.
3. Monochrome logo: done.
4. Animated 3D logo: done as metallic SVG animation, deviation noted, no
   Three.js dependency.
5. Application icon and favicon: done, wired.
6. Full design system: done, tokens in CSS.
7. Premium dashboard: done.
8. SignalProof: done.
9. CrowdShift: done, six views.
10. ThesisRadar: done with detail.
11. Asset Explorer: done, sections 01 to 07.
12. TRIAD Intelligence: done.
13. TRIAD AI: done, grounded with citations.
14. Responsive application shell: done, drawer and bottom nav.
15. Reusable component library: partial by design, shared row, card, pill,
    badge, panel and form components in one client module, no framework
    component package until migration.
16. Motion system: done, tokens and reduced motion.
17. Functional Centaur integration: done previously, preserved, key
    server side with x-api-key, MCP OAuth distinction documented.
18. Supabase integration: schema shipped, app runs without it, live
    account persistence is the migration step, not claimed as live.
19. Testing suite: 61 tests including brand, token, shell and dead link
    checks, evidence script passes.
20. Documentation: this review, README capability matrix, demo script,
    stack migration options.

## Remaining honest gaps

Live deployment, demo video and submission are operator gates outside
this pass. Historical positioning charts depend on Centaur history reads
not yet confirmed, so the asset page shows calculation times and report
history instead of inventing a series. Conversation history for TRIAD AI
persists per session in the view, account level history waits on Supabase
auth. None of these are dressed up as done in the product.
