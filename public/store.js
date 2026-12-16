const plainNum = (v) => String(v ?? 'no data').replace(/^-/, '−');
// Pure watchlist and alert logic. Imported by the browser app and unit
// tested from Node. Persistence lives in the app layer (localStorage now,
// Neon Postgres schema provided for account sync later).
export const emptyState = () => ({
  watchlists: [{ id: 'main', name: 'Main watchlist', items: [] }],
  alerts: [],
  alertPrefs: { crowded: true, disagreement: true, verdict: true, thesis: true },
  savedResearch: [],
  alertRules: [],
  settings: { pollSeconds: 120, browserNotifications: false },
});

const uid = () => Math.random().toString(36).slice(2, 9);

// Canonical watch identity. An asset key is its exact slug when one
// is known, never a bare ticker alone, because one ticker can name
// two records. The ticker rides alongside so alerts can match a row
// that only carries a ticker, and a legacy ticker only item can be
// upgraded in place when the slug arrives. Matching uses the slug
// when both sides know it, so same ticker records stay distinct.
const cleanSlug = (v) => {
  const s = String(v || '').trim().toLowerCase();
  return /^[a-z0-9][a-z0-9.\-]*$/.test(s) && /[a-z]/.test(s) ? s : null;
};
const cleanTicker = (v) => {
  const s = String(v || '').trim().toUpperCase();
  return /^[A-Z0-9][A-Z0-9.\-]*$/.test(s) ? s : null;
};
export function normalizeWatchItem(item) {
  if (!item || typeof item !== 'object' || item.key === undefined) return null;
  const kind = ['asset', 'trader', 'thesis'].includes(item.kind) ? item.kind : 'asset';
  const rawKey = String(item.key).trim();
  if (!rawKey) return null;
  let slug = kind === 'asset' ? cleanSlug(item.slug) : null;
  let ticker = kind === 'asset' ? cleanTicker(item.ticker) : null;
  if (kind === 'asset' && !slug && !ticker) {
    // Legacy items carry one key only: a lowercase key is a slug, an
    // uppercase key is a ticker.
    if (rawKey === rawKey.toLowerCase() && /[a-z]/.test(rawKey)) slug = cleanSlug(rawKey);
    else ticker = cleanTicker(rawKey);
  } else if (kind === 'asset') {
    if (!slug && rawKey === rawKey.toLowerCase()) slug = cleanSlug(rawKey);
    if (!ticker && rawKey !== rawKey.toLowerCase()) ticker = cleanTicker(rawKey);
  }
  return {
    ...item,
    kind,
    key: kind === 'asset' ? (slug || ticker || rawKey) : rawKey,
    slug,
    ticker,
    label: String(item.label || rawKey).slice(0, 120),
  };
}
const identityOf = (kind, key, extra = {}) => normalizeWatchItem({ kind, key, ...extra, label: key });
export function watchItemMatches(item, kind, key, extra = {}) {
  const a = normalizeWatchItem(item);
  const b = identityOf(kind, key, extra);
  if (!a || !b || a.kind !== b.kind) return false;
  if (a.kind !== 'asset') return a.key === b.key;
  if (a.slug && b.slug) return a.slug === b.slug;
  if (a.ticker && b.ticker) return a.ticker === b.ticker;
  return a.key === b.key || a.slug === b.key || a.key === b.slug || a.ticker === b.key || a.key === b.ticker;
}
const mergeWatchItems = (a, b) => ({
  ...a, ...b,
  key: b.slug || a.slug || b.ticker || a.ticker || b.key,
  slug: b.slug || a.slug || null,
  ticker: b.ticker || a.ticker || null,
  label: (b.label && b.label !== b.key ? b.label : a.label) || b.key,
  avatarUrl: b.avatarUrl || a.avatarUrl || null,
  socialProfiles: [...(a.socialProfiles || []), ...(b.socialProfiles || [])]
    .filter((p, i, all) => all.findIndex((x) => x.platform === p.platform && (x.handle || x.profileUrl) === (p.handle || p.profileUrl)) === i)
    .slice(0, 6),
});
export function dedupeWatchItems(items) {
  let out = [];
  for (const raw of items || []) {
    const item = normalizeWatchItem(raw);
    if (!item) continue;
    const at = out.findIndex((x) => watchItemMatches(x, item.kind, item.key, item));
    if (at >= 0) out[at] = mergeWatchItems(out[at], item);
    else out.push(item);
  }
  // A healed identity can bridge two entries that did not match each
  // other directly, so collapse until stable.
  for (let pass = 0; pass < out.length; pass += 1) {
    const next = [];
    let merged = false;
    for (const item of out) {
      const at = next.findIndex((x) => watchItemMatches(x, item.kind, item.key, item));
      if (at >= 0) { next[at] = mergeWatchItems(next[at], item); merged = true; }
      else next.push(item);
    }
    out = next;
    if (!merged) break;
  }
  return out;
}

