#!/usr/bin/env node
// TRIAD command line: a second opinion before you copy, in the terminal.
//
//   triad check BTC
//   triad check NVDA --trader somehandle
//   triad crowded | trending | theses | trader <handle>
//   triad compare <handle> <handle> | health | help
//
// The CLI is a thin client over the public TRIAD API. It invents no
// numbers of its own: every figure printed comes from the API reply,
// and --json prints that reply exactly as received. Human output is
// plain language only, with no internal error codes. Errors say what
// happened and what to try next.
//
// Base URL order: --api-url flag, then TRIAD_API_URL, then the live
// deployment. Requests time out after 15 seconds. Verdict colours
// (FOLLOW green, FADE red, NO EDGE amber) appear only on a real
// terminal and never when NO_COLOR is set or --no-color is passed.
//
// Exit codes: 0 success, 1 the API could not answer or the thing asked
// for was not found, 2 the command itself was not understood.

import { pathToFileURL } from 'node:url';

export const DEFAULT_API_URL = 'https://triad-0sho.onrender.com';
export const TIMEOUT_MS = 15000;

const COMMANDS = ['check', 'clock', 'map', 'stress', 'crowded', 'trending', 'theses', 'trader', 'compare', 'health', 'help'];

export class CliError extends Error {
  constructor(message, { exitCode = 1, raw = null, status = null } = {}) {
    super(message);
    this.name = 'CliError';
    this.exitCode = exitCode;
    this.raw = raw;
    this.status = status;
  }
}

const usageError = (message) => new CliError(message, { exitCode: 2 });

// ---------------------------------------------------------------- args

export function parseArgs(argv) {
  const options = {
    json: false, noColor: false, help: false,
    apiUrl: null, trader: null, asset: null, side: null, limit: null,
  };
  const words = [];
  let flagsDone = false;

  const takeValue = (flag, inline, index) => {
    if (inline !== null) {
      if (!inline) throw usageError(`Flag ${flag} needs a value, like ${flag}=BTC.`);
      return [inline, index];
    }
    const next = argv[index + 1];
    if (next === undefined || next.startsWith('--')) {
      throw usageError(`Flag ${flag} needs a value after it.`);
    }
    return [next, index + 1];
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (!flagsDone && arg === '--') { flagsDone = true; continue; }
    if (!flagsDone && (arg === '--help' || arg === '-h')) { options.help = true; continue; }
    if (!flagsDone && arg.startsWith('--')) {
      const eq = arg.indexOf('=');
      const flag = eq === -1 ? arg : arg.slice(0, eq);
      const inline = eq === -1 ? null : arg.slice(eq + 1);
      if (flag === '--json' || flag === '--no-color') {
        if (inline !== null) throw usageError(`Flag ${flag} does not take a value.`);
        if (flag === '--json') options.json = true;
        else options.noColor = true;
        continue;
      }
      if (['--api-url', '--trader', '--asset', '--side', '--limit'].includes(flag)) {
        const [value, nextIndex] = takeValue(flag, inline, i);
        i = nextIndex;
        if (flag === '--api-url') options.apiUrl = value;
        else if (flag === '--trader') options.trader = value;
        else if (flag === '--asset') options.asset = value;
        else if (flag === '--side') options.side = value.toLowerCase();
        else options.limit = value;
        continue;
      }
      throw usageError(`Unknown flag ${flag}. Run triad help to see the flags that exist.`);
    }
    if (!flagsDone && arg.startsWith('-') && arg !== '-') {
      throw usageError(`Unknown flag ${arg}. Run triad help to see the flags that exist.`);
    }
    words.push(arg);
  }

  const [command = null, ...positionals] = words;
  if (options.help || command === 'help') {
    return { command: 'help', positionals: [], options };
  }
  if (command === null) return { command: 'help', positionals: [], options };
  if (!COMMANDS.includes(command)) {
    throw usageError(`Unknown command "${command}". Commands are: ${COMMANDS.join(', ')}.`);
  }

  const arity = {
    check: [1, 1, 'triad check <ticker>'],
    clock: [1, 1, 'triad clock <ticker>'],
    map: [1, 1, 'triad map <ticker>'],
    stress: [1, 1, 'triad stress <ticker>'],
    trader: [1, 1, 'triad trader <handle>'],
    compare: [2, 4, 'triad compare <handle> <handle>'],
    crowded: [0, 0, 'triad crowded'],
    trending: [0, 0, 'triad trending'],
    theses: [0, 0, 'triad theses'],
    health: [0, 0, 'triad health'],
  }[command];
  if (positionals.length < arity[0] || positionals.length > arity[1]) {
    const wanted = arity[0] === arity[1]
      ? (arity[0] === 0 ? 'no arguments' : `${arity[0]} argument${arity[0] === 1 ? '' : 's'}`)
      : `between ${arity[0]} and ${arity[1]} arguments`;
    throw usageError(`"${command}" takes ${wanted}. Usage: ${arity[2]}.`);
  }
  if (options.trader !== null && !['check', 'clock', 'map', 'stress'].includes(command)) {
    throw usageError('Flag --trader only works with check, like triad check BTC --trader somehandle.');
  }
  for (const flag of ['asset', 'side', 'limit']) {
    if (options[flag] !== null && command !== 'theses') {
      throw usageError(`Flag --${flag} only works with theses, like triad theses --asset BTC.`);
    }
  }
  if (options.side !== null && !['long', 'short'].includes(options.side)) {
    throw usageError('Flag --side must be long or short.');
  }
  if (options.limit !== null) {
    const limit = Number(options.limit);
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
      throw usageError('Flag --limit must be a whole number between 1 and 100.');
    }
    options.limit = limit;
  }
  return { command, positionals, options };
}

