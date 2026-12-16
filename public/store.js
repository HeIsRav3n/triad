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
    if (!seen.has(id)) fresh.push({ id, kind, title, detail, href, at: now, read: false });
  };
  for (const row of overview?.crowded || []) {
    const ticker = row.asset?.ticker;
    if (prefs.crowded && watchedAssets.has(ticker)) {
      push(`crowded:${ticker}:${row.direction}`, 'crowded', `${ticker} positioning is crowded ${row.direction}`, `Net ${row.net}. Verdict ${row.verdict} at ${row.score}.`, `#/asset/${ticker}`);
    }
    if (prefs.verdict && watchedAssets.has(ticker) && row.verdict === 'FADE') {
      push(`fade:${ticker}`, 'verdict', `${ticker} verdict reads FADE`, `Score ${row.score}. The crowd side looks fragile.`, `#/asset/${ticker}`);
    }
  }
  for (const row of overview?.disagreement || []) {
    const ticker = row.asset?.ticker;
    if (prefs.disagreement && watchedAssets.has(ticker)) {
      push(`disagree:${ticker}`, 'disagreement', `Smart money disagrees with the crowd on ${ticker}`, `Smart ${row.smartDirection}, crowd ${row.crowdDirection}, gap ${row.gap}.`, `#/asset/${ticker}`);
    }
  }
  for (const t of overview?.thesisDevelopments || []) {
    if (prefs.thesis && t.assetTicker && watchedAssets.has(t.assetTicker)) {
      push(`thesis:${t.id}`, 'thesis', `Thesis on ${t.assetTicker}: ${t.title}`, `${t.side} side, importance ${t.importance}, ${t.backerCount} backers.`, '#/thesisradar');
    }
  }
  return { ...state, alerts: [...fresh, ...state.alerts].slice(0, 100) };
}
export function markAlertsRead(state) {
  return { ...state, alerts: state.alerts.map((a) => ({ ...a, read: true })) };
}
