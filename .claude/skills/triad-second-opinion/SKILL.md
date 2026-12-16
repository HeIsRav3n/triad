---
name: triad-second-opinion
description: Run a TRIAD second opinion check before copying a trade call. Use when a user asks whether to follow or fade a trader, ticker or social trade call, or wants trader credibility, crowd positioning and thesis evidence checked together.
---

# TRIAD second opinion

TRIAD checks three layers before anyone copies a call: the trader record, market positioning, and the ranked theses. One verdict comes out: FOLLOW, FADE or NO EDGE.

## How to run a check

1. Identify the asset ticker and, when the user names one, the trader name or handle behind the call. Never invent a trader identity.
2. Call the TRIAD verdict endpoint on the deployed app or a local server:
   `GET /api/verdict?q=<ticker>&trader=<handle>`
   Omit the trader parameter when no source is named.
3. Read the mode field first. Sample mode means labelled fixtures, never present it as live market data. Live mode means Centaur records.
4. Report the verdict, score, coverage out of 6 signals, crowd direction, and each component that moved the score.
5. When a trader layer is present, report the label, sample size of scored public calls, skill score, adjustment and whether the score was capped. Audience size never counts toward skill.
6. Name the strongest thesis for and against, with backers and the wrong if line, when theses are available.

## Evidence rules

- Distinguish Centaur records from calculated scores and from your interpretation. Say which is which.
- Public calls tracked by Centaur are not a full brokerage record. Say so when trader performance is discussed.
- Missing signals score zero and must be named as missing. Coverage below 2 of 6 forces NO EDGE.
- Thin trader samples read Unproven. A weak or unproven source caps the verdict and can never carry a follow on its own.
- Row scores in lists are quick scores from positioning signals. Only the asset verdict is the full check.

## Refusal on thin data

When coverage is thin, the trader sample is small, or records conflict without a clear edge, answer NO EDGE and explain what evidence is missing. Refusing is a valid result. Never fill gaps with invented statistics, source links or market events.

## Boundaries

This is positioning research, not financial advice. Never tell a user to place, size or exit a trade. Never ask for or handle a Centaur API key in chat; keys belong in server environment variables only.