export function resolveBaseUrl(options = {}, env = {}) {
  const raw = options.apiUrl || env.TRIAD_API_URL || DEFAULT_API_URL;
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw usageError(`"${raw}" is not a valid API address. Use a full address like https://triad-0sho.onrender.com.`);
  }
  if (!['http:', 'https:'].includes(url.protocol)) {
    throw usageError(`"${raw}" is not a valid API address. It must start with http:// or https://.`);
  }
  return url.toString().replace(/\/+$/, '');
}

// --------------------------------------------------------------- colour

export function shouldUseColor({ env = {}, isTTY = false, noColorFlag = false } = {}) {
  if (noColorFlag) return false;
  if ('NO_COLOR' in env) return false;
  if (env.TERM === 'dumb') return false;
  return Boolean(isTTY);
}

const VERDICT_COLOURS = { FOLLOW: '32', FADE: '31', 'NO EDGE': '33' };

export function colourVerdict(word, useColor) {
  const code = VERDICT_COLOURS[word];
  if (!useColor || !code) return word;
  return `\x1b[1;${code}m${word}\x1b[0m`;
}

// ------------------------------------------------------------ API client

export function createClient({ baseUrl, fetchImpl = globalThis.fetch, timeoutMs = TIMEOUT_MS } = {}) {
  if (typeof fetchImpl !== 'function') {
    throw new CliError('This Node version has no fetch. TRIAD needs Node 20 or newer.');
  }
  async function get(path) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let response;
    try {
      response = await fetchImpl(`${baseUrl}${path}`, {
        headers: { accept: 'application/json', 'user-agent': 'triad-cli' },
        signal: controller.signal,
      });
    } catch (err) {
      if (err?.name === 'AbortError') {
        const wait = timeoutMs >= 1000
          ? `${Math.round(timeoutMs / 1000)} seconds`
          : `${timeoutMs} milliseconds`;
        throw new CliError(
          `TRIAD did not answer within ${wait} at ${baseUrl}. `
          + 'The free server may be waking up. Try again in a moment.',
        );
      }
      throw new CliError(
        `Could not reach TRIAD at ${baseUrl}. Check your connection, `
        + 'or point TRIAD_API_URL at a server that is running.',
      );
    } finally {
      clearTimeout(timer);
    }

    let envelope = null;
    try {
      envelope = JSON.parse(await response.text());
    } catch {
      throw new CliError(
        `TRIAD at ${baseUrl} sent a reply that was not readable data. `
        + 'Check that the address points at a TRIAD server.',
        { status: response.status },
      );
    }
    if (!response.ok || envelope?.success === false) {
      const message = envelope?.error?.message
        || (response.status === 404
          ? 'That was not found.'
          : response.status === 429
            ? 'Too many requests right now. Wait a minute and try again.'
            : 'TRIAD had a problem answering. Try again shortly.');
      const choices = envelope?.error?.choices;
      const choiceText = Array.isArray(choices) && choices.length
        ? `\nPick the exact one:\n${choices.map((a) => `  triad check ${a.slug || a.ticker}  (${a.name}, ${a.ticker}${a.assetClass ? `, ${a.assetClass}` : ''})`).join('\n')}`
        : '';
      throw new CliError(`${message}${choiceText}`, { raw: envelope, status: response.status });
    }
    return envelope;
  }
  return { get, baseUrl };
}

