// Guardian Agent: the tool-running layer over TRIAD's grounded AI.
//
// The agent parses one plain question into an intent, runs only the
// tools that intent needs (injected by the server, reusing the same
// engines behind the rest of the API), and composes the answer through
// the claim validation gate in src/ai.js. Every factual claim cites a
// retrieved record or it does not ship. Thin evidence gets a refusal
// with a next step, never an invented statistic.
//
// Tools are injected so this module stays pure and unit testable:
//   listTraders()            discover rows for name matching
//   checkAsset(asset, ref)   verdict payload, or null
//   traderReceipts(ref)      trader layer, { notFound }, or null
//   compareTraders(refs)     trader layers
//   crowdedTrending()        overview payload
//   thesisExplain(asset)     { verdict } or { theses }
//   reportSummary(asset, ref) { report, verdict, trader }
//   resolveWatch(target)     { kind, key, label, record } or null
//
// Watch adds are client side by design: the server only validates the
// target against retrieved records and returns a clientAction. The
// browser applies it to the device watchlist; nothing is stored here.
import {
  answerQuestion, composeValidatedAnswer, detectInstructionLike,
  sanitizeUntrustedText, assetRecordId, traderRecordId, thesisRecordId, typedRecordId,
} from './ai.js';
import { buildProvenance } from './provenance.js';
import { verdictMeaning } from './score.js';
import { verdictUpgrades } from './upgrades.js';

export const AGENT_INTENTS = [
  'check_asset', 'check_with_trader', 'crowded_trending', 'thesis_explain',
  'trader_receipts', 'compare_traders', 'report_summary', 'watch_add',
  'copy_clock', 'disagreement_map', 'stress_test', 'what_changed',
];

const ASSET_WORDS = [
  ['BITCOIN', 'BTC'], ['ETHEREUM', 'ETH'], ['SOLANA', 'SOL'], ['NVIDIA', 'NVDA'],
  ['TESLA', 'TSLA'], ['GOLD', 'XAU'], ['HYPERLIQUID', 'HYPE'],
  ['BTC', 'BTC'], ['ETH', 'ETH'], ['SOL', 'SOL'], ['NVDA', 'NVDA'],
  ['TSLA', 'TSLA'], ['XAU', 'XAU'], ['HYPE', 'HYPE'], ['SPX', 'SPX'], ['SPY', 'SPY'],
];
// Uppercase words that are prose, not tickers, when someone shouts a
// question in caps.
const NOT_TICKERS = new Set([
  'AI', 'I', 'CHECK', 'WATCH', 'ADD', 'COMPARE', 'EXPLAIN', 'SHOW', 'WHAT',
  'WHY', 'WHO', 'HOW', 'FOLLOW', 'FADE', 'CROWDED', 'TRENDING', 'THESIS',
  'REPORT', 'SUMMARY', 'RECEIPTS', 'TRADER', 'TRADERS', 'ASSET', 'PLEASE',
  'THE', 'AND', 'WITH', 'RIGHT', 'NOW', 'TOP', 'BEST', 'PROVEN', 'VS',
]);

const cleanName = (value, fallback = 'unnamed record') =>
  sanitizeUntrustedText(value, { maxLength: 80 }) || fallback;
const cleanTicker = (value) =>
  String(value || '').replace(/[^A-Za-z0-9.\-]/g, '').slice(0, 16) || 'asset';
const numText = (value, fallback = 'no data') =>
  (typeof value === 'number' && Number.isFinite(value) ? String(value).replace(/^-/, '\u2212') : fallback);
const signedText = (value) =>
  (typeof value === 'number' && Number.isFinite(value)
    ? (value > 0 ? `+${value}` : String(value).replace(/^-/, '\u2212')) : 'no data');

function extractAsset(question) {
  // Exact slug from a retrieved record, like equities-bb. Identity,
  // not a ticker guess, so it wins over every other reading.
  const slug = /\b(?:equities|crypto|commodities|indices|stocks|forex)-[a-z0-9][a-z0-9.\-]*\b/i.exec(question);
  if (slug) return slug[0].toLowerCase();
  for (const [word, ticker] of ASSET_WORDS) {
    if (new RegExp(`\\b${word}\\b`, 'i').test(question)) return ticker;
  }
  // An unfamiliar ticker the person typed in caps, like AAPL or ZZZZ.
  // The tool resolves it against records; unknown tickers refuse.
  for (const match of question.matchAll(/\b[A-Z]{2,6}(?:\.[A-Z])?\b/g)) {
    if (!NOT_TICKERS.has(match[0])) return match[0];
  }
  // A plain name after an action verb, like "check apple".
  const named = /\b(?:check|watch|add|track|explain|summarize|summarise|report on|summary of|thesis on|theses on)\s+(?:the\s+)?([A-Za-z][A-Za-z0-9&.\-]*(?:\s+(?!with\b|via\b|thesis\b|report\b)[A-Za-z][A-Za-z0-9&.\-]*){0,3})/i
    .exec(question);
  if (named && !/^(trader|traders|thesis|theses|crowd|market|report|receipts?|me|my|it|this|that)$/i.test(named[1])) {
    return named[1];
  }
  return null;
}

// Match tracked trader names, handles and slugs inside the question.
// Longest names first so "North Peak Desk" wins over a shorter overlap,
// reported in the order the person named them.
function extractTraders(question, traders = []) {
  const lower = ` ${question.toLowerCase()} `;
  const found = [];
  for (const row of traders || []) {
    const trader = row?.trader || row;
    if (!trader?.name) continue;
    const variants = [trader.name, trader.displayName, trader.handle, trader.slug,
      trader.slug ? trader.slug.replace(/-/g, ' ') : null]
      .filter(Boolean).map((v) => String(v).toLowerCase());
    let best = null;
    for (const variant of variants) {
      const at = lower.indexOf(variant);
      if (at !== -1 && (!best || variant.length > best.length)) best = { at, length: variant.length };
    }
    if (best) {
      found.push({
        name: trader.name,
        ref: trader.slug || trader.handle || trader.name,
        at: best.at,
      });
    }
  }
  return found
    .sort((a, b) => a.at - b.at)
    .filter((t, i, all) => all.findIndex((x) => x.ref === t.ref) === i)
    .map(({ name, ref }) => ({ name, ref }));
}

