# TRIAD overhaul audit

Status date: 2026-12-16. Scope: the shipped single page app at
version `20261216e`, 273 tests passing, Direction C dark with
Direction B light. No framework rewrite. Typed record semantics,
glass surfaces and the no visible hyphen rule are preserved.

Official Centaur documentation is https://docs.centaur.io. The
API base is https://api.centaur.io/v2. No other Centaur docs
host is referenced anywhere in the product, and
`CENTAUR_API_BASE` is now allowlisted to that host so the server
key can never be sent elsewhere by configuration.

## Reproduced evidence

Each finding below was reproduced against the pre overhaul code
or payloads before it was fixed, not inferred from reading alone.

### P0, wrong on screen

1. Overview section titles rendered the literal text
   `{sectionIcon('discover', 42)}` and eleven siblings. Twelve
   template interpolations in `viewOverview` were missing the
   dollar sign, so the 3D glass icons never rendered there and
   raw code showed to the user. Reproduced by scanning
   `public/app.js` for `{sectionIcon` not preceded by `$`:
   lines 1695 to 1729 in the old file. Fixed, and a regression
   test now scans for the pattern.
2. The freshness pill only ever read Live data or Sample data,
   based on payload generation time. A live payload built from
   an hour old component calculation still read Live. Reproduced
   in `setMode`, which ignored component calculation times.
   Fixed: the pill reads Live, Delayed, Stale or Sample from
   the oldest component calculation, says partial when views
   are missing, and repaints on a timer.

### P1, misleading numbers and weak guards

3. Quick row scores claimed coverage of 6 signals. Quick rows
   never read theses, so the honest denominator is 5. Reproduced
   in board and shaped signal rows, which carried `coverage`
   with no denominator while the UI printed of 6. Fixed in the
   payload (`coverageTotal: 5` with a basis) and the UI.
4. Overview counts were capped row counts presented as universe
   counts. Crowded, disagreement and thesis counts are among
   rows returned in the read. Fixed with `countsAmongReturned`,
   a `countsBasis` string and metric definitions on Overview.
5. Overview and board `calculationAt` took the first available
   view time, so freshness rested on a convenient component.
   Fixed: `freshnessSummary` reports oldest and newest
   component times, available views of six, partial state and
   level, and `calculationAt` is the oldest.
6. Score components counted as present without their required
   fields. A crowding row with no net, specialists with zero
   count, leaders with zero count, momentum rows with no delta
   or movement, and invalid direction strings could all inflate
   coverage or pick a crowd side. Fixed: present only with
   required fields, directions validated as long or short.
7. Trader labels could rest on `positionsCount` when the scored
   count was absent, and a win rate of 150 was clamped to 100
   instead of invalidated. Reproduced in `assessTrader`. Fixed:
   Proven and every label rest on scored calls only, and a win
   rate outside 0 to 100 invalidates the win rate.
8. Record normalization accepted zero, negative and float ids,
   and positions and trading events with no valid direction.
   Fixed: ids must be positive integers, direction must be long
   or short on all three record kinds.
9. The avatar cache was bounded by entry count only. Five
   hundred images near the 2MB cap could hold about 1GB. Fixed
   with a 32MB total byte budget and least recently used
   eviction. Oversized single images are served, never cached.
10. `/api/ai` had no tighter rate bucket while `/api/agent`
    did. Fixed: both Guardian paths share the 30 per minute
    tighter bucket pattern.
11. `CENTAUR_API_BASE` accepted any HTTPS host, which would
    receive the API key. Fixed: allowlist `api.centaur.io`,
    local stub over HTTP for tests, documented default
    otherwise.
12. `/api/health` always reported `ok: true`. Fixed: `ok` and
    `status` reflect upstream state as known in process, with
    an `upstream` block. HTTP stays 200 so platform health
    checks keep the process alive while fields tell the truth.

### P2, product gaps

13. Navigation groups did not match how a person moves:
    Overview, then Discover Traders, Assets and Opportunities,
    then the intelligence engines, then Research, then the
    Workspace. Fixed with that information architecture,
    breadcrumbs on every route, and every existing deep link
    still working, including trader, asset, thesis and compare.
14. The promise line differed across Overview, metadata and
    footer. Fixed to one exact line everywhere: Three
    intelligence engines. One clearer view of the market.
    Supporting line: Evaluate the trader, the positioning and
    the thesis before you copy a trade.
15. Search had categories, debounce and keyboard support but no
    recent searches and no highlighted matches. Fixed: recent
    searches on this device with clear, matched text marked.
16. Nothing could be saved. Guardian answers and reports now
    save to Saved Research on this device, with copy, remove
    and a link back to the source view. Guardian answers also
    copy and export as markdown, and carry a structure note:
    direct answer, checked claims, sources, sample and period,
    limits and updated time.
17. Alerts were preference derived only. Custom crowded
    threshold rules now exist with armed and triggered status,
    last triggered time, re arming below the threshold, and a
    create and delete form. Delivery stays honest polling on
    refresh. No realtime, email or push is claimed.
18. SignalProof never named its missing metrics. A metric
    coverage panel now lists sample, win rate, median and
    Sharpe when present, and profit factor, maximum drawdown,
    holding period and total return as Unavailable when the
    record carries none. Unavailable is never rendered as zero.
19. CrowdShift counts carried no denominator warning. The view
    now states counts are tracked traders, not capital, the
    denominator is returned traders, and which periods are
    supported: seven day change for Trending and Early
    Opportunities, current snapshots for the other four views.
