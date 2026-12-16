# TRIAD incident response

Status date: 2026-12-16. Sized for a one-operator product: short,
ordered, honest. No on-call rotation exists to claim; the operator
is the responder.

## Severity

- **SEV1**: wrong or manipulated verdicts served as live, secret
  exposure (Centaur key, webhook secret, future service role or
  Stripe keys), account/billing data breach once those exist.
- **SEV2**: app down or verdict path failing, upstream Centaur
  outage degrading reads, webhook receiver rejecting valid
  deliveries.
- **SEV3**: degraded non-core view, stale data labelled correctly
  but longer than usual, cosmetic breakage.

## First fifteen minutes

1. Check `/api/health`: up? live or sample? A surprise sample mode
   in production means the key or env changed; treat as SEV1
   until explained, because sample data must never pass as live.
2. Check Render logs and the last deploy. Most incidents are the
   last change.
3. If a secret may be exposed: rotate it first (dashboard env
   edit), investigate second. Rotation steps in docs/security.md.
4. If data integrity is in doubt: prefer honest downtime or
   labelled sample mode over wrong numbers. TRIAD's promise is
   recheckable evidence; serving a verdict we cannot stand behind
   is worse than serving none.
5. Write down times and observations as they happen; the audit
   ring and platform logs are the raw material.

## Response by type

- **Bad deploy**: roll back in Render to the last known-good
  deploy (docs/deployment.md), verify health plus one verdict,
  then fix forward in the repo with a test that would have caught
  it.
- **Upstream outage or shape drift**: confirm against Centaur
  status/docs, let honest errors surface, do not fabricate or
  silently serve stale data as fresh. Shape drift becomes a
  data-quality event and a client fix with a fixture.
- **Rate-limit or abuse spike**: identify whether it is one IP or
  distributed; the per-IP limiter is the first line. Tightening
  limits is an env/code change with a note in the incident log,
  not a silent tweak.
- **Webhook failures**: check `/api/webhook-status`, signature
  secret match, and dedupe state. Polling alerts remain the
  fallback; say so to users rather than implying push still works.
- **Future account/billing incidents**: freeze writes if
  corruption is suspected, follow docs/backup-recovery.md,
  reconcile billing against Stripe as source of truth, and meet
  breach-notification duties under the privacy commitments in
  docs/privacy-terms-draft.md once legal review finalises them.

## Communication

One honest status note beats three vague ones: what happened,
what is affected, what users should do (usually nothing), when
the next update lands. Never claim a fix is live before verifying
it on the deployed URL. Sample/live labelling mistakes get
corrected publicly and immediately.

## Aftermath

Within a few days: a short written postmortem in the repo (cause,
detection gap, fix, test added), retention of logs and audit
entries for the window, and any threshold or runbook change this
document needs. Blameless, specific, and short enough that the
next incident actually gets read.