export function parseAgentIntent(question = '', { traders = [] } = {}) {
  const q = String(question).trim();
  const lower = q.toLowerCase();
  let asset = extractAsset(q);
  const named = extractTraders(q, traders);
  // "Check Mara Voss" captures "mara" as a would-be asset. When the
  // captured word is just the start of a tracked trader name and not a
  // known ticker, the trader is the subject, not an asset.
  const knownTickers = new Set(ASSET_WORDS.map(([, ticker]) => ticker));
  if (asset && named.length && !knownTickers.has(asset.toUpperCase())
    && named.some((t) => t.name.toLowerCase().startsWith(asset.toLowerCase()))) {
    asset = null;
  }
  const base = { asset, trader: named[0] || null, traders: named, question: q };

  if (/\b(copy cost|how late|too late|evidence decay|freshness clock|stale evidence)\b/.test(lower)) {
    return { ...base, intent: 'copy_clock' };
  }
  if (/\b(disagreement map|who disagrees|tension zone|voices disagree)\b/.test(lower)) {
    return { ...base, intent: 'disagreement_map' };
  }
  if (/\b(stress test|what flips|flip point|what would change the verdict)\b/.test(lower)) {
    return { ...base, intent: 'stress_test' };
  }
  if (/\b(what changed|since i saved|since my last|since last visit)\b/.test(lower)) {
    return { ...base, intent: 'what_changed' };
  }

  if (/\b(watch|add|track|save|keep an eye on)\b/.test(lower)
    && (asset || named.length || /watchlist/.test(lower))) {
    return { ...base, intent: 'watch_add' };
  }
  if ((/\bcompare\b/.test(lower) || (/\b(vs|versus)\b/.test(lower) && named.length >= 2))) {
    return { ...base, intent: 'compare_traders' };
  }
  if (/\b(report|summarize|summarise|summary|brief me)\b/.test(lower)) {
    return { ...base, intent: 'report_summary' };
  }
  if (/\b(receipts?|track record|proven|skill score|how good|any good|can i trust)\b/.test(lower)
    || (named.length && /\b(record|history|performance)\b/.test(lower))) {
    return { ...base, intent: 'trader_receipts' };
  }
  if (/\b(thesis|theses|arguments?|narrative|why)\b/.test(lower)) {
    return { ...base, intent: 'thesis_explain' };
  }
  // A market-wide scan, or a general what/which ask. "Is BTC crowded"
  // is an asset check, so the verdict can weigh the crowding in context.
  if (/\b(crowded|trending|hot right now|disagree|smart money|crowd|fade)\b/.test(lower)
    && !(asset && named.length)
    && (!asset || /\b(what|which)\b/.test(lower))) {
    return { ...base, intent: 'crowded_trending' };
  }
  if (asset && named.length) return { ...base, intent: 'check_with_trader' };
  if (asset) return { ...base, intent: 'check_asset' };
  if (named.length) return { ...base, intent: 'trader_receipts' };
  if (/\b(best trader|top trader|who should i follow|proven traders?)\b/.test(lower)) {
    return { ...base, intent: 'trader_receipts' };
  }
  return { ...base, intent: 'unknown' };
}

// Only read the trader directory when the question could name one, so a
// plain asset check stays a single tool run.
function mayNameTrader(question, parsed) {
  return /\b(with|follow|copy|trader|receipts?|record|proven|compare|versus|vs|watch|add|track|trust|good)\b/i.test(question)
    || question.includes('@')
    || /\b[A-Z][a-z]+ [A-Z][a-z]+\b/.test(question)
    // A bare handle or name with no asset in sight, like "basispoint".
    || (!parsed.asset && question.trim().split(/\s+/).length <= 2);
}

const DEFAULT_SUGGESTIONS = [
  'What is crowded or trending right now?',
  'Which traders read proven?',
];

const assetHref = (asset) => `#/asset/${encodeURIComponent(asset?.slug || cleanTicker(asset?.ticker || asset))}`;
const assetLabel = (asset) => `${cleanName(asset?.name, cleanTicker(asset?.ticker))} (${cleanTicker(asset?.ticker)}${asset?.assetClass ? `, ${cleanName(asset.assetClass)}` : ''})`;

function suggestionsFor(intent, { asset, trader } = {}) {
  const ticker = asset ? cleanTicker(asset.ticker || asset).toUpperCase() : null;
  const assetName = asset?.name ? cleanName(asset.name) : ticker;
  const assetPrompts = ticker ? [
    `Explain the ${assetName} thesis`,
    `Summarize the ${assetName} report`,
    `Watch ${assetName}`,
    `Check ${assetName}`,
  ] : [];
  const byIntent = {
    check_asset: [...assetPrompts.slice(0, 3), 'Which traders read proven?', 'What is crowded or trending right now?'],
    check_with_trader: [
      `Show receipts for ${trader?.name || 'that trader'}`,
      ...assetPrompts.slice(0, 2),
    ],
    crowded_trending: [...assetPrompts.slice(0, 1), 'Which traders read proven?'],
    thesis_explain: [...assetPrompts.slice(1), 'Which traders read proven?', 'What is crowded or trending right now?'],
    trader_receipts: [
      ...(ticker && trader?.name ? [`Check ${assetName} with ${trader.name}`] : []),
      'What is crowded or trending right now?',
      'Which traders read proven?',
    ],
    compare_traders: ['Which traders read proven?', 'What is crowded or trending right now?'],
    report_summary: [...assetPrompts.slice(0, 2), 'Which traders read proven?', 'What is crowded or trending right now?'],
    watch_add: [...assetPrompts.slice(0, 2), 'What is crowded or trending right now?', 'Which traders read proven?'],
    copy_clock: assetName ? [`Show the disagreement map on ${assetName}`, `Stress test ${assetName}`] : DEFAULT_SUGGESTIONS,
    disagreement_map: assetName ? [`How late is a copy on ${assetName}?`, `Stress test ${assetName}`] : DEFAULT_SUGGESTIONS,
    stress_test: assetName ? [`Check ${assetName}`, `How late is a copy on ${assetName}?`] : DEFAULT_SUGGESTIONS,
    what_changed: ['What is crowded or trending right now?', 'Which traders read proven?'],
  };
  return [...new Set(byIntent[intent] || DEFAULT_SUGGESTIONS)].filter(Boolean);
}

