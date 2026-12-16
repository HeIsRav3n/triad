# TRIAD master prompt compliance

Date: 2026-12-16. Deadline build. Status meanings: **Done verified** means implemented and tested or screenshot checked in this repo. **Partial** means real code or schema exists but a live external step remains. **Roadmap** means designed and documented, not built, never claimed.

Test evidence at writing: `npm test` full suite, `npm run evidence`, `node scripts/ai-eval.js` 20/20. Screenshots in `docs/screenshots/design-review/`, `docs/screenshots/master/` and `docs/screenshots/snapshots/`.

## Parts

| Part | Status | Evidence |
| --- | --- | --- |
| 1 Vision and strategy, WHO WHERE WHY | Done verified | README, Overview convergence, second opinion core |
| 2 Brand identity, logo family, metallic, animated | Done verified | `public/brand/*.svg` primary, mono, icon, favicon, app icon, metallic, animated; intro once per session, reduced motion static. True 3D GLB/R3F is Roadmap, SVG metallic is the shipped emblem |
| 3 Design system, palette, typography, shell, search, command palette | Done verified | `public/styles.css` tokens exact palette, grouped sidebar, Ctrl/Cmd K palette, honest data pill, sync time, alerts badge |
| 4 SignalProof discovery, profile, DNA, identity, compare, evidence | Done verified | `src/product.js` traderDna and identityAttribution, `test/product.test.js`, Evidence Explorer. Win rate only from supported records, open vs realised never blended, verified ownership unknown unless record states it |
| 4 CrowdShift six views and categories | Done verified | Six named views with calculation times, categories in `src/product.js`, not recommendations. Historical positioning via snapshot collector and Market Replay, history accumulates from first live capture, pending positioning read deliberately unused |
| 4 ThesisRadar discovery, detail, development | Done verified | Thesis detail backers, debate, context check, development monitor. No invented probability |
| 4 Asset Explorer unified 01 to 07 | Done verified | Asset page sections, conflict detector, intelligence graph |
| 5 TRIAD Intelligence structured report | Done verified | `src/report.js`, nine section structure, layers, methodology |
| 5 TRIAD AI grounded, claims, injection, eval | Done verified | `src/ai.js` claims with record ids, contradictory evidence, retrievedAt, period, validation status; citation validation; untrusted source isolation; `test/fixtures/ai-eval.json` 20 cases, `scripts/ai-eval.js` 20/20, `docs/ai-safety.md`. Streaming and saved conversations Partial, no external LLM claimed |
| 6 Data pipeline, provenance, freshness, quality | Partial | Central server client, 60s cache, dedupe, provenance builder and freshness Fresh Delayed Stale Unavailable in `src/provenance.js`, quality checks surfaced in admin status. Snapshot collector Done verified in `src/snapshots.js` and `test/snapshots.test.js`: timestamped six view bundles plus theses and asset stats, provenance, hash dedupe, mode separation, live only scheduler with jitter and circuit breaker respect, Postgres `data_snapshots` adapter via `DATABASE_URL` (Neon primary, dynamic driver, driver missing honest) with legacy Supabase REST then local JSONL fallback and ephemeral warning, boot reload from Postgres, read and compare APIs, Market Replay UI. Postgres ingestion at warehouse scale and Redis remain Roadmap, licensing noted in `docs/data-governance.md` |
| 7 Database and auth | Partial | Decision verified 2026-12-16: Neon Postgres + Better Auth in our database beats Supabase, Clerk, Turso, Appwrite, PocketBase, Firebase, Convex on free limits, no idle pause, MFA, orgs, lock-in, `docs/database-auth-decision.md`. Two migrations, 35 tables, generic adapter `src/storage.js` wired as primary snapshot storage in `src/snapshots.js`, auth scaffold `src/auth.js`, tests. Live Neon project, driver install and two user check are operator gates |
| 8 Security OWASP ASVS L2 target | Partial | Security headers and CSP, CORS allowlist, body limits, input validation, rate limit, webhook HMAC and replay dedupe, secret hygiene tests, `docs/owasp-asvs-mapping.md`, `docs/threat-model.md`. Better Auth MFA and RBAC scaffolded in src/auth.js, not mounted live, no fake auth |
| 9 Reliability and disaster recovery | Partial | Timeouts, transient only retry with backoff jitter and Retry-After, circuit breaker, graceful degradation, honest errors, health endpoint, `test/resilience.test.js`. Backups, PITR, RPO 15 minutes and RTO 4 hours are targets in `docs/backup-recovery.md` requiring infrastructure validation |
| 10 Monitoring and administration | Partial | `/api/health`, token protected `/api/admin/status` with integration health, pipeline quality, AI usage, feature flags, local audit log. Sentry, OpenTelemetry, Vercel observability and multiuser admin Roadmap, `docs/monitoring.md` |
| 11 Performance and load | Partial | Zero dependency server, cache, lazy intro, reduced motion, skeleton states. k6 script for 100, 500, 1000 VU written not run at scale. Local smoke recorded honestly in `docs/testing.md`: 70 requests, concurrency 10, 0 errors, p95 55.1ms sample mode, not a capacity claim |
| 12 Competitive features | Partial | Intelligence Graph Done, Intelligence Radar Done with honest polling, Evidence Conflict Detector Done, Market Replay Done verified over stored snapshot bundles with historical banner, incomplete coverage stated, earliest against latest compare and insufficient states. Thesis Backtesting Roadmap, still needs horizon outcomes and a named price source. Research Workspaces Roadmap. No fake history |
| 13 Billing and commercialization | Roadmap | Stripe design, webhook verification, idempotency, entitlements server side, pricing hypotheses Free, Pro 19, Advanced 49, Teams 149 inactive in seed, validation required, `docs/billing.md`. Nothing charges anyone |
| 14 Privacy and legal | Partial | Draft privacy, terms, retention, research not advice positioning in `docs/privacy-terms-draft.md`, legal counsel review required before launch |
| 15 Centaur integration | Done verified | Capability matrix in README, all mapped v2 endpoints live verified 2026-12-16, leaders book no limit trap handled, messages asset filter trap handled, pending positioning unused with guard test, MCP OAuth distinction documented |
| 16 Technology stack | Partial, deliberate deviation | Shipped zero dependency Node plus vanilla frontend for deadline reliability, Vercel blocked on the account. Next.js, TypeScript, Tailwind, shadcn, Recharts, R3F, Framer, Redis, jobs, Stripe, Sentry are the documented migration destination in `docs/stack-migration-options.md`, API contract already framework independent |
| 17 Project structure | Partial | Modular `src/`, `public/brand/`, `supabase/migrations/`, `test/`, `scripts/`, `docs/`. Next app router structure arrives with migration |
| 18 Testing and QA | Done verified for shipped scope | Full `npm test` suite across scoring, trader, platform, layers, design, product, AI safety, resilience, security, master wiring. Auth, billing, cross tenant and load at scale tests Roadmap with those systems |
| 19 Documentation | Done verified | README plus architecture, database, security, threat model, data governance, metric methodology, AI safety, backup recovery, monitoring, testing, deployment, incident response, privacy draft, billing, OWASP mapping, design review, compliance. `.env.example` placeholders only |
| 20 Execution plan steps 1 to 20 | Partial | Research through motion and testing done for shipped scope. Security foundation, persistence, admin, commercialization, reliability and advanced features partial as above. Deployment is the remaining operator gate |
| 21 Final deliverables 1 to 30 | See below | No requirement is claimed complete without implementation and verification |

