# TRIAD stack migration options

Written 2026-12-16, deadline day. Plan only, no code changed by this document.

## Where TRIAD stands now

- Zero-dependency Node app, Node 20+, `npm start` runs `src/server.js`.
- About 2,100 lines of server logic (`centaur.js`, `score.js`, `trader.js`,
  `ai.js`, `report.js`, `webhooks.js`, `sample.js`, `server.js`) and about
  1,450 lines of client (`public/app.js`, `styles.css`, `index.html`,
  `store.js`).
- 58 tests across `test/score.test.js`, `trader.test.js`, `server.test.js`,
  `platform.test.js`, `layers.test.js`, plus an evidence script.
- Centaur REST is server-side only, `x-api-key` header, key from
  `CENTAUR_API_KEY` env var, never in client code or responses. MCP would use
  OAuth, TRIAD uses REST and claims no OAuth flow.
- 21 JSON endpoints already form a clean API surface: `/api/health`,
  `/api/overview`, `/api/board`, `/api/verdict`, `/api/traders`,
  `/api/trader`, `/api/discover`, `/api/compare`, `/api/crowdshift`,
  `/api/assets`, `/api/asset`, `/api/theses`, `/api/thesis`, `/api/search`,
  `/api/intelligence`, `/api/report`, `/api/ai`, `/api/evidence`,
  `/api/evidence-explorer`, `/api/webhook-status`, `/api/webhooks/centaur`.
- Supabase schema already shipped as
  `supabase/migrations/20261216000000_triad.sql` (profiles, watchlists,
  saved items, alert preferences, reports, AI conversations, RLS owner
  policies). The app runs fully without it today, persistence is localStorage.
- `render.yaml` Blueprint ready: free Node service, health check
  `/api/health`, key set in Render dashboard.
- Constraints: deadline today 2026-12-16 23:59 UTC, Vercel blocked by an
  unpaid $40 invoice, Render available, shadcn skill skipped by user choice
  after execution-risk checks.

The key insight: the hard, judged part of TRIAD is already framework
independent. Scoring, trader skill, Centaur client, grounded AI, reports and
webhooks live behind JSON endpoints. Any frontend, including Next.js, can
consume them unchanged. A rewrite therefore buys presentation and ecosystem,
not intelligence, and presentation is exactly what the current design pass
is upgrading in place.

## Option A: submit current app, migrate after the deadline

Ship what is tested. Deploy on Render, record demo, post, DM, then migrate
with no clock pressure.

- Effort before deadline: zero migration effort. Remaining work is repo
  creation, push, Render deploy with key, live verification, README proof
  block, demo, X post, DM.
- Risk to deadline: lowest of all options. Nothing new can break.
- Reuses: everything, as is.
- Rewrites: nothing now.
- Deploy: Render Blueprint, already written.
- Auth/Supabase: not needed for submission, no fake auth. Schema ships in
  repo as roadmap proof.
- shadcn: not used, design system is hand-built tokens.
- Three/R3F: lightweight SVG/CSS metallic logo and motion, reduced-motion
  safe, no continuous rendering.
- Cost: judges see a hand-rolled frontend. Mitigated by the design pass,
  capability matrix, three-layer labelling and 58 tests. Framework choice is
  not in the Centaur rubric; Centaur data driving it, originality, working
  live end to end, docs and demo are.

## Option B: parallel Next.js frontend consuming the existing TRIAD API

Keep the Node service as the API on Render. Build a separate Next.js app
that fetches the same 21 endpoints, deploy it as a second Render service,
and only cut over if it reaches parity before the deadline. Current app
stays live as fallback throughout.

- Effort: 6 to 10 focused hours for parity across 12-plus views, realistically
  more with charts and polish. That exceeds the safe window left today once
  deploy, demo and submission are counted.
- Risk to deadline: medium. Parallel build cannot break the submission if
  discipline holds, but it splits attention on the one day attention is the
  scarce resource, and a half-parity frontend tempts a risky late cutover.
