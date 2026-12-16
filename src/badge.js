// Live verdict badge: /badge/<ticker>.svg. A shields-style SVG that
// shows the current TRIAD verdict and score, for READMEs, docs, blog
// posts and dashboards. Embed it inside a link to /v/<ticker> so a
// click opens the full second opinion. Text only, no scripts.

const COLORS = { FOLLOW: '#1f9d63', FADE: '#d9483b', 'NO EDGE': '#7a8290' };
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// Verdana 11px average advance is about 6.6px; good enough for badges.
const width = (text) => Math.round(String(text).length * 6.6 + 14);

export function verdictBadgeSvg({ query = '', payload = null } = {}) {
  const v = payload?.verdict;
  const ticker = (payload?.asset?.ticker || String(query).toUpperCase() || 'TRIAD').slice(0, 16);
  const left = `TRIAD ${ticker}`;
  const right = v ? `${v.verdict} ${String(v.score).replace(/^-/, '−')}` : 'no data';
  const color = v ? (COLORS[v.verdict] || COLORS['NO EDGE']) : '#9aa1ab';
  const lw = width(left);
  const rw = width(right);
  const total = lw + rw;
  const label = `${left}: ${right}${payload?.mode === 'sample' ? ' (sample data)' : ''}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${total}" height="20" role="img" aria-label="${esc(label)}">
<title>${esc(label)}</title>
<linearGradient id="s" x2="0" y2="100%"><stop offset="0" stop-color="#bbb" stop-opacity=".1"/><stop offset="1" stop-opacity=".1"/></linearGradient>
<clipPath id="r"><rect width="${total}" height="20" rx="3" fill="#fff"/></clipPath>
<g clip-path="url(#r)"><rect width="${lw}" height="20" fill="#14161b"/><rect x="${lw}" width="${rw}" height="20" fill="${color}"/><rect width="${total}" height="20" fill="url(#s)"/></g>
<g fill="#fff" text-anchor="middle" font-family="Verdana,Geneva,DejaVu Sans,sans-serif" font-size="11">
<text x="${lw / 2}" y="14">${esc(left)}</text><text x="${lw + rw / 2}" y="14">${esc(right)}</text>
</g></svg>`;
}