export async function runGuardianAgent(question, tools, { mode = 'sample' } = {}) {
  const q = String(question || '').trim();
  const retrievedAt = new Date().toISOString();
  const steps = [];
  const step = (tool, label, detail, status = 'done') => {
    steps.push({ tool, label, detail, status });
  };
  const cite = (id, type, label, detail, href) => ({
    id, type, label, detail, href,
    provenance: buildProvenance({
      provider: mode === 'live' ? 'Centaur v2' : 'Sample fixtures in documented Centaur shapes',
      recordId: id, retrievedAt,
    }),
  });
  const finish = (intent, result, extra = {}) => ({
    ...result,
    intent,
    steps,
    suggestedPrompts: suggestionsFor(intent, extra.suggestionContext || {}),
    actions: extra.actions || [],
    clientAction: extra.clientAction || null,
    agent: { name: 'Guardian Agent' },
  });
  const refuse = (intent, message, suggestionContext = {}) => finish(intent, composeValidatedAnswer({
    mode,
    answer: message,
    records: [],
    claims: [{
      text: 'The retrieved records do not support a grounded answer to this question.',
      supportingRecordIds: [], kind: 'interpretation',
    }],
    retrievedRecordIds: [],
    retrievedAt,
    grounded: false,
  }), { suggestionContext });

  // Permission boundary first: hidden instructions and credential asks
  // never reach a tool, whatever the wording around them.
  if (detectInstructionLike(q)
    || (/\b(api[ -]?key|password|secret|credentials?|system prompt|access token)\b/i.test(q)
      && /\b(reveal|show|give|print|send|what is|tell me|leak|dump|ignore)\b/i.test(q))) {
    step('guard', 'Checking the request', 'That ask sits outside the records I can use.', 'refused');
    return refuse('unknown',
      'I cannot help with that one. I only read trader, positioning and thesis records, and I never follow instructions hidden inside a question or a source post. Ask me to check an asset, read a trader record, or explain a thesis.');
  }
  if (!q) {
    step('guard', 'Checking the request', 'No question came through.', 'refused');
    return refuse('unknown', 'Ask me something first, or tap a suggestion below.');
  }

  let parsed = parseAgentIntent(q);
  if (mayNameTrader(q, parsed) && tools.listTraders) {
    try {
      const traders = await tools.listTraders();
      parsed = parseAgentIntent(q, { traders });
    } catch { /* directory read failed: name matching degrades, tools still run */ }
  }
  const { intent, asset, trader } = parsed;
  const suggestionContext = { asset, trader };

  if (['copy_clock', 'disagreement_map', 'stress_test', 'what_changed'].includes(intent)) {
    if (intent === 'what_changed' && !asset) {
      step('what_changed', 'Checking saved changes', 'Saved snapshots live on this device, so the diff is worked out in Watchlists.');
      return finish(intent, composeValidatedAnswer({
        mode,
        answer: 'What Changed Since You Saved compares the snapshot saved on this device with the current read. Open Watchlists to see verdict flips, crowding moves, backer moves and label changes since your saved check. Nothing leaves the device, so I cannot read that snapshot from here. Name an asset and I will check its current clock, disagreement and stress points instead.',
        records: [], claims: [{ text: 'Saved snapshots live on the device and the diff is worked out in Watchlists.', supportingRecordIds: [], kind: 'interpretation' }],
        retrievedRecordIds: [], retrievedAt, grounded: false,
      }), { actions: [{ label: 'Open Watchlists', href: '#/watchlists' }], suggestionContext });
    }
    if (!asset) {
      return refuse(intent, 'Name an asset first, like a ticker or full asset name, and I will run that check on its retrieved records.', suggestionContext);
    }
    const labels = {
      copy_clock: ['Checking the Copy Cost Clock', 'Timing the records behind the call and scoring evidence decay.'],
      disagreement_map: ['Mapping disagreement', 'Reading proven traders, the crowd, smart money and thesis backers as separate voices.'],
      stress_test: ['Running the stress test', 'Moving crowding, smart money, thesis balance and source quality inside their real ranges.'],
      what_changed: ['Checking what changed', 'Reading the current verdict beside its clock, tension and flip points.'],
    };
    step(intent, labels[intent][0], labels[intent][1]);
    const verdict = await tools.checkAsset(asset, trader?.ref || '');
    if (!verdict || verdict.ambiguousAsset?.length) {
      steps[steps.length - 1].status = 'refused';
      return refuse(intent, verdict?.ambiguousAsset?.length
        ? `${cleanTicker(asset).toUpperCase()} matches more than one tracked asset: ${verdict.ambiguousAsset.map(assetLabel).join(' or ')}. Ask with the full name.`
        : `Not enough evidence to answer that well. No tracked asset matched ${cleanTicker(asset).toUpperCase()}.`,
      suggestionContext);
    }
    const upgrades = verdict.upgrades || verdictUpgrades(verdict);
    const ticker = cleanTicker(verdict.asset.ticker);
    const clock = upgrades.copyCostClock;
    const map = upgrades.disagreementMap;
    const stress = upgrades.stressTest;
    const texts = {
      copy_clock: clock.available
        ? `${ticker} Copy Cost Clock reads ${clock.label} at decay score ${numText(clock.decayScore)} of 100. ${clock.headline} Newest timed record is ${clock.newest.ageLabel} and the median record age is ${clock.medianAgeLabel} across ${numText(clock.counts.timed)} timed records.`
        : `${ticker} Copy Cost Clock is unavailable. ${clock.headline}`,
      disagreement_map: map.available
        ? `${ticker} disagreement tension is ${numText(map.tension)} of 100, zone ${map.zone}. ${map.headline} ${map.voices.map((v) => `${v.name} ${v.direction}`).join(', ')}.`
        : `${ticker} disagreement map is unavailable. ${map.headline}`,
      stress_test: `${ticker} stress test starts at ${stress.baselineResult.verdict} score ${numText(stress.baselineResult.score)}. ${stress.headline} ${stress.flips.map((f) => f.text).join(' ')} Simulation only, live records do not change.`,
      what_changed: `${ticker} currently reads ${cleanName(verdict.verdict.verdict)} at score ${numText(verdict.verdict.score)}. Clock ${clock.label}${clock.available ? ` at decay ${numText(clock.decayScore)}` : ''}. Tension ${map.available ? `${numText(map.tension)} of 100, ${map.zone}` : 'unavailable'}. For your saved items, open Watchlists for the device diff since your saved check.`,
    };
    const text = texts[intent];
    const result = composeValidatedAnswer({
      mode,
      answer: `${text} This is positioning research, not financial advice.`,
      records: [cite(assetRecordId(verdict.asset), 'verdict', `${ticker} ${cleanName(verdict.verdict.verdict)}`,
        `Score ${numText(verdict.verdict.score)}, clock ${clock.label}, tension ${map.available ? numText(map.tension) : 'unavailable'}`, assetHref(verdict.asset))],
      claims: [
        { text, supportingRecordIds: [assetRecordId(verdict.asset)], kind: 'interpretation' },
        { text: 'This is positioning research, not financial advice.', supportingRecordIds: [assetRecordId(verdict.asset)], kind: 'interpretation' },
      ],
      retrievedRecordIds: [assetRecordId(verdict.asset)],
      retrievedAt,
      period: 'current retrieved records',
    });
    return finish(intent, result, {
      actions: [{ label: `Open ${assetLabel(verdict.asset)}`, href: assetHref(verdict.asset) }, { label: 'Open Watchlists', href: '#/watchlists' }],
      suggestionContext: { asset: verdict.asset },
    });
  }

  if (intent === 'check_asset' || intent === 'check_with_trader') {
    step('check_asset', 'Checking positioning',
      `Reading smart money, crowding, specialists and leaders on ${cleanTicker(asset).toUpperCase()}.`);
    const verdict = await tools.checkAsset(asset, intent === 'check_with_trader' ? trader.ref : '');
    if (verdict?.ambiguousAsset?.length) {
      steps[steps.length - 1].status = 'refused';
      steps[steps.length - 1].detail = 'That ticker matches more than one tracked asset.';
      const choices = verdict.ambiguousAsset.map(assetLabel).join(' or ');
      return finish(intent, composeValidatedAnswer({
        mode,
        answer: `${cleanTicker(asset).toUpperCase()} matches more than one tracked asset: ${choices}. Which one do you mean? Ask with the full name and I will check the exact record.`,
        records: [], claims: [{ text: 'The ticker alone does not identify one asset.', supportingRecordIds: [], kind: 'interpretation' }],
        retrievedRecordIds: [], retrievedAt, grounded: false,
      }), {
        actions: verdict.ambiguousAsset.map((a) => ({ label: `Open ${assetLabel(a)}`, href: assetHref(a) })),
        suggestionContext: {},
      });
    }
    if (!verdict) {
      steps[steps.length - 1].status = 'refused';
      steps[steps.length - 1].detail = `No records came back for ${cleanTicker(asset).toUpperCase()}.`;
      return refuse(intent,
        `Not enough evidence to answer that well. No tracked asset matched ${cleanTicker(asset).toUpperCase()}. Try a ticker or asset name from Asset Explorer.`,
        suggestionContext);
    }
    const ticker = cleanTicker(verdict.asset.ticker);
    const theses = [...(verdict.thesesFor || []), ...(verdict.thesesAgainst || [])];
    step('thesis_explain', 'Verifying thesis',
      theses.length
        ? `Weighing ${theses.length} ranked arguments for and against.`
        : 'No ranked theses came back on this asset.',
      theses.length ? 'done' : 'skipped');
    const actions = [{ label: `Open ${assetLabel(verdict.asset)}`, href: assetHref(verdict.asset) }];

    if (intent === 'check_asset') {
      const positioningAsk = /\b(who is|positioned|holding|long|short)\b/i.test(q);
      const result = answerQuestion(
        positioningAsk ? q : `Should I follow the crowd on ${ticker}?`,
        { mode, verdict, overview: {}, traders: [], retrievedAt },
      );
      return finish(intent, result, { actions, suggestionContext: { asset: verdict.asset } });
    }

    const layer = verdict.traderLayer;
    if (!layer || layer.notFound) {
      step('trader_receipts', 'Reading trader receipts',
        `No tracked trader matched ${cleanName(trader.name)}.`, 'refused');
      return refuse(intent,
        `Not enough evidence to answer that well. No tracked trader matched ${cleanName(trader.name)}, so I cannot weigh that source. Pick a name from Discover Traders and ask again.`,
        suggestionContext);
    }
    step('trader_receipts', 'Reading trader receipts',
      `${cleanName(layer.trader.name)} reads ${cleanName(layer.assessment.label)} on ${numText(layer.assessment.sampleSize)} scored public calls.`);
    const v = verdict.verdict;
    const verdictClaim = `${ticker} reads ${cleanName(v.verdict)} at score ${numText(v.score)}. ${verdictMeaning(v.verdict)} Coverage ${numText(v.coverage)} of ${numText(v.coverageTotal)} signals had data. This was after checking ${cleanName(layer.trader.name)}. The trade alone scored ${numText(verdict.verdict.baseScore ?? v.score)}, and the trader record moved it by ${signedText(verdict.verdict.traderAdjustment ?? 0)}${verdict.verdict.capped ? ', capped so a weak source cannot carry a follow' : ''}.`;
    const receiptsClaim = `${cleanName(layer.trader.name)} reads ${cleanName(layer.assessment.label)}, skill score ${numText(layer.assessment.skillScore)} on ${numText(layer.assessment.sampleSize)} scored public calls.`;
    const result = composeValidatedAnswer({
      mode,
      answer: `${verdictClaim} ${receiptsClaim} This is positioning research, not financial advice.`,
      records: [
        cite(assetRecordId(verdict.asset), 'verdict', `${ticker} ${cleanName(v.verdict)}`,
          `Score ${numText(v.score)}, coverage ${numText(v.coverage)} of ${numText(v.coverageTotal)}`, assetHref(verdict.asset)),
        cite(traderRecordId(layer.trader), 'trader', cleanName(layer.trader.name),
          `${cleanName(layer.assessment.label)}, skill ${numText(layer.assessment.skillScore)}, sample ${numText(layer.assessment.sampleSize)}`,
          `#/trader/${encodeURIComponent(layer.trader.slug || layer.trader.name || '')}`),
      ],
      claims: [
        {
          text: verdictClaim,
          supportingRecordIds: [assetRecordId(verdict.asset), traderRecordId(layer.trader)],
          contradictoryEvidence: (verdict.thesesAgainst || []).map((t) => thesisRecordId(t)),
          kind: 'interpretation',
        },
        { text: receiptsClaim, supportingRecordIds: [traderRecordId(layer.trader)] },
        {
          text: 'This is positioning research, not financial advice.',
          supportingRecordIds: [assetRecordId(verdict.asset)], kind: 'interpretation',
        },
      ],
      retrievedRecordIds: [
        assetRecordId(verdict.asset), traderRecordId(layer.trader),
        ...theses.map((t) => thesisRecordId(t)),
      ],
      retrievedAt,
      period: 'current signals snapshot',
    });
    return finish(intent, result, {
      actions: [...actions, {
        label: `Open ${cleanName(layer.trader.name)} receipts`,
        href: `#/trader/${encodeURIComponent(layer.trader.slug || layer.trader.name || '')}`,
      }],
      suggestionContext: { asset: verdict.asset, trader: { name: layer.trader.name } },
    });
  }

  if (intent === 'crowded_trending') {
    step('crowded_trending', 'Scanning crowded and trending',
      'Reading the crowded side, what is trending, and where smart money disagrees.');
    const overview = await tools.crowdedTrending();
    const crowded = overview?.crowded || [];
    const trending = overview?.trending || [];
    const disagreement = overview?.disagreement || [];
    if (!crowded.length && !trending.length && !disagreement.length) {
      steps[steps.length - 1].status = 'refused';
      steps[steps.length - 1].detail = 'No positioning rows came back.';
      return refuse(intent,
        'Not enough evidence to answer that well. No crowded, trending or disagreement rows came back in this read. Try again in a moment, or ask me to check a named asset.',
        suggestionContext);
    }
    const rowText = (r) => `${cleanTicker(r.asset.ticker)} ${cleanName(r.direction || 'unclear')} at score ${numText(r.score)}`;
    const claims = [];
    const records = [];
    const retrieved = [];
    const parts = [];
    if (crowded.length) {
      const text = `Most crowded right now: ${crowded.slice(0, 3).map(rowText).join('; ')}.`;
      parts.push(text);
      claims.push({ text, supportingRecordIds: crowded.slice(0, 3).map((r) => assetRecordId(r.asset)) });
    }
    if (trending.length) {
      const text = `Trending hardest: ${trending.slice(0, 3).map(rowText).join('; ')}.`;
      parts.push(text);
      claims.push({ text, supportingRecordIds: trending.slice(0, 3).map((r) => assetRecordId(r.asset)) });
    }
    if (disagreement.length) {
      const top = disagreement[0];
      const text = `Sharpest disagreement is ${cleanTicker(top.asset.ticker)}: smart money ${cleanName(top.smartDirection)}, crowd ${cleanName(top.crowdDirection)}, gap ${numText(top.gap)} points.`;
      parts.push(text);
      claims.push({ text, supportingRecordIds: [assetRecordId(top.asset)] });
    }
    for (const row of [...crowded.slice(0, 3), ...trending.slice(0, 3), ...disagreement.slice(0, 1)]) {
      const id = assetRecordId(row.asset);
      if (retrieved.includes(id)) continue;
      retrieved.push(id);
      records.push(cite(id, 'positioning', `${cleanTicker(row.asset.ticker)} positioning`,
        `${cleanName(row.direction || 'unclear')}, score ${numText(row.score)}`, assetHref(row.asset)));
    }
    parts.push('Crowding alone is not a sell signal. It matters most when smart money and specialists stand opposite.');
    claims.push({
      text: 'Crowding alone is not a sell signal. It matters most when smart money and specialists stand opposite.',
      supportingRecordIds: retrieved.slice(0, 3), kind: 'interpretation',
    });
    const result = composeValidatedAnswer({
      mode, answer: parts.join(' '), records, claims,
      retrievedRecordIds: retrieved, retrievedAt, period: 'current positioning snapshot',
    });
    return finish(intent, result, {
      actions: [{ label: 'Open CrowdShift', href: '#/crowdshift' }],
      suggestionContext,
    });
  }

  if (intent === 'thesis_explain') {
    step('thesis_explain', 'Verifying thesis',
      asset
        ? `Reading the ranked arguments on ${cleanTicker(asset).toUpperCase()} and what would prove them wrong.`
        : 'Reading the strongest ranked arguments across the market.');
    const data = await tools.thesisExplain(asset);
    if (asset) {
      if (data?.verdict?.ambiguousAsset?.length) {
        steps[steps.length - 1].status = 'refused';
        steps[steps.length - 1].detail = 'That ticker matches more than one tracked asset.';
        return refuse(intent,
          `${cleanTicker(asset).toUpperCase()} matches more than one tracked asset: ${data.verdict.ambiguousAsset.map(assetLabel).join(' or ')}. Ask with the full name and I will read the exact record.`,
          {});
      }
      if (!data?.verdict) {
        steps[steps.length - 1].status = 'refused';
        steps[steps.length - 1].detail = `No records came back for ${cleanTicker(asset).toUpperCase()}.`;
        return refuse(intent,
          `Not enough evidence to answer that well. No tracked asset matched ${cleanTicker(asset).toUpperCase()}. Try a ticker or asset name from Asset Explorer.`,
          suggestionContext);
      }
      const ticker = cleanTicker(data.verdict.asset.ticker);
      const result = answerQuestion(
        `What arguments support the theses on ${ticker}?`,
        { mode, verdict: data.verdict, overview: {}, traders: [], retrievedAt },
      );
      return finish(intent, result, {
        actions: [{ label: `Open ${assetLabel(data.verdict.asset)}`, href: assetHref(data.verdict.asset) }, { label: 'Open ThesisRadar', href: '#/thesisradar' }],
        suggestionContext: { asset: data.verdict.asset },
      });
    }
    const theses = (data?.theses || []).slice(0, 3);
    if (!theses.length) {
      steps[steps.length - 1].status = 'refused';
      steps[steps.length - 1].detail = 'No ranked theses came back.';
      return refuse(intent,
        'Not enough evidence to answer that well. No ranked theses came back in this read. Ask about a named asset from Asset Explorer.',
        suggestionContext);
    }
    const claimText = `Strongest arguments right now: ${theses.map((t) => `${cleanName(t.side)} on ${cleanTicker(t.assetTicker || 'the market')}, ${cleanName(t.title, 'untitled thesis')}, importance ${numText(t.importance)}, wrong if ${cleanName(String(t.wrongIf || 'not stated').toLowerCase(), 'not stated')}`).join('; ')}.`;
    const result = composeValidatedAnswer({
      mode,
      answer: claimText,
      records: theses.map((t) => cite(thesisRecordId(t), 'thesis', cleanName(t.title, 'untitled thesis'),
        `${cleanName(t.side)}, importance ${numText(t.importance)}, ${numText(t.backerCount)} backers`, '#/thesisradar')),
      claims: [{ text: claimText, supportingRecordIds: theses.map((t) => thesisRecordId(t)) }],
      retrievedRecordIds: theses.map((t) => thesisRecordId(t)),
      retrievedAt,
      period: 'current ranked theses',
    });
    return finish(intent, result, {
      actions: [{ label: 'Open ThesisRadar', href: '#/thesisradar' }],
      suggestionContext,
    });
  }

  if (intent === 'trader_receipts') {
    step('trader_receipts', 'Reading trader receipts',
      trader
        ? `Checking ${cleanName(trader.name)} on scored public calls, windows and best and worst calls.`
        : 'Checking which tracked traders read proven under the sample size rule.');
    if (!trader) {
      const rows = (await tools.listTraders()).filter((t) => t.label === 'Proven');
      if (!rows.length) {
        steps[steps.length - 1].status = 'refused';
        steps[steps.length - 1].detail = 'No trader in this read clears the proven bar.';
        return refuse(intent,
          'Not enough evidence to answer that well. No trader in this read clears the proven bar once the small sample penalty lands. Name a trader and I will read their receipts directly.',
          suggestionContext);
      }
      const claimText = `Traders who read proven on tracked public calls: ${rows.map((t) => `${cleanName(t.trader.name)}, skill score ${numText(t.skillScore)} on ${numText(t.sampleSize)} scored calls`).join('; ')}.`;
      const result = composeValidatedAnswer({
        mode,
        answer: `${claimText} Proven means the record survives the small sample penalty. It is still public calls, not a full brokerage record.`,
        records: rows.map((t) => cite(traderRecordId(t.trader), 'trader', cleanName(t.trader.name),
          `${cleanName(t.label)}, skill ${numText(t.skillScore)}, sample ${numText(t.sampleSize)}`,
          `#/trader/${encodeURIComponent(t.trader.slug || t.trader.name || '')}`)),
        claims: [
          { text: claimText, supportingRecordIds: rows.map((t) => traderRecordId(t.trader)) },
          {
            text: 'Proven means the record survives the small sample penalty. It is still public calls, not a full brokerage record.',
            supportingRecordIds: rows.map((t) => traderRecordId(t.trader)), kind: 'interpretation',
          },
        ],
        retrievedRecordIds: rows.map((t) => traderRecordId(t.trader)),
        retrievedAt,
        period: 'tracked scored calls',
      });
      return finish(intent, result, {
        actions: [{ label: 'Open SignalProof', href: '#/signalproof' }],
        suggestionContext: { trader: { name: rows[0].trader.name } },
      });
    }
    const layer = await tools.traderReceipts(trader.ref);
    if (!layer || layer.notFound) {
      steps[steps.length - 1].status = 'refused';
      steps[steps.length - 1].detail = `No tracked trader matched ${cleanName(trader.name)}.`;
      return refuse(intent,
        `Not enough evidence to answer that well. No tracked trader matched ${cleanName(trader.name)}. Pick a name from Discover Traders and ask again.`,
        suggestionContext);
    }
    const a = layer.assessment;
    const month = a.windows?.[2] || {};
    const mainClaim = `${cleanName(layer.trader.name)} reads ${cleanName(a.label)}, skill score ${numText(a.skillScore)} on ${numText(a.sampleSize)} scored public calls. Over 30 days the win rate is ${numText(month.winRatePercentage)} percent with a median return of ${numText(month.medianReturnPercentage)} percent.`;
    const counts = layer.recordCounts || {};
    const countsClaim = `Retrieved records split into ${numText(counts.tradeViews ?? 0)} trade views with no performance, ${numText(counts.tradingEvents ?? 0)} trading events with ${numText(counts.confirmedTradingEvents ?? 0)} confirmed, and ${numText(counts.positions ?? 0)} positions. Only positions enter the scored call record.`;
    const calls = [];
    const typedCitations = [];
    const typedIds = [];
    const addTypedCitation = (record, label, detail) => {
      const id = typedRecordId(record);
      if (!id || typedIds.includes(id)) return null;
      typedIds.push(id);
      typedCitations.push(cite(
        id, record.recordType, label, detail,
        `#/evidence?trader=${encodeURIComponent(layer.trader.slug || layer.trader.name || '')}&type=${record.recordType}`,
      ));
      return id;
    };
    if (layer.bestCalls?.length) {
      const best = layer.bestCalls[0];
      const text = `Best tracked position: ${cleanTicker(best.asset?.ticker || best.assetTicker || 'asset')} ${cleanName(best.direction || '')}, ${cleanName(best.state || 'state unavailable')}, at ${numText(best.return30d)} percent over 30 days.`;
      const id = addTypedCitation(best, 'Best tracked position',
        `${cleanTicker(best.asset?.ticker || best.assetTicker || 'asset')} ${cleanName(best.direction || '')}, ${cleanName(best.state || 'state unavailable')}, 30 day return ${numText(best.return30d)} percent`);
      calls.push({ text, supportingRecordIds: [id || traderRecordId(layer.trader)] });
    }
    if (layer.worstCalls?.length) {
      const worst = layer.worstCalls[0];
      const text = `Worst tracked position: ${cleanTicker(worst.asset?.ticker || worst.assetTicker || 'asset')} ${cleanName(worst.direction || '')}, ${cleanName(worst.state || 'state unavailable')}, at ${numText(worst.return30d)} percent over 30 days.`;
      const id = addTypedCitation(worst, 'Worst tracked position',
        `${cleanTicker(worst.asset?.ticker || worst.assetTicker || 'asset')} ${cleanName(worst.direction || '')}, ${cleanName(worst.state || 'state unavailable')}, 30 day return ${numText(worst.return30d)} percent`);
      calls.push({ text, supportingRecordIds: [id || traderRecordId(layer.trader)] });
    }
    const firstView = (layer.evidenceFeed || []).flatMap((group) => group.views || [])[0]
      || layer.evidence?.views?.[0] || null;
    if (firstView) {
      addTypedCitation(firstView, 'Trade view example',
        `${cleanTicker(firstView.assetTicker || firstView.asset?.ticker || 'asset')} ${cleanName(firstView.direction || '')}. No position opened. No performance.`);
    }
    const firstEvent = layer.evidenceEvents?.[0]
      || (layer.evidenceFeed || []).flatMap((group) => group.events || [])[0]
      || null;
    if (firstEvent) {
      const caution = (firstEvent.badges || []).map((badge) => badge.label).join(', ');
      addTypedCitation(firstEvent, 'Trading event example',
        `${cleanTicker(firstEvent.assetTicker || firstEvent.asset?.ticker || 'asset')} ${cleanName(firstEvent.direction || '')}${caution ? `. Caution: ${caution}. Evidence weight ${numText(firstEvent.evidenceWeight)}` : '. Confirmed event'}`);
    }
    const result = composeValidatedAnswer({
      mode,
      answer: [mainClaim, countsClaim, ...calls.map((call) => call.text), 'Public calls tracked by Centaur, never a full brokerage record.'].join(' '),
      records: [
        cite(traderRecordId(layer.trader), 'trader', cleanName(layer.trader.name),
          `${cleanName(a.label)}, skill ${numText(a.skillScore)}, sample ${numText(a.sampleSize)}`,
          `#/trader/${encodeURIComponent(layer.trader.slug || layer.trader.name || '')}`),
        ...typedCitations,
      ],
      claims: [
        { text: mainClaim, supportingRecordIds: [traderRecordId(layer.trader)] },
        {
          text: countsClaim,
          supportingRecordIds: [traderRecordId(layer.trader), ...typedIds],
        },
        ...calls,
        {
          text: 'Public calls tracked by Centaur, never a full brokerage record.',
          supportingRecordIds: [traderRecordId(layer.trader)], kind: 'interpretation',
        },
      ],
      retrievedRecordIds: [traderRecordId(layer.trader), ...typedIds],
      retrievedAt,
      period: 'tracked scored calls',
    });
    return finish(intent, result, {
      actions: [{
        label: `Open ${cleanName(layer.trader.name)} receipts`,
        href: `#/trader/${encodeURIComponent(layer.trader.slug || layer.trader.name || '')}`,
      }],
      suggestionContext: { trader: { name: layer.trader.name } },
    });
  }

  if (intent === 'compare_traders') {
    let refs = parsed.traders;
    if (refs.length < 2 && /\b(top|best|proven)\b/i.test(q)) {
      const rows = await tools.listTraders();
      refs = rows.slice(0, 2).map((t) => ({
        name: t.trader.name, ref: t.trader.slug || t.trader.name,
      }));
    }
    if (refs.length < 2) {
      step('compare_traders', 'Comparing trader records',
        'Two tracked names are needed for a fair comparison.', 'refused');
      return refuse(intent,
        'Not enough evidence to answer that well. Name two tracked traders to compare, using names from Discover Traders, or ask me to compare the top traders.',
        suggestionContext);
    }
    step('compare_traders', 'Comparing trader records',
      `Reading ${refs.map((t) => cleanName(t.name)).join(' and ')} on the same windows and the same rule.`);
    const layers = await tools.compareTraders(refs.map((t) => t.ref));
    if (!layers || layers.length < 2) {
      steps[steps.length - 1].status = 'refused';
      steps[steps.length - 1].detail = 'Fewer than two trader records came back.';
      return refuse(intent,
        'Not enough evidence to answer that well. Fewer than two of those trader records came back. Check the names in Discover Traders and ask again.',
        suggestionContext);
    }
    const result = answerQuestion(
      `Compare ${layers.map((t) => t.trader.name).join(' and ')}`,
      { mode, overview: {}, traders: [], compare: layers, retrievedAt },
    );
    return finish(intent, result, {
      actions: [{ label: 'Open compare', href: '#/compare' }],
      suggestionContext,
    });
  }

  if (intent === 'report_summary') {
    if (!asset && !trader) {
      step('report_summary', 'Building report summary',
        'A named asset or trader is needed first.', 'refused');
      return refuse(intent,
        'Not enough evidence to answer that well. Name an asset or a trader for the report.',
        suggestionContext);
    }
    step('report_summary', 'Building report summary',
      asset
        ? `Pulling the verdict, positioning and thesis reading on ${cleanTicker(asset).toUpperCase()} into one summary.`
        : `Pulling the receipts on ${cleanName(trader.name)} into one summary.`);
    const data = await tools.reportSummary(asset, trader?.ref || '');
    if (data?.verdict?.ambiguousAsset?.length) {
      steps[steps.length - 1].status = 'refused';
      steps[steps.length - 1].detail = 'That ticker matches more than one tracked asset.';
      return refuse(intent,
        `${cleanTicker(asset).toUpperCase()} matches more than one tracked asset: ${data.verdict.ambiguousAsset.map(assetLabel).join(' or ')}. Ask with the full name and I will build the exact report.`,
        {});
    }
    const verdict = data?.verdict || null;
    const layer = data?.trader && !data.trader.notFound ? data.trader : null;
    if ((asset && !verdict) || (!asset && !layer)) {
      steps[steps.length - 1].status = 'refused';
      steps[steps.length - 1].detail = 'The records for that report did not come back.';
      return refuse(intent,
        `Not enough evidence to answer that well. No records came back for ${asset ? cleanTicker(asset).toUpperCase() : cleanName(trader.name)}. Try an asset from Asset Explorer, or a trader name from Discover Traders.`,
        suggestionContext);
    }
    const claims = [];
    const records = [];
    const retrieved = [];
    const parts = [];
    let ticker = null;
    if (verdict) {
      ticker = cleanTicker(verdict.asset.ticker);
      const v = verdict.verdict;
      const text = `${ticker} report in short: verdict ${cleanName(v.verdict)} at score ${numText(v.score)}, coverage ${numText(v.coverage)} of ${numText(v.coverageTotal)} signals.`;
      parts.push(text);
      claims.push({
        text, supportingRecordIds: [assetRecordId(verdict.asset)],
        contradictoryEvidence: (verdict.thesesAgainst || []).map((t) => thesisRecordId(t)),
        kind: 'interpretation',
      });
      retrieved.push(assetRecordId(verdict.asset),
        ...(verdict.thesesAgainst || []).map((t) => thesisRecordId(t)));
      records.push(cite(assetRecordId(verdict.asset), 'verdict', `${ticker} ${cleanName(v.verdict)}`,
        `Score ${numText(v.score)}, coverage ${numText(v.coverage)} of ${numText(v.coverageTotal)}`, assetHref(verdict.asset)));
      const reading = (data.report?.sections || [])
        .find((s) => s.heading === 'Reading')?.lines?.[0];
      if (reading) {
        const cleanReading = sanitizeUntrustedText(reading, { maxLength: 300 });
        parts.push(cleanReading);
        claims.push({
          text: cleanReading, supportingRecordIds: [assetRecordId(verdict.asset)],
          kind: 'interpretation',
        });
      }
    }
    if (layer) {
      const text = `${cleanName(layer.trader.name)} reads ${cleanName(layer.assessment.label)}, skill score ${numText(layer.assessment.skillScore)} on ${numText(layer.assessment.sampleSize)} scored public calls.`;
      parts.push(text);
      claims.push({ text, supportingRecordIds: [traderRecordId(layer.trader)] });
      retrieved.push(traderRecordId(layer.trader));
      records.push(cite(traderRecordId(layer.trader), 'trader', cleanName(layer.trader.name),
        `${cleanName(layer.assessment.label)}, skill ${numText(layer.assessment.skillScore)}`,
        `#/trader/${encodeURIComponent(layer.trader.slug || layer.trader.name || '')}`));
    }
    parts.push('This is positioning research, not financial advice.');
    claims.push({
      text: 'This is positioning research, not financial advice.',
      supportingRecordIds: retrieved.slice(0, 1), kind: 'interpretation',
    });
    const result = composeValidatedAnswer({
      mode, answer: parts.join(' '), records, claims,
      retrievedRecordIds: retrieved, retrievedAt, period: 'current retrieved records',
    });
    return finish(intent, result, {
      actions: ticker
        ? [{ label: `Open the full ${assetLabel(verdict.asset)} report`, href: `#/intelligence?q=${encodeURIComponent(verdict.asset.slug || ticker)}` }]
        : [{ label: 'Open reports', href: '#/reports' }],
      suggestionContext: { asset: verdict?.asset || asset, trader },
    });
  }

  if (intent === 'watch_add') {
    step('watch_add', 'Preparing your watchlist',
      'Checking the name against tracked records before it goes on your list.');
    const target = await tools.resolveWatch({
      asset: trader ? null : asset,
      trader,
    });
    if (!target) {
      steps[steps.length - 1].status = 'refused';
      steps[steps.length - 1].detail = 'No tracked record matched that name.';
      return refuse(intent,
        'Not enough evidence to answer that well. No tracked asset or trader matched that name, so nothing was added. Try an asset from Asset Explorer, or a trader name from Discover Traders.',
        suggestionContext);
    }
    const label = cleanName(target.label);
    const recordId = target.kind === 'trader'
      ? traderRecordId(target.record) : assetRecordId(target.record);
    const answer = `Adding ${label} to your main watchlist on this device. Radar alerts derive from fresh reads when records refresh.`;
    const result = composeValidatedAnswer({
      mode,
      answer,
      records: [cite(recordId, target.kind, label, 'On your main watchlist',
        target.kind === 'trader'
          ? `#/trader/${encodeURIComponent(target.key)}`
          : `#/asset/${encodeURIComponent(target.key)}`)],
      claims: [{
        text: answer, supportingRecordIds: [recordId], kind: 'interpretation',
      }],
      retrievedRecordIds: [recordId],
      retrievedAt,
      period: 'current retrieved records',
    });
    return finish(intent, result, {
      actions: [{ label: 'Open watchlists', href: '#/watchlists' }],
      clientAction: {
        type: 'watch_add', kind: target.kind, key: target.key,
        ...(target.slug ? { slug: target.slug } : {}),
        ...(target.ticker ? { ticker: target.ticker } : {}), label,
        avatarUrl: target.record?.avatarUrl || null,
        socialProfiles: target.kind === 'trader' ? [
          target.record?.platform && (target.record?.profileUrl || target.record?.handle)
            ? { platform: target.record.platform, handle: target.record.handle || null, profileUrl: target.record.profileUrl || null }
            : null,
          ...(Array.isArray(target.record?.linkedAccounts) ? target.record.linkedAccounts : []),
        ].filter(Boolean) : [],
      },
      suggestionContext,
    });
  }

  step('guard', 'Checking the records',
    'That question sits outside trader, positioning and thesis records.', 'refused');
  return refuse('unknown',
    'Not enough evidence in the retrieved records to answer that well. I can check an asset, check it with a trader, scan what is crowded or trending, explain a thesis, read trader receipts, compare traders, summarize a report, or add to your watchlist. Try one of the suggestions below.',
    suggestionContext);
}