// ------------------------------------------------------------- formatting

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const signed = (v, digits = 0) => {
  const n = num(v);
  if (n === null) return null;
  let text = n.toFixed(digits);
  if (parseFloat(text) === 0) text = (0).toFixed(digits);
  return n > 0 && parseFloat(text) !== 0 ? `+${text}` : text.replace(/^-/, '\u2212');
};
const pct = (v) => {
  const n = num(v);
  return n === null ? null : `${signed(n, 1)}%`;
};
const plainPct = (v) => {
  const n = num(v);
  if (n === null) return null;
  const text = n.toFixed(1);
  return `${parseFloat(text) === 0 ? '0.0' : text.replace(/^-/, '\u2212')}%`;
};
const plainNum = (v) => (num(v) === null ? 'unknown' : String(v).replace(/^-/, '\u2212'));
const cap = (word) => (word ? word.charAt(0).toUpperCase() + word.slice(1) : word);

function modeLine(mode) {
  if (mode === 'sample') return 'Sample data. Labelled demo records, not live.';
  if (mode === 'live') return 'Live Centaur data.';
  return null;
}

function coverageSentence(coverage, total = 6) {
  const c = num(coverage);
  if (c === null) return null;
  const word = c >= 5 ? 'strong' : c >= 3 ? 'moderate' : c === 2 ? 'thin' : 'too thin to call';
  const missing = total - c;
  const tail = missing > 0 ? ' Missing signals score zero.' : '';
  return `Coverage: ${c} of ${total} signals had data (${word}).${tail}`;
}

const VERDICT_MEANINGS = {
  FOLLOW: 'Evidence leans with the crowd, source checked.',
  FADE: 'Crowd looks crowded or late, evidence leans against copying.',
  'NO EDGE': 'No clear advantage. Evidence is balanced or too weak, so TRIAD refuses to push you either way.',
};
const COMPONENT_NAMES = {
  smartMoney: 'Smart money alignment',
  crowding: 'Crowding cost',
  specialists: 'Specialist cluster',
  leaders: 'Leaders confluence',
  momentum: 'Momentum and timing',
  theses: 'Thesis balance',
};

function componentDetail(key, detail) {
  if (!detail) return null;
  const parts = [];
  if (key === 'smartMoney') {
    if (detail.smartDirection) {
      parts.push(`smart money net ${detail.smartDirection}${plainPct(detail.smartNetPercent) ? ` ${plainPct(detail.smartNetPercent)}` : ''}`);
    }
    if (detail.crowdDirection) {
      parts.push(`crowd net ${detail.crowdDirection}${plainPct(detail.crowdNetPercent) ? ` ${plainPct(detail.crowdNetPercent)}` : ''}`);
    }
  } else if (key === 'crowding') {
    if (detail.note) parts.push(detail.note);
    if (detail.crowdedDirection) {
      const count = num(detail.net) ?? num(detail.traderCount);
      parts.push(count === null
        ? `crowded ${detail.crowdedDirection}`
        : `${Math.abs(count)} traders net ${detail.crowdedDirection}`);
    }
    if (pct(detail.openReturnPercent)) parts.push(`open return ${pct(detail.openReturnPercent)}`);
  } else if (key === 'specialists') {
    if (detail.direction) {
      parts.push(detail.traderCount != null
        ? `${detail.traderCount} specialists ${detail.direction}`
        : `specialists ${detail.direction}`);
    }
    if (plainPct(detail.avgWinRatePercent)) parts.push(`average win rate ${plainPct(detail.avgWinRatePercent)}`);
    if (detail.note) parts.push(detail.note);
  } else if (key === 'leaders') {
    if (detail.direction) {
      parts.push(detail.traderCount != null
        ? `${detail.traderCount} leaders ${detail.direction}`
        : `leaders ${detail.direction}`);
    }
  } else if (key === 'momentum') {
    if (detail.trending?.direction) {
      const delta = signed(detail.trending.delta);
      parts.push(`trending ${detail.trending.direction}${delta ? `, net change ${delta}` : ''}`);
    }
    if (detail.early?.direction) {
      const move = pct(detail.early.movementPercent);
      parts.push(`early holders ${detail.early.direction}${move ? `, price moved ${move}` : ''}`);
    }
  } else if (key === 'theses') {
    if (detail.thesesCounted != null) parts.push(`${detail.thesesCounted} theses counted`);
    if (detail.longImportance != null && detail.shortImportance != null) {
      parts.push(`long weight ${plainNum(detail.longImportance)}, short weight ${plainNum(detail.shortImportance)}`);
    }
  }
  return parts.length ? parts.join(', ') : null;
}

