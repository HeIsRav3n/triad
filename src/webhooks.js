// Centaur webhook receiver. Signing contract from official docs,
// read in full 2026-12-16: header Centaur-Signature t=<unix>,v1=<hex>,
// HMAC SHA256 of "<t>.<raw body>" keyed by the whole secret string
// including its whsec_ prefix. Reject timestamps over 300 seconds away.
// Delivery is at least once, so dedupe on the envelope id.
//
// Registration is a deliberate operator step in Centaur Settings or the
// API with webhooks.manage scope. TRIAD never registers an endpoint by
// itself. Until CENTAUR_WEBHOOK_SECRET is set after registration, the
// receiver answers 503 and says so plainly.
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

const seen = new Map();
const recent = [];
const MAX_SEEN = 2000;

export const webhookConfigured = () => Boolean(process.env.CENTAUR_WEBHOOK_SECRET);

export function verifySignature(rawBody, header, secret, nowSeconds = Math.floor(Date.now() / 1000)) {
  if (!secret || !header) return false;
  const parts = Object.fromEntries(
    String(header).split(',').map((p) => p.trim().split(/=(.*)/s).slice(0, 2)),
  );
  const signatures = String(header).split(',')
    .map((p) => p.trim())
    .filter((p) => p.startsWith('v1='))
    .map((p) => p.slice(3));
  const t = Number(parts.t);
  if (!Number.isInteger(t) || Math.abs(nowSeconds - t) > 300) return false;
  if (!signatures.length) return false;
  const expected = createHmac('sha256', secret).update(`${t}.`).update(rawBody).digest('hex');
  const expectedBuf = Buffer.from(expected);
  return signatures.some((sig) => {
    const buf = Buffer.from(String(sig));
    return buf.length === expectedBuf.length && timingSafeEqual(buf, expectedBuf);
  });
}

// Dedupe on the envelope id when present. An envelope without an id
// dedupes on a hash of the raw signed body, so a replay inside the
// 300 second signature window is still recognised as a duplicate
// instead of being accepted again. Stored fields are type checked
// and length capped: recentDeliveries is served back over the API.
export function recordDelivery(envelope, rawBody = null) {
  const rawId = envelope?.id;
  const id = (typeof rawId === 'string' && rawId) || typeof rawId === 'number'
    ? String(rawId).slice(0, 128)
    : rawBody
      ? `sha256:${createHash('sha256').update(rawBody).digest('hex')}`
      : null;
  if (id && seen.has(id)) return { duplicate: true };
  if (id) {
    seen.set(id, Date.now());
    if (seen.size > MAX_SEEN) seen.delete(seen.keys().next().value);
  }
  recent.unshift({
    id,
    type: typeof envelope?.type === 'string' ? envelope.type.slice(0, 80) : 'unknown',
    occurredAt: typeof envelope?.occurredAt === 'string' ? envelope.occurredAt.slice(0, 40) : null,
    schemaVersion: typeof envelope?.schemaVersion === 'number' || typeof envelope?.schemaVersion === 'string'
      ? String(envelope.schemaVersion).slice(0, 20)
      : null,
    test: envelope?.test === true,
    receivedAt: new Date().toISOString(),
  });
  recent.length = Math.min(recent.length, 25);
  return { duplicate: false };
}

export const webhookStatus = () => ({
  configured: webhookConfigured(),
  receiverPath: '/api/webhooks/centaur',
  registration: 'Operator step in Centaur Settings, Webhooks, or the API with webhooks.manage scope. TRIAD does not register endpoints itself.',
  signing: 'Centaur-Signature HMAC SHA256 over timestamp and raw body, 300 second tolerance, dedupe on envelope id.',
  eventTypes: [
    'trade_event.created', 'trade_event.deleted', 'trade_event.price_finalized',
    'trade_view.created', 'thesis.created', 'thesis.ended',
    'feed_item.created', 'feed_item.updated', 'feed_item.deleted',
    'positioning.trending.updated', 'positioning.specialist_ideas.updated',
    'positioning.early_opportunities.updated', 'positioning.crowd_fade.updated',
    'positioning.smart_money.updated', 'positioning.leaders_book.updated',
  ],
  recentDeliveries: recent,
});
