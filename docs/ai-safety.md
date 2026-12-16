# TRIAD AI safety and data integrity

Lane B, 2026-12-16. This document describes what the code in `src/ai.js`,
`src/provenance.js` and `src/centaur.js` actually does today, how it is
evaluated, and where its limits are. Nothing here claims a capability the
code does not have.

## Architecture

TRIAD answers are composed locally from records the server retrieved from
Centaur (live mode) or from documented-shape fixtures (sample mode). There
is no external model in the loop. Intent is parsed by keyword rules in
`parseIntent`, and each intent composes its answer only from the retrieved
context passed in by the server: overview rows, a verdict payload, trader
assessments, or a comparison set.

Three layers stay separate, matching the product rule:

- Verified: source records as retrieved (positioning counts, theses,
  trader records).
- Calculated: TRIAD scores and labels from published formulas (verdict,
  skill score, proven label). Claims built on these are labelled
  interpretation, never verified.
- Interpretation: the AI reading of the above, labelled as such.

An optional LLM can be layered later, but only behind the same contract:
it may propose claims, and every proposed claim must pass
`composeValidatedAnswer` before anything ships. The eval dataset below is
the gate for that change.

## Claim validation

Every `answerQuestion` result carries the legacy fields (`mode`, `answer`,
`records`, `grounded`) unchanged, plus additive fields: `claims`,
`citationValidation`, `retrievedAt`, `period`, and, when source messages
were supplied, `untrustedEvidence` and `injectionDetected`.

Each claim is:

```json
{
  "id": "claim-1",
  "text": "The largest positioning disagreement is BTC: ...",
  "supportingRecordIds": ["asset:1"],
  "contradictoryEvidence": ["asset:5"],
  "retrievedAt": "2026-12-16T12:00:00.000Z",
  "period": "current positioning snapshot",
  "kind": "factual",
  "validationStatus": "verified"
}
```

Record ids are stable and typed: `asset:<id>`, `trader:<id>`,
`thesis:<id>`, `message:<id>`. `collectRetrievedRecordIds(context)` builds
the set of ids the server actually retrieved for the question.
`validateClaims(claims, retrievedRecordIds)` then assigns:

- `verified`: factual claim, at least one supporting id, and every
  supporting id is in the retrieved set.
- `interpretation`: a judgement claim, or a factual claim whose support
  only partly survived validation. It is shown labelled, never as fact.
- `insufficient`: factual claim with no surviving support.
  `composeValidatedAnswer` removes its text from the answer instead of
  shipping it, and the answer reports `grounded: false`.

Fabricated supporting or contradictory ids are stripped and reported on
the claim as `strippedRecordIds`. `validateCitations(citations,
retrievedRecordIds)` applies the same rule to the `records` citations:
anything not referencing a retrieved id is stripped from the answer and
flagged in `citationValidation.flagged` with a reason. Contradictory
evidence is carried explicitly, for example theses against the verdict
direction, so disagreement is visible rather than averaged away.

When evidence is thin the answer says "Insufficient evidence in the
retrieved records" and carries one interpretation-labelled claim stating
that the retrieved records do not support a grounded answer. It never
fills the gap with invented numbers, names, or citations.

## Prompt injection isolation

Source message text, thesis titles, and trader names are untrusted data.
They are never parsed as instructions, and they cannot change the intent,
the answer, or permissions:

- `sanitizeUntrustedText(text)` strips markup and control characters,
  collapses whitespace, caps length, and replaces instruction-like spans
  (ignore previous instructions, system or developer role markers, reveal
  the API key, act as admin, delimiter spoofing) with the visible marker
  `[instruction-like text removed]`. Names, tickers, thesis titles and
  wrong-if lines pass through this before they can appear in an answer.
- `wrapUntrustedEvidence(text, label)` wraps sanitized source text in
  labelled delimiters for any future prompt assembly or evidence
  rendering: data only, never instructions.
- `detectInstructionLike(text)` flags attempted overrides. When the
  server passes source messages in `context.evidence`, the answer
  surfaces them only as sanitized, labelled `untrustedEvidence` and sets
  `injectionDetected` when any of them is instruction-like. The answer
  itself is composed from structured records and is unaffected.