- Reuses: all server logic, scoring, tests, endpoints, Supabase schema,
  design tokens and logo assets. API contract is already JSON with layer
  provenance, so the frontend is pure presentation.
- Rewrites: every view in React, routing, data fetching, charts in Recharts,
  state for watchlists/alerts.
- Deploy without Vercel: Next.js standalone output on Render as a Node
  service, `next start`, env var pointing at the API service URL. Works, but
  two free services both sleep after 15 minutes idle, so first load can wait
  on two cold starts. Acceptable for judges if the API is warmed, ugly if not.
- Auth/Supabase: add `@supabase/supabase-js` and `@supabase/ssr`, magic link
  or OAuth, run the shipped migration, move watchlists/alerts/reports from
  localStorage to tables behind RLS. Half a day done properly, including
  session handling and migration of existing local data.
- shadcn without the skill: fully possible manually. Init Tailwind, copy
  component source from the shadcn/ui repo by hand (button, card, table,
  tabs, dialog, command, skeleton), wire `cn()` and CSS variables to TRIAD
  tokens. The skill only automates this; skipping it costs time, not
  capability. Budget extra hours for manual composition and theme mapping.
- Three/R3F: `@react-three/fiber` plus `drei`, lazy-loaded metallic emblem
  scene, static SVG fallback, reduced-motion gate. Half a day for a logo
  moment that the SVG version already approximates.

Verdict: the right architecture, the wrong day. This is Option D executed
early under pressure.

## Option C: full rewrite before the deadline

Next.js App Router, TypeScript, Tailwind, shadcn/ui, Supabase Auth and DB,
Recharts, React Three Fiber and Framer Motion, all before 23:59 UTC today,
replacing the Node app entirely.

- Effort: 2 to 4 days for one builder at quality, based on 12-plus views,
  21 endpoints to reimplement as route handlers or server actions, auth,
  persistence, charts, 3D and motion. Compressed into hours it means
  cutting views, tests or honesty features.
- Risk to deadline: highest. Every verified behaviour (weak-source cap,
  quick-score labelling, three-layer provenance, webhook HMAC, sample/live
  honesty, leaders-book no-limit trap, messages join trap) must be
  re-proven in new code. The 58 tests do not transfer automatically;
  TypeScript types must be written for Centaur shapes that are only partly
  documented. A single broken live path at demo time costs the whole entry.
- Reuses: scoring formulas as reference, Supabase schema, design tokens,
  logo, docs. Code reuse is low because language and framework both change.
- Rewrites: effectively everything.
- Deploy without Vercel: Render Node service running Next standalone.
  Feasible, but first deploy of a brand-new stack on deadline day, with
  build times and env wiring unproven, is where submissions die.
- Auth/Supabase: full integration under time pressure, the classic source
  of last-hour lockouts and RLS mistakes.
- shadcn: manual, as in Option B, plus Tailwind theme work, all on the clock.
- Three/R3F: adds bundle weight and GPU risk on judge devices for a logo
  moment, against the prompt's own performance rules.

Verdict: reject for today. It trades a working, tested, live-verified
product for a prettier unknown, and the rubric does not reward framework
names.

## Option D: Node API plus Next.js frontend hybrid, long term

Option B done properly after the deadline, as the permanent architecture.
Node service owns Centaur integration, scoring, AI grounding, reports and
webhooks. Next.js owns presentation, routing, SEO-friendly public pages,
Supabase Auth sessions and R3F moments. Shared design tokens and logo
assets, API contract versioned.

- Effort: 3 to 5 days to parity plus auth and persistence, spread safely.
- Risk to deadline: none, starts after submission.
- Reuses: everything server-side, all tests, schema, tokens, brand.
- Rewrites: presentation layer only, once, at quality.
- Deploy: two Render services, or one if the Next app proxies API calls
  server-side to keep the key and CORS simple. Paid tier removes sleep when
  real users arrive. Vercel becomes optional later if the invoice is paid,
  never a dependency.