function traderNameLine(trader) {
  if (!trader) return 'Unknown trader';
  const bits = [trader.name || 'Unknown trader'];
  if (trader.handle) bits.push(`@${trader.handle}`);
  if (trader.platform) bits.push(`on ${trader.platform}`);
  return bits.join(' ');
}

function capExplanation(verdict, assessment) {
  const capValue = num(assessment?.cap);
  if (capValue === null) return null;
  const label = (assessment.label || 'weak').toLowerCase();
  const article = /^[aeiou]/.test(label) ? 'an' : 'a';
  if (verdict?.capped) {
    return `Trader cap applied: the score is held at ${plainNum(verdict.score)} because ${article} ${label} source `
      + `cannot carry a follow on its own. The trade layer alone scored ${plainNum(verdict.baseScore)}.`;
  }
  return `Trader cap: ${article} ${label} source caps the score at ${plainNum(capValue)}, so it can never carry `
    + 'a follow on its own. The cap did not bind here.';
}

export function formatCheck(data, { useColor = false } = {}) {
  const verdict = data?.verdict || {};
  const asset = data?.asset || {};
  const lines = [];
  const ticker = asset.ticker || asset.symbol || 'Asset';
  const name = asset.name && asset.name !== ticker ? ` ${asset.name}` : '';
  const direction = verdict.actionDirection
    ? ` ${verdict.actionDirection}`
    : verdict.crowdDirection ? ` (crowd ${verdict.crowdDirection})` : '';
  lines.push(`${ticker}${name}: ${colourVerdict(verdict.verdict || 'NO EDGE', useColor)}${direction}`);
  lines.push(VERDICT_MEANINGS[verdict.verdict] || VERDICT_MEANINGS['NO EDGE']);

  const scoreBits = [`Score ${verdict.score === null || verdict.score === undefined ? 'unknown' : plainNum(verdict.score)} of 100`];
  if (num(verdict.baseScore) !== null && num(verdict.traderAdjustment)) {
    scoreBits.push(`trade layer ${plainNum(verdict.baseScore)}, trader adjustment ${signed(verdict.traderAdjustment)}`);
  }
  lines.push(scoreBits.join(' (') + (scoreBits.length > 1 ? ')' : ''));
  if (verdict.reason) lines.push(`Why: ${cap(verdict.reason)}.`);
  const coverage = coverageSentence(verdict.coverage, verdict.coverageTotal || 6);
  if (coverage) lines.push(coverage);

  const positioning = data?.positioning;
  if (positioning && (num(positioning.longCount) !== null || num(positioning.shortCount) !== null)) {
    lines.push(
      `Positioning: ${positioning.longCount ?? '?'} tracked traders long, `
      + `${positioning.shortCount ?? '?'} short.`,
    );
  }

  const components = Array.isArray(verdict.components) ? verdict.components : [];
  if (components.length) {
    lines.push('', 'Evidence:');
    for (const component of components) {
      const label = COMPONENT_NAMES[component.key] || component.key;
      if (!component.present) {
        lines.push(`  ${label}: no data, scores zero`);
        continue;
      }
      const detail = componentDetail(component.key, component.detail);
      lines.push(`  ${label}: ${signed(component.value, 1)}${detail ? ` (${detail})` : ''}`);
    }
  }

  const layer = data?.traderLayer;
  if (layer?.notFound) {
    lines.push('', `No tracked trader matched "${layer.query}". This verdict uses the trade and thesis layers only.`);
  } else if (layer?.trader) {
    const a = layer.assessment || {};
    lines.push(
      '',
      `Trader: ${traderNameLine(layer.trader)} reads ${a.label || 'unrated'} `
      + `(skill score ${plainNum(a.skillScore)}, ${a.sampleSize ?? 0} scored public calls).`,
    );
    const capLine = capExplanation(verdict, a);
    if (capLine) lines.push(capLine);
  }

  const upgrades = data?.upgrades;
  if (upgrades) {
    const clock = upgrades.copyCostClock;
    const map = upgrades.disagreementMap;
    const stress = upgrades.stressTest;
    lines.push('', 'Original checks:');
    lines.push(clock?.available
      ? `  Copy Cost Clock: ${clock.label}, decay ${plainNum(clock.decayScore)} of 100, newest record ${clock.newest.ageLabel}.`
      : '  Copy Cost Clock: unavailable, no timed records came back.');
    lines.push(map?.available
      ? `  Disagreement Map: tension ${plainNum(map.tension)} of 100, ${map.zone}.`
      : '  Disagreement Map: unavailable, too few voices came back.');
    if (stress) lines.push(`  Thesis Stress Test: ${stress.headline}`);
  }

  const mode = modeLine(data?.mode);
  if (mode) lines.push('', mode);
  lines.push('Positioning research, not financial advice.');
  return lines.join('\n');
}

