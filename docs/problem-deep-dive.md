# Problem deep dive: the unprotected copy moment

Date: 2026-12-16. Deadline same day 23:59 UTC.

## The surface problem everyone builds for
Traders need more signals, faster alerts, easier copying. Dashboards, alert bots and copy tools all assume the call itself is good and only delivery is missing.

## The deeper problem
The decision moment is unprotected. A follower sees a loud call late, with no answer to four questions:
1. Is this trader skilled, or antiskilled with a big audience?
2. Is the trade already crowded, with smart money on the other side?
3. Has the move already happened before the post reached me?
4. What would prove this call wrong, and when do the good traders exit?

The feed makes it worse. Wins are posted, losses are deleted or never shared, accounts go quiet after bad runs, and algorithms promote confidence over accuracy. The visible record is a survivor sample.

## Evidence
- Finfluencers study (Kakhbod et al., 29,000+ finfluencers, 72M posts): 28% skilled at +2.6% monthly abnormal return, 56% antiskilled at -2.3% monthly. Antiskilled finfluencers have more followers and more influence than skilled ones.
- YouTube finfluencer portfolios (231 channels, about 46,000 videos): median portfolio underperformed the S&P 500 by 43 percentage points over one year, with higher risk. Recommended stocks had typically already outperformed before the video, then underperformed after.
- Regulated broker disclosures under ESMA rules consistently show 70 to 80% of retail CFD accounts lose money.
- DWF Ventures on Fomo: 6.16% of roughly 292,000 wallets profitable over 90 days.
- IOSCO May 2025 imitative trading report: perceived credibility of lead traders can obscure risk, especially when track records are not independently verified; strategies skew short term and higher risk.
- Centaur own track record writing: posts get deleted, accounts go quiet, traders start publishing once they have something worth publishing. Backfill, survivorship and selection biases measured in hedge fund databases transfer to public posts.

## Solution: a second opinion before you copy
One check, three layers, one verdict.

Input: a ticker, a trader, or both together.
- Trader layer (Receipts): tracked win rate, 1D 7D 30D performance, sample size, best and worst calls, source posts. Skill separated from audience size.
- Trade layer (FadeCheck): smart money vs crowd, crowd fade crowding penalty, specialist clusters, leaders book confluence, trending and early opportunity timing.
- Thesis layer: ranked arguments for and against, who backs them, and the wrong if line for each side.

Output: FOLLOW, FADE or NO EDGE, a score with every component explained, coverage shown, missing data never faked, and a shareable card.

## Why this wins the rubric
- Centaur data drives it: signals, theses, trader stats, rankings, positions and source evidence all shape the verdict.
- Originality and reach: not another dashboard or alert bot. A second opinion is a familiar metaphor, demos in seconds, and every verdict card is built to be shared on X.
- Works end to end: live REST data server side, honest sample mode without a key, no silent fallback.
- Docs and demo: problem with numbers first, judge path in two minutes, scoring formula documented and tested.

## Honest limits
Centaur measures public calls, not full brokerage records. Positioning describes where traders stand, it does not guarantee future returns. Thin coverage forces NO EDGE by design. This is decision support, not financial advice.