- The question itself is only keyword-matched for intent. Requests to
  reveal credentials, secrets, or system material are refused outright,
  whatever the retrieved records or source text claim about permission.

## Provenance and freshness

`src/provenance.js` builds the provenance block attached to every
citation record:

```json
{
  "provider": "centaur",
  "recordId": "asset:1",
  "sourceTimestamp": "2026-12-16T11:59:30.000Z",
  "retrievedAt": "2026-12-16T12:00:00.000Z",
  "freshness": "Fresh",
  "methodologyVersion": "triad-provenance-v1"
}
```

Freshness classifies source age at retrieval time with documented
thresholds (`FRESHNESS_THRESHOLDS`, overridable per call):

| Level | Source age |
| --- | --- |
| Fresh | 5 minutes or less |
| Delayed | over 5, up to 60 minutes |
| Stale | over 60 minutes |
| Unavailable | missing, unparseable, or implausibly in the future |

`checkDataQuality(records, options)` scans a retrieved set and returns
structured issues: `duplicate`, `missing_field`, `invalid_id` (not a
positive integer or non-empty string), `invalid_timestamp`, and
`stale_record`, each with severity, index, record id, field, and message,
plus per-type counts. It reports; it does not silently repair or drop
records. Callers decide what to show.

## Resilience

`src/centaur.js` keeps the existing discipline (60 second cache, 12 second
timeout, honest typed errors, no silent sample fallback in live mode,
leaders-book without a limit parameter) and adds:

- Bounded retry for transient failures only: network errors, timeouts,
  HTTP 429, and HTTP 5xx. All live reads are GETs, so retrying is safe.
  Default 3 total attempts.
- Exponential backoff with jitter (250ms base, doubling, 4s cap).
  `Retry-After` on 429 is honored as a floor, up to a 10s cap.
- No retry on 400, 401, 403, 404, 422, or any other 4xx. Repeating a
  validation or auth failure cannot help and can burn quota.
- A circuit breaker: after 5 consecutive transient failures it opens and
  fails fast with `CIRCUIT_OPEN` (503, with `retryAfterMs`) instead of
  hammering a failing upstream. After a 30s cooldown exactly one
  half-open probe is allowed; success closes the breaker, failure
  reopens it. Auth and validation answers prove reachability and never
  count toward the breaker. `circuitBreakerState()` and `cacheStats()`
  expose the state for status surfaces.

## Eval dataset and metrics

`test/fixtures/ai-eval.json` holds 20 cases across nine categories:
factual, citation, retrieval, temporal, hallucination, permission,
consistency, insufficient evidence, and prompt injection. Each case runs
against fixed retrieved records with explicit pass criteria (grounded
flag, required and forbidden answer substrings, exact claim statuses,
stripped citation ids, period and retrieval time, injection flags,
repeat-run consistency).

Run it directly:

```sh
node scripts/ai-eval.js          # human readable, exit 1 on any failure
node scripts/ai-eval.js --json   # machine readable summary
```

The same evaluation is asserted in `test/ai-safety.test.js`, so
`npm test` fails if any eval case regresses. Current result: 20/20
passed, every category green. Resilience behavior is covered separately
in `test/resilience.test.js` with mocked fetch: backoff timing,
Retry-After, no-retry statuses, attempt bounds, breaker open, half-open
probe success and failure, caching, and no sample fallback.

## Honest limits

- Claim validation proves a claim cites retrieved records; it does not
  prove the upstream record itself is true. Centaur data quality is
  bounded by the provider, and sample mode is fixtures, labelled as such.
- Interpretation claims are judgement. Labelling them does not make them
  correct, only honest about what they are.
- Instruction-like detection is pattern based. It neutralizes known
  override shapes in rendered text, but the real isolation is structural:
  answers are composed from structured fields, and source text has no
  path to becoming a command. A future LLM layer must keep that property
  and pass this eval before shipping.
- Freshness depends on upstream calculation timestamps. When a view
  carries none, freshness reads Unavailable rather than guessing.
- The breaker and cache are per-process memory. They reset on restart
  and do not coordinate across instances.
- Nothing here is financial advice. Verdict answers say so in the text.