export function formatUpgrade(data, kind, { useColor = false } = {}) {
  const ticker = data?.asset?.ticker || data?.asset?.symbol || 'Asset';
  const upgrades = data?.upgrades || {};
  const lines = [];
  if (kind === 'clock') {
    const clock = upgrades.copyCostClock || {};
    lines.push(`${ticker} Copy Cost Clock: ${clock.label || 'Clock unavailable'}`);
    if (clock.available) {
      lines.push(`Decay score ${plainNum(clock.decayScore)} of 100. ${clock.headline}`);
      lines.push(`Newest timed record ${clock.newest.ageLabel}. Median record age ${clock.medianAgeLabel}. Timed records ${clock.counts.timed}.`);
    } else lines.push(clock.headline || 'No timed records came back.');
    if (clock.methodology) lines.push(clock.methodology);
  } else if (kind === 'map') {
    const map = upgrades.disagreementMap || {};
    lines.push(`${ticker} Disagreement Map: ${map.available ? `tension ${plainNum(map.tension)} of 100, ${map.zone}` : 'unavailable'}`);
    lines.push(map.headline || 'Too few voices came back.');
    for (const voice of map.voices || []) lines.push(`  ${voice.name}: ${voice.direction}. ${voice.detail}`);
    if (map.methodology) lines.push(map.methodology);
  } else {
    const stress = upgrades.stressTest || {};
    lines.push(`${ticker} Thesis Stress Test: ${stress.baselineResult?.verdict || 'NO EDGE'} score ${plainNum(stress.baselineResult?.score)}`);
    lines.push(stress.headline || 'Stress test unavailable.');
    for (const flip of stress.flips || []) lines.push(`  ${flip.text}`);
    lines.push('Simulation only. Live records do not change.');
  }
  const mode = modeLine(data?.mode);
  if (mode) lines.push('', mode);
  lines.push('Positioning research, not financial advice.');
  return lines.join('\n');
}

export function formatRows(data, rows, { title, useColor = false } = {}) {
  const lines = [title];
  if (!rows?.length) {
    lines.push('Nothing reported right now. That is the honest answer, not a gap filled with a guess.');
  } else {
    const width = Math.max(...rows.map((r) => String(r.asset?.ticker || r.asset?.symbol || '?').length));
    for (const row of rows) {
      const ticker = String(row.asset?.ticker || row.asset?.symbol || '?').padEnd(width);
      const bits = [];
      if (row.direction) bits.push(`crowd ${row.direction}`);
      if (num(row.traderCount) !== null) bits.push(`${row.traderCount} traders`);
      if (signed(row.net) !== null) bits.push(`net ${signed(row.net)}`);
      if (pct(row.openReturnPercent)) bits.push(`open return ${pct(row.openReturnPercent)}`);
      else if (pct(row.movementPercent)) bits.push(`movement ${pct(row.movementPercent)}`);
      bits.push(colourVerdict(row.verdict || 'NO EDGE', useColor));
      if (num(row.score) !== null) bits.push(`quick score ${plainNum(row.score)}`);
      if (num(row.coverage) !== null) bits.push(`${row.coverage} of 6 signals`);
      lines.push(`  ${ticker}  ${bits.join(' · ')}`);
    }
    lines.push('', 'Row scores are quick scores from positioning signals only. Run triad check <ticker> for the full verdict.');
  }
  const mode = modeLine(data?.mode);
  if (mode) lines.push(mode);
  return lines.join('\n');
}