export function createWatchlist(state, name) {
  const clean = String(name || '').trim();
  if (!clean) return state;
  return { ...state, watchlists: [...state.watchlists, { id: uid(), name: clean, items: [] }] };
}
export function renameWatchlist(state, id, name) {
  const clean = String(name || '').trim();
  if (!clean) return state;
  return { ...state, watchlists: state.watchlists.map((w) => (w.id === id ? { ...w, name: clean } : w)) };
}
export function deleteWatchlist(state, id) {
  if (state.watchlists.length <= 1) return state;
  return { ...state, watchlists: state.watchlists.filter((w) => w.id !== id) };
}
// item: { kind: 'asset'|'trader'|'thesis', key, label, slug, ticker }
// Adding an asset already present under its other name upgrades the
// stored identity instead of creating a second entry.
export function addItem(state, listId, item) {
  const clean = normalizeWatchItem(item);
  if (!clean) return state;
  return {
    ...state,
    watchlists: state.watchlists.map((w) => {
      if (w.id !== listId) return w;
      return { ...w, items: dedupeWatchItems([...w.items, clean]) };
    }),
  };
}
export function removeItem(state, listId, kind, key, extra = {}) {
  return {
    ...state,
    watchlists: state.watchlists.map((w) =>
      w.id === listId ? { ...w, items: w.items.filter((i) => !watchItemMatches(i, kind, key, extra)) } : w),
  };
}
export function isWatched(state, kind, key, extra = {}) {
  return state.watchlists.some((w) => w.items.some((i) => watchItemMatches(i, kind, key, extra)));
}

// Saved research: Guardian answers and reports the person chose to
// keep on this device. Plain text plus an internal link back to the
// view it came from. Nothing leaves the device.
export function saveResearch(state, item, now = new Date().toISOString()) {
  const title = String(item?.title || '').trim().slice(0, 160);
  const body = String(item?.body || '').trim().slice(0, 4000);
  if (!title && !body) return state;
  const entry = {
    id: String(item?.id || uid()),
    kind: ['guardian', 'report', 'note'].includes(item?.kind) ? item.kind : 'note',
    title: title || 'Saved research',
    body,
    href: typeof item?.href === 'string' && item.href.startsWith('#/') ? item.href.slice(0, 300) : '#/saved',
    createdAt: String(item?.createdAt || now),
  };
  const rest = (state.savedResearch || []).filter((r) => !(r.kind === entry.kind && r.title === entry.title && r.body === entry.body));
  return { ...state, savedResearch: [entry, ...rest].slice(0, 100) };
}
export function removeSavedResearch(state, id) {
  return { ...state, savedResearch: (state.savedResearch || []).filter((r) => r.id !== id) };
}

// Custom alert rules: one honest rule kind today, a crowded net
// threshold on a named asset, checked whenever records refresh.
// Status reads armed until a check trips it, then triggered with
// the time it last tripped. Falling back below the threshold
// re-arms the rule so a later crowding can trip it again.
export function createAlertRule(state, input, now = new Date().toISOString()) {
  const assetTicker = String(input?.assetTicker || '').trim().toUpperCase().replace(/[^A-Z0-9.]/g, '').slice(0, 16);
  const threshold = Math.round(Number(input?.threshold));
  if (!assetTicker || !Number.isFinite(threshold) || threshold < 1 || threshold > 1000) return state;
  if ((state.alertRules || []).some((r) => r.assetTicker === assetTicker && r.threshold === threshold)) return state;
  const rule = {
    id: uid(), kind: 'crowded', assetTicker, threshold,
    status: 'armed', lastTriggered: null, createdAt: now,
  };
  return { ...state, alertRules: [rule, ...(state.alertRules || [])].slice(0, 50) };
}
export function deleteAlertRule(state, id) {
  return { ...state, alertRules: (state.alertRules || []).filter((r) => r.id !== id) };
}

