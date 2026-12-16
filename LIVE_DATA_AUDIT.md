# TRIAD live data audit

Rule: in live mode every displayed market, trader, thesis, evidence and
history value comes from Centaur records retrieved server side, Neon
snapshot history captured from live records, or device user data the
person created. Sample fixtures exist only when no Centaur key is set,
and sample mode is labelled by banner, mode pill, source lines, report
text and the share card stamp. Missing data reads unavailable or no
data. Stale reads carry their generation time.

## Leakage found and fixed

- Check form fallback chips hardcoded three tickers when no retrieved
  example existed. Removed: no example, no chips.
- CLI copy block hardcoded ticker and trader handle examples. Now built
  from the current retrieved overview example; without one, only the
  asset-free crowded and theses commands show.
- Guardian suggestion groups and follow-up prompts defaulted to a
  hardcoded asset. Now asset prompts appear only for a retrieved or
  user-named asset; otherwise generic crowded and proven prompts.
- Intelligence, Reports and Replay defaulted to a hardcoded asset.
  Now derived from the retrieved overview example or the captured
  bundle assets; unavailable stays unavailable.
- Asset route without a ticker opened a hardcoded asset. Now opens
  Asset Explorer.
- History list could mix sample bundles into live mode, and a sample
  bundle could be opened by id in live mode. List, compare and detail
  now force the current mode; cross-mode requests fail honestly.
- Settings history count mixed modes. Now mode-specific count and
  latest capture.
- Device alerts derived in sample mode could persist into live mode.
  Alerts are mode tagged; deriving from a fresh read prunes other-mode
  and legacy untagged alerts. Watchlists remain device user data.
- Guardian session history from another mode could render after a mode
  change. Mismatched history is cleared.
- Mode started as sample before any read confirmed it. Mode now starts
  unknown, pill reads Loading, labels read data status loading until a
  records read confirms live or sample.
- Sync time claimed updated just now for cached reads. It now uses the
  payload generation time, and the overview cache refetches after
  sixty seconds.
- Positioning bar rendered undefined percentages as a bar. Missing
  percentages now read no positioning summary.
- Search, placeholder, validation and refusal copy named hardcoded
  tickers. Now generic or derived from retrieved records.

## Surface table

| Surface | Data source in live mode | Live verified |
|---|---|---|
| Overview metrics, crowded, disagreement, trending, early, specialists, leaders | Centaur six Position Intelligence views via overview | Yes, live endpoint read |
| Overview real traders, recent activity, leaders portfolios | Centaur rankings, feed, leaders book, positions, stats | Yes, ranked real names read |
| Verdict defaults and chips | Retrieved overview example asset and traders | Yes, data driven examples |
| Discover, SignalProof, compare, trader profile, DNA, identity | Centaur traders, rankings, stats, positions, theses, evidence | Yes, ranked real names read |
| CrowdShift six views, categories | Centaur six views, TRIAD grouping over retrieved rows | Yes, live endpoint read |
| ThesisRadar and thesis detail | Centaur theses and thesis detail, enriched backers | Yes, live endpoint read |
| Asset Explorer and asset page, conflicts, graph | Centaur assets, stats, signals, theses, evidence; TRIAD calculations over retrieved rows | Yes, live search and asset reads |
| Evidence Explorer | Centaur feed, events, messages | Yes, live endpoint read |
| Intelligence and Reports | Retrieved verdict, trader layer and theses; default asset from retrieved example | Yes, live endpoint read |
| Guardian chips and answers | Retrieved overview examples; tool reads per question; cited claims | Yes, live agent read |
| Watchlists | Device user data only, empty by default | Code and tests |
| Alerts | Derived from fresh overview against device watchlist, mode tagged | Tests |
| History and Replay | Neon or local snapshot bundles captured from live records, current mode only | Yes, live snapshots read |
| Settings | Health and snapshot status from server, methodology formulas | Yes, live health read |
| CLI copy examples | Current retrieved overview example, else asset-free commands | Tests |
| Share card | Current verdict payload, mode stamped in sample mode | Code and tests |
| Search and palette suggestions | Centaur search read; view names only before typing | Yes, live search read |
| Empty states, charts, bars, convergence | Honest unavailable text; bars only from retrieved percentages; convergence is a labelled diagram with no market values | Code and tests |
| Methodology numbers | Published TRIAD formulas and thresholds, not market data | Settings and docs |

## Guard tests

`test/live-data.test.js` scans the frontend for every sample fixture
name and handle plus hardcoded example patterns, runs the Guardian
with no asset context and rejects invented suggestions, asserts
history mode forcing and intelligence default derivation in the
server, and proves sample or legacy device alerts never enter live.
`test/live-traders.test.js` stubs a live upstream and asserts zero
sample names across discover, overview, asset, theses, evidence and
profile surfaces.