export function formatTheses(data, { limit = 10 } = {}) {
  const lines = ['Ranked theses'];
  if (data?.thesesAvailable === false) {
    lines.push('Theses are not available right now.');
  } else {
    const theses = Array.isArray(data?.theses) ? data.theses : [];
    if (!theses.length) {
      lines.push('No theses match. Try without the asset or side filter.');
    }
    theses.slice(0, limit).forEach((thesis, index) => {
      const side = thesis.side ? `${thesis.side} ` : '';
      const ticker = thesis.assetTicker ? `${thesis.assetTicker} ` : '';
      lines.push(`  ${index + 1}. [${side.trim() || 'both sides'}] ${ticker}${thesis.title || 'Untitled thesis'}`);
      const bits = [];
      const backers = (thesis.backers || []).map((b) => b.name).filter(Boolean);
      if (backers.length) bits.push(`backed by ${backers.join(', ')}`);
      else if (num(thesis.backerCount) !== null) bits.push(`${thesis.backerCount} backers`);
      if (thesis.horizon) bits.push(`horizon ${thesis.horizon}`);
      if (bits.length) lines.push(`     ${bits.join(' · ')}`);
      if (thesis.wrongIf) lines.push(`     Wrong if: ${thesis.wrongIf}`);
    });
    if (theses.length > limit) {
      lines.push('', `Showing ${limit} of ${theses.length}. Use --limit to see more.`);
    }
  }
  const mode = modeLine(data?.mode);
  if (mode) lines.push(mode);
  return lines.join('\n');
}

function assessmentLines(assessment) {
  const a = assessment || {};
  const lines = [
    `Reads ${a.label || 'unrated'}: skill score ${plainNum(a.skillScore)} `
    + `from ${a.sampleSize ?? 0} scored public calls.`,
  ];
  for (const reason of a.reasons || []) lines.push(`  ${cap(reason)}.`);
  const windows = (a.windows || []).filter(
    (w) => num(w.winRatePercentage) !== null || num(w.medianReturnPercentage) !== null,
  );
  for (const w of windows) {
    const bits = [];
    if (plainPct(w.winRatePercentage)) bits.push(`win rate ${plainPct(w.winRatePercentage)}`);
    if (pct(w.medianReturnPercentage)) bits.push(`median return ${pct(w.medianReturnPercentage)}`);
    if (num(w.scoredPositionsCount) !== null) bits.push(`${w.scoredPositionsCount} scored calls`);
    lines.push(`  ${w.window}: ${bits.join(', ')}`);
  }
  if (num(a.adjustment) !== null) {
    const capText = num(a.cap) !== null ? ` and caps the score at ${a.cap}` : '';
    lines.push(`Effect on a verdict: ${signed(a.adjustment) || '0'}${capText}.`);
  }
  return lines;
}

function callLine(call) {
  const ticker = call.asset?.ticker || call.asset?.symbol || call.assetTicker || 'unknown asset';
  const bits = [ticker];
  if (call.direction) bits.push(call.direction);
  if (call.state) bits.push(call.state);
  if (pct(call.return30d)) bits.push(`30 day return ${pct(call.return30d)}`);
  return `  ${bits.join(' · ')}`;
}
function recordCountsLine(layer) {
  const counts = layer?.recordCounts;
  if (!counts) return null;
  return `Records: ${counts.tradeViews} trade views with no performance, ${counts.confirmedTradingEvents} confirmed trading events of ${counts.tradingEvents}, ${counts.positions} positions. Only positions enter performance.`;
}

