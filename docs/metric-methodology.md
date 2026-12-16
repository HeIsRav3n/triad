# TRIAD metric methodology

Status date: 2026-12-16. Every calculated number in TRIAD traces
to a formula on this page, implemented in `src/score.js`,
`src/trader.js` and `src/product.js`, and unit tested. Weights and
thresholds are published in the product Settings view as well.
Changing any weight or threshold is a new metric version
(`metric_versions` in the platform migration), never a silent edit.

## The three layers

Verified source data (Centaur records as retrieved), calculated
metrics (this document), AI interpretation (grounded, cited,
labelled). A calculated badge always links to the formula. Centaur
ranking metrics such as thesis importance are labelled calculated
with Centaur named as the calculator.

## Verdict score (`src/score.js`)

Score runs from -100 (against following the crowd) to +100 (for
following it). Six components, weights sum to 100:

| Component | Weight | Source view |
| --- | ---: | --- |
| Smart money alignment | 30 | Smart Money vs Crowd |
| Crowding cost, never positive | 25 | Crowd Fade |
| Specialist cluster | 20 | Specialist Ideas |
| Leaders confluence | 10 | Leaders' Book |
| Momentum and timing | 10 | Trending plus Early Opportunities |
| Thesis balance | 5 | Theses importance, long against short |

Rules: at +25 or above the verdict is `FOLLOW`; at -25 or below
`FADE`; between them `NO EDGE`. Direction signs derive from the
record's stated direction, not from magnitude sign. Missing
components score zero and are named as missing. Fewer than two
available components forces `NO EDGE` regardless of score.
Coverage (components present out of six) is always displayed.
Row-level numbers elsewhere are labelled quick scores; the full
verdict lives on the asset page.

## Trader layer (`src/trader.js`)

Public calls tracked by Centaur, never a full brokerage record;
the label says so wherever it appears.

- Confidence shrinks small samples: `confidence = n / (n + 20)`
  where n is scored calls.
- **Proven**: at least 20 scored calls, win rate 58% or above,
  positive median return, skill score 35 or above.
- **Antiskilled pattern**: the mirror image (enough calls, win
  rate and median against followers).
- **Unproven**: thin samples, however hot the streak.
- Verdict adjustment: Proven adds 10. Unproven subtracts 8 and
  caps the score at 24, so an unproven source can never carry a
  `FOLLOW` alone. Antiskilled pattern subtracts 20 with the same
  cap. Best and worst calls come from 30-day returns.

## Trader DNA (`src/product.js`, `traderDna`)

Calculated from retrieved positions, asset focus, direction bias
and assessment windows. Absence is reported in an explicit
`insufficient` list, never filled in.

- Preferred assets: Centaur asset focus when present (full tracked
  history), otherwise counts among retrieved positions.
- Concentration: position-count concentration (top share, HHI;
  concentrated at top share 50% or HHI 0.35, diversified at HHI
  0.18). Records carry no position sizes, so capital exposure
  cannot be calculated and the output says so.
- Direction lean at 65% one-sided. Frequency needs at least 3
  positions over at least 7 days. Duration needs at least 3 closed
  positions with close timestamps. Win-rate stability range 10
  points across windows.
- Identity attribution (`identityAttribution`): verified ownership
  only when the record explicitly states it; linked accounts only
  when the record carries them.

## CrowdShift categories (`src/product.js`, `crowdShiftCategories`)

Research flags with reasons and source views attached, never
recommendations. Thresholds (`PRODUCT_RULES.crowd`): strong
direction needs |net| at or above 10 in Crowd Fade, Trending or
Leaders' Book; disagreement needs smart money opposite the crowd
or a gap at or above 25; crowded is Crowd Fade membership;
potential fades flag crowded rows with a `FADE` quick verdict,
smart money opposite, or open return at or above 10% on a strong
net; significant change needs a seven-day net change of 4 or early
movement of 10%.

## Evidence conflicts and thesis development

`evidenceConflicts` checks positioning against narrative (one-sided
positioning at 60% while importance-weighted theses lean the other
way), smart money vs crowd, specialists vs crowd, conflicting
thesis shares (35%), backer reduction (only when the record
carries a delta; otherwise insufficient, never guessed), and stale
narrative (support older than 30 days while positioning is
one-sided). `thesisDevelopment` tracks fresh support (7 days),
cooling support (30 days) and backer concentration (40% share).
`buildIntelligenceGraph` connects traders, assets, theses and
evidence only where records evidence the relationship, capped at
10 traders, 6 theses, 6 evidence items.

## Coverage denominators and counts

Full verdict coverage is components present out of six.
Quick row scores read positioning signals only and never read
theses, so quick coverage is out of five and the payload says
so with `coverageTotal` and `coverageBasis`. A component
counts as present only with its required fields: valid long or
short direction, and the numeric field the component rests on.
Overview counts are among rows returned in the read, capped
per view, never the full tracked universe. Freshness rests on
the oldest component calculation time across the six views;
a read with missing views is partial and labelled partial.

Trader labels rest on scored calls only. `positionsCount`
never substitutes for the scored denominator, and a win rate
outside 0 to 100 invalidates the win rate instead of clamping.
SignalProof metric coverage names unavailable measures, profit
factor, maximum drawdown, holding period and total return,
as Unavailable, never zero. CrowdShift counts are tracked
traders, not capital; the denominator is traders returned in
that view. Supported periods are seven day change for
Trending and Early Opportunities and current snapshots for
Crowd Fade, Smart Money vs Crowd, Specialist Ideas and
Leaders' Book. Thesis importance is a ranking score and
backer count is popularity, not correctness.

## Limits, plainly

Positioning describes where traders stand; it does not guarantee
future returns. Prices are Centaur stored prices with quote times;
TRIAD does not fetch fresh prices on demand. Assets outside the
signal views return honest `NO EDGE` with low coverage. This is
positioning research, not financial advice.