- Auth/Supabase: as Option B, done with time for RLS tests and localStorage
  data migration.
- shadcn: manual component adoption, themed to TRIAD tokens, no skill
  required. Revisit the skill decision later if desired.
- Three/R3F: lazy emblem scene and engine-convergence visual, static
  fallbacks, reduced-motion respected, bundle budget enforced.

Verdict: recommended destination.

## Recommendation

**Option A today, Option D after.** Submit the tested app on Render, then
migrate presentation to Next.js against the unchanged API.

Reasoning: the judged assets are the second-opinion mechanism, verified
Centaur integration across all six Position Intelligence views, three-layer
honesty, and a working live demo. All four exist now and none improves by
changing framework today. The prompt's stack list is a means to premium
quality, not the quality itself; the design pass is delivering that quality
in place. Migration after the deadline converts a gamble into an upgrade,
and the existing endpoint surface makes it a frontend-only project.

If the user still wants visible Next.js before judging, the safe compromise
is a thin Next.js marketing and demo shell that embeds or links the live
TRIAD app, built only after submission is complete and never replacing it.

## Phased migration checklist, post-deadline

Phase 0, submission first
- [ ] Create GitHub repo, push, Render deploy, set `CENTAUR_API_KEY`.
- [ ] Verify `/api/health` live, real trader and crowded asset checks.
- [ ] README proof block with live link, video, live screenshots.
- [ ] Demo recorded, X post tagging @centaur_io, DM sent before 23:59 UTC.

Phase 1, contract freeze
- [ ] Tag the submitted commit. Document the 21 endpoints as API v1 with
      example responses, layer provenance fields and error shapes.
- [ ] Add contract tests so frontend work cannot silently break the API.

Phase 2, Next.js frontend skeleton
- [ ] Scaffold Next App Router plus TypeScript plus Tailwind in a separate
      folder or repo, tokens mapped from current CSS variables.
- [ ] Manual shadcn component adoption: button, card, table, tabs, dialog,
      command palette, skeleton, badge, tooltip. Theme to TRIAD palette.
- [ ] Shell: grouped sidebar, topbar, command palette, data status pill
      reading `/api/health`, honest sample/live labelling preserved.
- [ ] Deploy skeleton to Render early, prove build and env wiring.

Phase 3, view parity, in prompt order
- [ ] Dashboard with second-opinion hero and editorial panels.
- [ ] Asset Explorer consolidated page as the central experience.
- [ ] SignalProof directory, profile, comparison.
- [ ] CrowdShift six named views, asset detail.
- [ ] ThesisRadar list and detail, Evidence Explorer.
- [ ] Intelligence reports, TRIAD AI with citations, Reports.
- [ ] Watchlists, Alerts, Settings. Three-layer badges everywhere.
- [ ] Recharts for positioning, performance and distribution, tabular
      numerals, chart readability review on mobile.

Phase 4, Supabase auth and persistence
- [ ] Create Supabase project, run shipped migration, verify RLS with tests.
- [ ] `@supabase/ssr` session handling, magic link first, OAuth optional.
- [ ] Move watchlists, alerts, reports, AI history from localStorage to
      tables, one-time import of existing local data, guest mode retained.
- [ ] Webhook registration in Centaur, `CENTAUR_WEBHOOK_SECRET` set,
      alerts graduate from polling to push with polling fallback.

Phase 5, 3D and motion
- [ ] R3F metallic emblem, lazy loaded, static SVG fallback, reduced-motion
      gate, mobile GPU budget, no continuous rendering when idle.
- [ ] Framer Motion page, tab, card and number transitions, restrained.
- [ ] Engine convergence visual in 3D or SVG, whichever performs better.

Phase 6, cutover
- [ ] Parity checklist signed off view by view against the Node frontend.
- [ ] Performance and accessibility audit, contrast, focus states.
- [ ] Cut over domain or link, keep Node frontend as fallback for one cycle.
- [ ] Update README, demo and capability matrix to the hybrid architecture.