export function formatTrader(data) {
  const layer = data?.traderLayer || {};
  const lines = [traderNameLine(layer.trader)];
  if (num(layer.trader?.audienceCount) !== null) {
    lines.push(`Audience: ${layer.trader.audienceCount.toLocaleString('en-US')}. Audience is not skill.`);
  }
  if (layer.ranking?.rank) {
    lines.push(
      `Win rate rank ${layer.ranking.rank} of ${layer.ranking.of} in the latest rankings read `
      + '(30 days, at least 20 positions). Not the full tracked universe.',
    );
  }
  lines.push(...assessmentLines(layer.assessment));
  const countsLine = recordCountsLine(layer);
  if (countsLine) lines.push(countsLine);
  if (layer.bestCalls?.length) {
    lines.push('', 'Best tracked positions:', ...layer.bestCalls.map(callLine));
  }
  if (layer.worstCalls?.length) {
    lines.push('', 'Worst tracked positions:', ...layer.worstCalls.map(callLine));
  }
  lines.push('', layer.note || 'Public calls tracked by Centaur. Not a full brokerage record.');
  const mode = modeLine(data?.mode);
  if (mode) lines.push(mode);
  return lines.join('\n');
}

export function formatCompare(data, requested = []) {
  const layers = Array.isArray(data?.traders) ? data.traders : [];
  const lines = ['Trader comparison'];
  for (const layer of layers) {
    lines.push('', traderNameLine(layer.trader));
    lines.push(...assessmentLines(layer.assessment).map((line) => `  ${line}`));
    const countsLine = recordCountsLine(layer);
    if (countsLine) lines.push(`  ${countsLine}`);
  }
  if (layers.length >= 2) {
    const ranked = [...layers].sort(
      (x, y) => (y.assessment?.skillScore ?? -Infinity) - (x.assessment?.skillScore ?? -Infinity),
    );
    const [top, next] = ranked;
    if (top.assessment?.skillScore === next.assessment?.skillScore) {
      lines.push('', `Level on skill score at ${plainNum(top.assessment.skillScore)}. Sample size breaks the tie in judgement, not in arithmetic.`);
    } else {
      lines.push(
        '',
        `Higher skill score: ${top.trader?.name || 'first trader'} `
        + `(${plainNum(top.assessment?.skillScore)} against ${plainNum(next.assessment?.skillScore)}, `
        + `on ${top.assessment?.sampleSize ?? 0} against ${next.assessment?.sampleSize ?? 0} scored calls).`,
      );
    }
  }
  if (requested.length && layers.length < requested.length) {
    lines.push(
      '',
      `Only ${layers.length} of ${requested.length} traders were found. `
      + 'Check the handles that did not resolve.',
    );
  }
  lines.push('', 'Public calls tracked by Centaur. Not full brokerage records.');
  const mode = modeLine(data?.mode);
  if (mode) lines.push(mode);
  return lines.join('\n');
}

export function formatHealth(data, { baseUrl } = {}) {
  const lines = [data?.ok ? 'TRIAD is up.' : 'TRIAD answered, but does not report itself healthy.'];
  if (baseUrl) lines.push(`Checked: ${baseUrl}`);
  const mode = modeLine(data?.mode);
  if (mode) lines.push(`Data: ${mode}`);
  return lines.join('\n');
}

export function helpText() {
  return `TRIAD: a second opinion before you copy.

Usage: triad <command> [arguments] [flags]

Commands:
  check <ticker> [--trader <handle>]
      Full verdict on one asset: FOLLOW, FADE or NO EDGE, with the
      score, the evidence behind it and how much data backed it.
      Add --trader to weigh the person behind the call. A weak or
      unproven source drags the score and caps it, so it can never
      carry a follow on its own.
  crowded     Assets where the crowd is most piled in right now.
  trending    Assets gaining positioning fastest right now.
  theses [--asset <ticker>] [--side long|short] [--limit <n>]
      Ranked arguments for and against, with backers and the line
      that would prove each one wrong.
  trader <handle>
      One tracked trader: skill label, sample size, win rate and
      median return at 1, 7 and 30 days, best and worst calls.
  compare <handle> <handle>
      Two tracked traders side by side (up to four).
  health      Is TRIAD up, and is it reading live or sample data?
  help        This text.

Flags:
  --json            Print the raw API reply as JSON, for scripts.
  --api-url <url>   Talk to a different TRIAD server.
  --no-color        Never colour the verdict.

Environment:
  TRIAD_API_URL     Default server address.
                    Built in default: ${DEFAULT_API_URL}
  NO_COLOR          Set it (to anything) to turn colours off.

Colours: FOLLOW is green, FADE is red, NO EDGE is amber. They only
appear on a real terminal, never in pipes or files.

Exit codes: 0 success, 1 TRIAD could not answer or the asset or
trader was not found, 2 the command was not understood.

Examples:
  triad check BTC
  triad check NVDA --trader somehandle
  triad clock BTC
  triad map BTC
  triad stress BTC
  triad crowded
  triad theses --asset BTC --side long --limit 5
  triad compare handleone handletwo
  triad check ETH --json
  TRIAD_API_URL=http://localhost:3000 triad health

Positioning research, not financial advice.`;
}

