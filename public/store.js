const plainNum = (v) => String(v ?? 'no data').replace(/^-/, '−');
// Pure watchlist and alert logic. Imported by the browser app and unit
// tested from Node. Persistence lives in the app layer (localStorage now,
// Neon Postgres schema provided for account sync later).
export const emptyState = () => ({
  watchlists: [{ id: 'main', name: 'Main watchlist', items: [] }],
  alerts: [],
  alertPrefs: { crowded: true, disagreement: true, verdict: true, thesis: true },
  settings: { pollSeconds: 120 },
});

const uid = () => Math.random().toString(36).slice(2, 9);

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
// item: { kind: 'asset'|'trader'|'thesis', key, label }
export function addItem(state, listId, item) {
  return {
    ...state,
    watchlists: state.watchlists.map((w) => {
      if (w.id !== listId) return w;
      if (w.items.some((i) => i.kind === item.kind && i.key === item.key)) return w;
      return { ...w, items: [...w.items, item] };
    }),
  };
}
export function removeItem(state, listId, kind, key) {
  return {
    ...state,
    watchlists: state.watchlists.map((w) =>
      w.id === listId ? { ...w, items: w.items.filter((i) => !(i.kind === kind && i.key === key)) } : w),
  };
}
export function isWatched(state, kind, key) {
  return state.watchlists.some((w) => w.items.some((i) => i.kind === kind && i.key === key));
}

// Derive alerts from a fresh overview snapshot against watched assets.
// Honest polling model: alerts appear when data is refreshed, not in
// realtime. Existing alert ids are kept so refresh never duplicates.
export function deriveAlerts(state, overview, now = new Date().toISOString()) {
  const watchedAssets = new Set(
    state.watchlists.flatMap((w) => w.items.filter((i) => i.kind === 'asset').map((i) => i.key.toUpperCase())),
  );
  const prefs = state.alertPrefs || {};
  const fresh = [];
  const seen = new Set(state.alerts.map((a) => a.id));
  const push = (id, kind, title, detail, href) => {
    if (!seen.has(id)) fresh.push({ id, kind, title, detail, href, at: now, read: false, mode: overview?.mode || null });
  };
  for (const row of overview?.crowded || []) {
    const ticker = row.asset?.ticker;
    if (prefs.crowded && watchedAssets.has(ticker)) {
      push(`crowded:${ticker}:${row.direction}`, 'crowded', `${ticker} positioning is crowded ${row.direction}`, `Net ${plainNum(row.net)}. Verdict ${row.verdict} at ${plainNum(row.score)}.`, `#/asset/${ticker}`);
    }
    if (prefs.verdict && watchedAssets.has(ticker) && row.verdict === 'FADE') {
      push(`fade:${ticker}`, 'verdict', `${ticker} verdict reads FADE`, `Score ${plainNum(row.score)}. The crowd side looks fragile.`, `#/asset/${ticker}`);
    }
  }
  for (const row of overview?.disagreement || []) {
    const ticker = row.asset?.ticker;
    if (prefs.disagreement && watchedAssets.has(ticker)) {
      push(`disagree:${ticker}`, 'disagreement', `Smart money disagrees with the crowd on ${ticker}`, `Smart ${row.smartDirection}, crowd ${row.crowdDirection}, gap ${plainNum(row.gap)}.`, `#/asset/${ticker}`);
    }
  }
  for (const t of overview?.thesisDevelopments || []) {
    if (prefs.thesis && t.assetTicker && watchedAssets.has(t.assetTicker)) {
      push(`thesis:${t.id}`, 'thesis', `Thesis on ${t.assetTicker}: ${t.title}`, `${t.side} side, importance ${plainNum(t.importance)}, ${plainNum(t.backerCount)} backers.`, '#/thesisradar');
    }
  }
  const retained = overview?.mode ? state.alerts.filter((a) => a.mode === overview.mode) : state.alerts;
  return { ...state, alerts: [...fresh, ...retained].slice(0, 100) };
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
          items: w.items
            .filter((item) => item && typeof item === 'object' && item.key !== undefined)
            .map((item) => ({
              kind: ['asset', 'trader', 'thesis'].includes(item.kind) ? item.kind : 'asset',
              key: String(item.key),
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
            })),
        }))
    : [];
  const alerts = Array.isArray(raw.alerts)
    ? raw.alerts.filter((a) => a && typeof a === 'object' && a.id && a.title)
        .map((a) => ({ ...a, read: Boolean(a.read), at: String(a.at || ''), href: String(a.href || '#/alerts'), mode: ['live','sample'].includes(a.mode) ? a.mode : null }))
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
    settings: { pollSeconds: Number.isFinite(poll) ? Math.max(30, poll) : 120 },
  };
}