20. Thesis ranking read as quality. Radar and detail now state
    importance is a ranking score and backer count is
    popularity, not correctness and not a probability, with a
    lifecycle strip: voiced, backed, challenged, merged or
    closed by status.

### P3, polish and drift

21. Accent moved to institutional blue `#568CFF` on dark, with
    restrained glass on chrome and panels, tabular numbers on
    metrics, and breadcrumb and metric definition styles.
    Light keeps a darker blue for contrast on white.
22. Brand set completed: `logo-3d.svg` derived from the
    metallic mark with extruded depth, flat mono, app icon and
    favicon inventoried in docs/brand-guidelines.md.
23. No end to end smoke existed. `npm run smoke` boots a
    sample server and checks the shell, health, overview
    freshness and denominators, verdict, discover, assets,
    theses, search, Guardian and brand assets.
24. Docs drift: README promise, test count claim and feature
    list, architecture view list and metric methodology were
    updated. Historical design review keeps its dated palette
    and nav description as a record of that pass; this audit
    supersedes it for current state.
25. Version bumped to `20261216f` on every versioned asset and
    the service worker cache to `triad-shell-v5`, so no client
    keeps stale code from the previous build.

## Completed in this pass

- Information architecture, breadcrumbs, Opportunities and
  Saved Research routes, existing links preserved.
- Exact promise and supporting line on Overview, metadata,
  boot shell and footer.
- Overview metric definitions with denominators named.
- Persistent Live, Delayed, Stale, Sample and partial pill
  from oldest component age.
- Search recent searches, highlighted matches, categories,
  debounce and keyboard retained.
- Saved research and custom alert rules in the store with
  sanitize, create, save, remove and delete, plus UI.
- Guardian copy, save, export, structure note, trimmed
  generated time and period.
- SignalProof metric coverage and methodology, CrowdShift
  denominator and supported periods, thesis lifecycle and
  scoring transparency.
- Lane B guards: freshness, counts among returned, quick
  denominator, component required fields, scored count and
  win rate validation, record id and direction rejection,
  avatar byte bound, AI rate bucket, base allowlist, health
  upstream status.
- Brand guidelines, 3D logo asset, design tokens, smoke
  script, overhaul tests.
- Screenshot QA with the existing theme script: overview,
  opportunities, saved, alerts, Guardian, CrowdShift and
  ThesisRadar at 390 and 1440 widths in dark and light,
  28 combinations, zero overflow, zero page errors.

## Unavailable, stated plainly

- Profit factor, maximum drawdown, holding period as a
  record measure and total return are not in the retrieved
  Centaur record shape used here. They read Unavailable.
  Holding duration from closed position timestamps exists in
  Trader DNA when close times are present; that is a derived
  duration, not a record holding period field.
- Capital weighted positioning is unavailable. Records carry
  trader counts, not position sizes or dollars.
- Thesis importance and backer trend over time are
  unavailable. Current values only; no growth or decay is
  calculated without history.
- Realtime alerts, email and push delivery do not exist.
  Alerts derive on refresh and on Check now.
- Account sync is schema only. Saved research, watchlists
  and alert rules persist on this device.
- Live verification in this pass was sample mode only. The
  deployed live service was not rechecked from here, and no
  live numbers are claimed in this audit.

## Lane A remaining fixes, version 20261216g

Status: 303 tests passing, lint clean, smoke 23 of 23, evidence
script clean. Screenshot QA in docs/screenshots/lane-a: overview,
Guardian, alerts, settings, reports and watchlists at 320, 390, 768
and 1440 widths in dark and light, 48 combinations, zero overflow,
zero page errors. Sample mode only, as above.

- Watch identity is canonical: an asset watch stores the exact slug
  as its key with the ticker alongside. Alerts match either name,
  slug first when both sides know it, so same ticker records never
  cross alert. Alert and watchlist hrefs carry the slug. Legacy
  ticker only and slug only items migrate on load, dedupe, and heal
  into one entry on the first refresh that carries both names.
  `isWatched` matches either name.
- Degraded Overview: a failed component read named in
  `signalErrors`, `thesesAvailable` false, or a recent activity
  error now raises a banner naming the missing parts, and the
  crowded, disagreement and thesis metrics read no data, never
  zero. Empty states name the failure instead of claiming none.
- Intro and guide no longer fight: the guide waits for the intro
  gate, and opening the guide dismisses the intro. The boot shell
  reads Reading records with a status role.
- Collapsed navigation links and the guide button carry aria
  labels, since their text labels hide when collapsed. The command
  palette focus trap includes its close button, and Enter on a
  focused button stays a click. Guardian conversation is a section,
  leaving one main landmark. Route changes land focus on the new
  heading; the blanket aria live region on main is gone.
- Primary buttons: white text on gradient stops #1d4ed8 and
  #6d28d9 in both themes, 6.70 and 7.10 to 1, hover darkens.
  A test recomputes AA from the shipped stops.
- The Settings alert timer is wired: watched assets check on the
  interval while the tab is visible, pause hidden, and check on
  return when due. Copy states plainly that alerts derive from
  watched assets only; trader and thesis watches do not alert.
  The watch toggle keeps its icon and pressed state after a tap.
- Report type filters sections: positioning, thesis and trader
  reports carry only their own sections plus Reading and Data
  limits. Search gains a Views category and Calculated labels on
  verdict, score and trader label numbers, in the palette too.
  A Guardian preset question from a link waits for an explicit
  tap, since it can add to a watchlist; retrieved history is kept.
- Version bumped to `20261216g` on every versioned asset and the
  service worker cache to `triad-shell-v6`.