// ------------------------------------------------------------------ run

const query = (params) => {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== null && value !== undefined && value !== '') search.set(key, value);
  }
  const text = search.toString();
  return text ? `?${text}` : '';
};

export async function run(argv, deps = {}) {
  const env = deps.env ?? process.env;
  const writeOut = deps.writeOut ?? ((text) => process.stdout.write(`${text}\n`));
  const writeErr = deps.writeErr ?? ((text) => process.stderr.write(`${text}\n`));
  const isTTY = deps.isTTY ?? Boolean(process.stdout.isTTY);
  let jsonMode = argv.includes('--json');

  try {
    const { command, positionals, options } = parseArgs(argv);
    jsonMode = options.json;
    if (command === 'help') {
      writeOut(helpText());
      return 0;
    }
    const baseUrl = resolveBaseUrl(options, env);
    const client = createClient({
      baseUrl,
      fetchImpl: deps.fetchImpl ?? globalThis.fetch,
      timeoutMs: deps.timeoutMs ?? TIMEOUT_MS,
    });
    const useColor = shouldUseColor({ env, isTTY, noColorFlag: options.noColor });

    let envelope;
    let render;
    let exitCode = 0;
    if (command === 'check' || command === 'clock' || command === 'map' || command === 'stress') {
      envelope = await client.get(`/api/verdict${query({ q: positionals[0], trader: options.trader })}`);
      render = () => (command === 'check'
        ? formatCheck(envelope.data, { useColor })
        : formatUpgrade(envelope.data, command, { useColor }));
    } else if (command === 'crowded') {
      envelope = await client.get('/api/board');
      render = () => formatRows(envelope.data, envelope.data?.crowded, {
        title: 'Most crowded trades right now', useColor,
      });
    } else if (command === 'trending') {
      envelope = await client.get('/api/overview');
      render = () => formatRows(envelope.data, envelope.data?.trending, {
        title: 'Trending positioning right now', useColor,
      });
    } else if (command === 'theses') {
      envelope = await client.get(`/api/theses${query({ asset: options.asset, side: options.side })}`);
      render = () => formatTheses(envelope.data, { limit: options.limit ?? 10 });
    } else if (command === 'trader') {
      envelope = await client.get(`/api/trader${query({ q: positionals[0] })}`);
      render = () => formatTrader(envelope.data);
    } else if (command === 'compare') {
      envelope = await client.get(`/api/compare${query({ traders: positionals.join(',') })}`);
      render = () => formatCompare(envelope.data, positionals);
      if ((envelope.data?.traders?.length || 0) < 2) exitCode = 1;
    } else if (command === 'health') {
      envelope = await client.get('/api/health');
      render = () => formatHealth(envelope.data, { baseUrl });
      if (!envelope.data?.ok) exitCode = 1;
    }

    writeOut(options.json ? JSON.stringify(envelope, null, 2) : render());
    return exitCode;
  } catch (err) {
    const cliError = err instanceof CliError
      ? err
      : new CliError('Something went wrong before TRIAD could answer. Try again, and run triad health to check the server.');
    if (jsonMode) {
      writeErr(JSON.stringify(
        cliError.raw ?? { success: false, error: { message: cliError.message } },
        null,
        2,
      ));
    } else {
      writeErr(`Error: ${cliError.message}`);
      if (cliError.exitCode === 2) writeErr('Run triad help for usage and examples.');
    }
    return cliError.exitCode;
  }
}

const invokedAsScript = process.argv[1]
  && import.meta.url === pathToFileURL(process.argv[1]).href;
if (invokedAsScript) {
  process.exitCode = await run(process.argv.slice(2));
}