// Derive alerts from a fresh overview snapshot against watched assets.
// Honest polling model: alerts appear when data is refreshed, not in
// realtime. Existing alert ids are kept so refresh never duplicates.
export function deriveAlerts(state, overview, now = new Date().toISOString()) {
  // Watched assets match a row by slug when both sides know it, else
  // by ticker, so a slug keyed watch and a legacy ticker keyed watch
  // both alert, and same ticker records never cross alert.
  const watchedAssets = state.watchlists.flatMap((w) => w.items)
    .map((i) => normalizeWatchItem(i)).filter((i) => i && i.kind === 'asset');
  const isWatchedAsset = (asset) => {
    if (!asset) return false;
    const key = asset.slug || asset.ticker;
    return Boolean(key) && watchedAssets.some((i) =>
      watchItemMatches(i, 'asset', key, { slug: asset.slug || null, ticker: asset.ticker || null }));
  };
  const hrefOf = (asset) => `#/asset/${encodeURIComponent(asset?.slug || asset?.ticker || '')}`;
  const idOf = (asset) => asset?.slug || asset?.ticker;
  const prefs = state.alertPrefs || {};
  const fresh = [];
  const seen = new Set(state.alerts.map((a) => a.id));
  const push = (id, kind, title, detail, href) => {
    if (!seen.has(id)) fresh.push({ id, kind, title, detail, href, at: now, read: false, mode: overview?.mode || null });
  };
  for (const row of overview?.crowded || []) {
    const ticker = row.asset?.ticker;
    if (!isWatchedAsset(row.asset)) continue;
    if (prefs.crowded) {
      push(`crowded:${idOf(row.asset)}:${row.direction}`, 'crowded', `${ticker} positioning is crowded ${row.direction}`, `Net ${plainNum(row.net)}. Verdict ${row.verdict} at ${plainNum(row.score)}.`, hrefOf(row.asset));
    }
    if (prefs.verdict && row.verdict === 'FADE') {
      push(`fade:${idOf(row.asset)}`, 'verdict', `${ticker} verdict reads FADE`, `Score ${plainNum(row.score)}. The crowd side looks fragile.`, hrefOf(row.asset));
    }
  }
  for (const row of overview?.disagreement || []) {
    const ticker = row.asset?.ticker;
    if (prefs.disagreement && isWatchedAsset(row.asset)) {
      push(`disagree:${idOf(row.asset)}`, 'disagreement', `Smart money disagrees with the crowd on ${ticker}`, `Smart ${row.smartDirection}, crowd ${row.crowdDirection}, gap ${plainNum(row.gap)}.`, hrefOf(row.asset));
    }
  }
  for (const t of overview?.thesisDevelopments || []) {
    const asset = t.asset || (t.assetTicker ? { ticker: t.assetTicker } : null);
    if (prefs.thesis && asset && isWatchedAsset(asset)) {
      push(`thesis:${t.id}`, 'thesis', `Thesis on ${t.assetTicker || asset.ticker}: ${t.title}`, `${t.side} side, importance ${plainNum(t.importance)}, ${plainNum(t.backerCount)} backers.`, t.id ? `#/thesis/${encodeURIComponent(t.id)}` : '#/thesisradar');
    }
  }
  const alertRules = (state.alertRules || []).map((rule) => {
    if (rule.kind !== 'crowded') return rule;
    const row = (overview?.crowded || []).find((r) => String(r.asset?.ticker || '').toUpperCase() === rule.assetTicker);
    const net = row ? Number(row.net) : NaN;
    const tripped = Number.isFinite(net) && Math.abs(net) >= rule.threshold;
    if (!tripped) return { ...rule, status: 'armed' };
    push(`custom:${rule.id}:${rule.assetTicker}:${row.direction || 'crowded'}:${rule.threshold}`, 'custom',
      `${rule.assetTicker} crossed your crowded threshold`,
      `Crowded ${row.direction || ''} at net ${plainNum(row.net)}, at or above your threshold of ${plainNum(rule.threshold)}. Counts are tracked traders, not capital.`,
      hrefOf(row.asset));
    return { ...rule, status: 'triggered', lastTriggered: now };
  });
  const retained = overview?.mode ? state.alerts.filter((a) => a.mode === overview.mode) : state.alerts;
  // Persist the migrated identities so legacy items heal on refresh:
  // a ticker only entry and a slug only entry for the same row merge
  // once a read carries both names together.
  const seenAssets = [
    ...(overview?.crowded || []).map((r) => r.asset),
    ...(overview?.disagreement || []).map((r) => r.asset),
    ...(overview?.thesisDevelopments || []).map((t) => t.asset),
  ].filter((a) => a && (a.slug || a.ticker));
  const watchlists = state.watchlists.map((w) => {
    const upgrades = seenAssets
      .filter((a) => w.items.some((i) => watchItemMatches(i, 'asset', a.slug || a.ticker, a)))
      .map((a) => ({ kind: 'asset', key: a.slug || a.ticker, slug: a.slug || null, ticker: a.ticker || null, label: a.slug || a.ticker }));
    return { ...w, items: dedupeWatchItems([...w.items, ...upgrades]) };
  });
  return { ...state, watchlists, alertRules, alerts: [...fresh, ...retained].slice(0, 100) };
}
export function markAlertsRead(state) {
  return { ...state, alerts: state.alerts.map((a) => ({ ...a, read: true })) };
}