## Deliverables 1 to 30

1. Fully functional Next.js application: **Partial**, fully functional application shipped on Node stack, Next migration planned.
2. Complete brand identity: **Done verified**.
3. Production SVG logo: **Done verified**.
4. Animated 3D logo: **Partial**, animated metallic SVG intro shipped, R3F GLB roadmap.
5. App icon and favicon: **Done verified**.
6. Full design system: **Done verified**.
7. Responsive dashboard: **Done verified**, desktop and mobile screenshots, zero overflow measured.
8. SignalProof: **Done verified**.
9. CrowdShift: **Done verified**.
10. ThesisRadar: **Done verified**.
11. Asset Explorer: **Done verified**.
12. TRIAD Intelligence: **Done verified**.
13. TRIAD AI: **Done verified** grounded layer with claim validation and eval.
14. Watchlists: **Done verified** device local, account sync schema ready.
15. Alerts: **Done verified** as Intelligence Radar honest polling, webhook receiver built, registration operator step.
16. Reports: **Done verified**.
17. Database integration: **Partial**, Neon plus Better Auth chosen and scaffolded, schema shipped, live project is an operator gate.
18. Centaur integration: **Done verified** live reads 2026-12-16, key server side.
19. Authentication: **Partial**, Better Auth scaffold, roles and MFA guard tested, mounting is an operator gate, never faked.
20. Database migrations: **Done verified** as files, live application pending.
21. Security architecture: **Partial**, shipped controls plus OWASP mapping and gaps.
22. Data integrity pipeline: **Partial**, provenance, freshness, quality, resilience and snapshot collector with Market Replay shipped, warehouse ingestion roadmap. Durable history needs `DATABASE_URL` plus driver on the deploy; collector storage priority is Neon Postgres, then Supabase REST, then local JSONL.
23. Monitoring: **Partial**, health and admin status shipped, external observability roadmap.
24. Admin environment: **Partial**, token protected operator status, multiuser admin roadmap.
25. Testing suite: **Done verified** for shipped scope.
26. README: **Done verified**.
27. Environment example: **Done verified**.
28. Deployment instructions: **Done verified**, Render blueprint, live deploy operator gate.
29. Security review: **Done verified** as mapping and threat model with honest gaps.
30. Final implementation report: **Done verified**, this document plus design review.

## Remaining operator gates before submission

GitHub repo creation by the user, push, Render deploy with `CENTAUR_API_KEY`, live verification of chips and one real trader check, README live link and screenshots, 90 second demo recording, X post tagging @centaur_io, DM with post, live and repo links before 2026-12-16 23:59 UTC. Challenge registration confirmation.