// Validate persisted state from this device. Older or damaged saved
// data must never break the app: anything malformed falls back to a
// clean default while well formed lists and alerts are kept.
export function sanitizeState(raw) {
  const base = emptyState();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return base;
  const lists = Array.isArray(raw.watchlists)
    ? raw.watchlists
        .filter((w) => w && typeof w === 'object' && Array.isArray(w.items))
        .map((w, i) => ({
          id: String(w.id || `list-${i + 1}`),
          name: String(w.name || 'Watchlist').slice(0, 80),
          items: dedupeWatchItems(w.items
            .filter((item) => item && typeof item === 'object' && item.key !== undefined)
            .map((item) => ({
              kind: ['asset', 'trader', 'thesis'].includes(item.kind) ? item.kind : 'asset',
              key: String(item.key),
              slug: typeof item.slug === 'string' ? item.slug : null,
              ticker: typeof item.ticker === 'string' ? item.ticker : null,
              label: String(item.label || item.key).slice(0, 120),
              avatarUrl: typeof item.avatarUrl === 'string' && /^https:\/\//.test(item.avatarUrl) ? item.avatarUrl : null,
              socialProfiles: Array.isArray(item.socialProfiles)
                ? item.socialProfiles.filter((profile) => profile && typeof profile === 'object' && profile.platform && /^https:\/\//.test(profile.url || profile.profileUrl || ''))
                  .slice(0, 6)
                  .map((profile) => ({
                    platform: String(profile.platform).slice(0, 32),
                    handle: profile.handle ? String(profile.handle).replace(/^@+/, '').slice(0, 80) : null,
                    profileUrl: profile.url || profile.profileUrl,
                    displayName: profile.displayName ? String(profile.displayName).slice(0, 120) : null,
                  }))
                : [],
            }))),
        }))
    : [];
  const alerts = Array.isArray(raw.alerts)
    ? raw.alerts.filter((a) => a && typeof a === 'object' && a.id && a.title)
        .map((a) => ({ ...a, read: Boolean(a.read), at: String(a.at || ''), href: String(a.href || '#/alerts'), mode: ['live','sample'].includes(a.mode) ? a.mode : null }))
    : [];
  const savedResearch = Array.isArray(raw.savedResearch)
    ? raw.savedResearch.filter((r) => r && typeof r === 'object' && (r.title || r.body))
        .slice(0, 100)
        .map((r, i) => ({
          id: String(r.id || `saved-${i + 1}`),
          kind: ['guardian', 'report', 'note'].includes(r.kind) ? r.kind : 'note',
          title: String(r.title || 'Saved research').slice(0, 160),
          body: String(r.body || '').slice(0, 4000),
          href: typeof r.href === 'string' && r.href.startsWith('#/') ? r.href.slice(0, 300) : '#/saved',
          createdAt: String(r.createdAt || ''),
        }))
    : [];
  const alertRules = Array.isArray(raw.alertRules)
    ? raw.alertRules.filter((r) => r && typeof r === 'object' && r.assetTicker && Number.isFinite(Number(r.threshold)))
        .slice(0, 50)
        .map((r, i) => ({
          id: String(r.id || `rule-${i + 1}`),
          kind: 'crowded',
          assetTicker: String(r.assetTicker).toUpperCase().replace(/[^A-Z0-9.]/g, '').slice(0, 16),
          threshold: Math.max(1, Math.min(1000, Math.round(Number(r.threshold)))),
          status: r.status === 'triggered' ? 'triggered' : 'armed',
          lastTriggered: r.lastTriggered ? String(r.lastTriggered) : null,
          createdAt: String(r.createdAt || ''),
        }))
        .filter((r) => r.assetTicker)
    : [];
  const prefs = raw.alertPrefs && typeof raw.alertPrefs === 'object' ? raw.alertPrefs : {};
  const poll = Number(raw.settings?.pollSeconds);
  return {
    watchlists: lists.length ? lists : base.watchlists,
    alerts,
    alertPrefs: {
      crowded: prefs.crowded !== false,
      disagreement: prefs.disagreement !== false,
      verdict: prefs.verdict !== false,
      thesis: prefs.thesis !== false,
    },
    savedResearch,
    alertRules,
    settings: {
      pollSeconds: Number.isFinite(poll) ? Math.min(3600, Math.max(30, Math.round(poll))) : 120,
      browserNotifications: raw.settings?.browserNotifications === true,
    },
  };
}

// Workspace export and import: the honest sync alternative while
// account sync is not live. One JSON file carries watchlists, alert
// history and rules, saved research and preferences. Import runs the
// same sanitizer as device storage, so a damaged or hostile file can
// only ever produce a clean state, never broken shapes or links.
export const WORKSPACE_EXPORT_KIND = 'triad-workspace';
export const WORKSPACE_EXPORT_VERSION = 1;
const cleanPreferences = (prefs) => ({
  theme: ['dark', 'light'].includes(prefs?.theme) ? prefs.theme : null,
  motion: ['on', 'off'].includes(prefs?.motion) ? prefs.motion : null,
  howHidden: typeof prefs?.howHidden === 'boolean' ? prefs.howHidden : null,
});
export function exportWorkspace(state, preferences = {}, now = new Date().toISOString()) {
  const clean = sanitizeState(state);
  return {
    kind: WORKSPACE_EXPORT_KIND,
    version: WORKSPACE_EXPORT_VERSION,
    exportedAt: now,
    note: 'TRIAD workspace export. Watchlists, alerts, saved research and preferences from one device. Import it in Settings on another device.',
    state: clean,
    preferences: cleanPreferences(preferences),
    counts: {
      watchlists: clean.watchlists.length,
      watchedItems: clean.watchlists.reduce((n, w) => n + w.items.length, 0),
      alerts: clean.alerts.length,
      alertRules: clean.alertRules.length,
      savedResearch: clean.savedResearch.length,
    },
  };
}
export function exportAlertRules(state, now = new Date().toISOString()) {
  const clean = sanitizeState(state);
  return {
    kind: 'triad-alert-rules',
    version: WORKSPACE_EXPORT_VERSION,
    exportedAt: now,
    note: 'TRIAD crowded threshold alert rules. Counts are tracked traders, not capital.',
    alertPrefs: clean.alertPrefs,
    alertRules: clean.alertRules,
  };
}
// Accepts the export envelope or a bare state object. Returns null
// for anything that is not recognisably a TRIAD workspace, so the UI
// can refuse plainly instead of wiping the device with junk.
export function importWorkspace(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  let payload = raw;
  let preferences = {};
  if (raw.kind !== undefined || raw.state !== undefined) {
    if (raw.kind !== WORKSPACE_EXPORT_KIND) return null;
    if (Number(raw.version) > WORKSPACE_EXPORT_VERSION) return null;
    if (!raw.state || typeof raw.state !== 'object') return null;
    payload = raw.state;
    preferences = cleanPreferences(raw.preferences);
  }
  const recognisable = ['watchlists', 'alerts', 'alertRules', 'savedResearch', 'alertPrefs', 'settings']
    .some((key) => payload[key] !== undefined);
  if (!recognisable) return null;
  const state = sanitizeState(payload);
  return {
    state,
    preferences,
    counts: {
      watchlists: state.watchlists.length,
      watchedItems: state.watchlists.reduce((n, w) => n + w.items.length, 0),
      alerts: state.alerts.length,
      alertRules: state.alertRules.length,
      savedResearch: state.savedResearch.length,
    },
  };
}
