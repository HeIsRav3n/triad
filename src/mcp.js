// TRIAD MCP server. Model Context Protocol over streamable HTTP,
// stateless JSON responses: POST /mcp with a JSON-RPC 2.0 message or
// batch. Lets Claude, trading agents and any MCP client ask TRIAD for
// a second opinion before copying a trade. Tools reuse the same
// payload engines as the web app, so an agent can never read records
// the product itself could not show. Read only: no tool writes.

export const MCP_PROTOCOL_VERSION = '2025-06-18';
const SUPPORTED_VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05'];
const MAX_TEXT = 12000;

export const MCP_TOOLS = [
  {
    name: 'second_opinion',
    title: 'Second opinion on a trade',
    description: 'TRIAD verdict for one asset (FOLLOW, FADE or NO EDGE) from Centaur positioning, smart money, crowding, specialists, leaders, momentum and theses. Optionally pass a tracked trader to apply their track record; a weak or unproven source caps the verdict so it cannot carry a follow. Research, not financial advice.',
    inputSchema: {
      type: 'object',
      properties: {
        ticker: { type: 'string', description: 'Asset ticker or name, for example BTC, ETH, NVDA, Gold.' },
        trader: { type: 'string', description: 'Optional tracked trader handle or name whose call you are thinking of copying.' },
      },
      required: ['ticker'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, openWorldHint: true },
  },
  {
    name: 'trader_receipts',
    title: 'Trader track record',
    description: 'SignalProof receipts for a tracked trader: label, scored public calls, win rate and returns at tracked horizons, with small samples penalised. Public calls tracked by Centaur, never a full brokerage record.',
    inputSchema: {
      type: 'object',
      properties: { trader: { type: 'string', description: 'Trader handle or name.' } },
      required: ['trader'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, openWorldHint: true },
  },
  {
    name: 'market_overview',
    title: 'Crowded and trending assets',
    description: 'Current TRIAD overview from Centaur Position Intelligence: crowded assets, trending assets and quick verdicts, with calculation times.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true, openWorldHint: true },
  },
  {
    name: 'ask_guardian',
    title: 'Ask TRIAD Guardian',
    description: 'Plain-language question answered only from retrieved Centaur records, with citations. Thin evidence returns an honest refusal instead of a guess.',
    inputSchema: {
      type: 'object',
      properties: { question: { type: 'string', description: 'Question about traders, assets, positioning or theses.' } },
      required: ['question'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, openWorldHint: true },
  },
];

const minus = (n) => String(n).replace(/^-/, '−');

export function summariseVerdict(p) {
  if (!p) return 'No tracked asset matched that ticker.';
  if (p.ambiguousAsset) return `Ticker is ambiguous. Pick one: ${p.ambiguousAsset.map((a) => `${a.ticker} (${a.name})`).join(', ')}.`;
  const v = p.verdict || {};
  const a = p.asset || {};
  const lines = [
    `${a.name} (${a.ticker}): ${v.verdict}, score ${minus(v.score)} on ${p.mode === 'live' ? 'live' : 'sample'} Centaur data.`,
    `Reason: ${String(v.reason || '').replace(/^./, (c) => c.toUpperCase())}. Crowd ${v.crowdDirection || 'unclear'}. Coverage ${v.coverage} of ${v.coverageTotal} signals.${v.capped ? ' Capped: a weak source cannot carry a follow.' : ''}`,
  ];
  if (p.layers) {
    if (p.layers.trader) lines.push(`Trader: ${p.layers.trader}`);
    if (p.layers.trade) lines.push(`Trade: ${p.layers.trade}`);
    if (p.layers.thesis) lines.push(`Thesis: ${p.layers.thesis}`);
  }
  const ts = p.provenance?.retrievedAt || p.generatedAt;
  if (ts) lines.push(`Retrieved ${ts}. Research, not financial advice.`);
  return lines.join('\n');
}

function compact(obj) {
  const text = JSON.stringify(obj ?? null);
  return text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT)}… (truncated)` : text;
}

function str(v, max) {
  return typeof v === 'string' ? v.trim().slice(0, max) : '';
}

async function callTool(name, args, tools) {
  if (name === 'second_opinion') {
    const ticker = str(args.ticker, 40);
    if (!ticker) throw invalid('ticker is required.');
    const p = await tools.checkAsset(ticker, str(args.trader, 60));
    return { text: summariseVerdict(p), structured: p ? { mode: p.mode, asset: p.asset, verdict: p.verdict, layers: p.layers, ambiguousAsset: p.ambiguousAsset } : null, isError: !p };
  }
  if (name === 'trader_receipts') {
    const trader = str(args.trader, 60);
    if (!trader) throw invalid('trader is required.');
    const t = await tools.traderReceipts(trader);
    if (!t || t.notFound) return { text: `No tracked trader matched "${trader}".`, structured: null, isError: true };
    const as = t.assessment || {};
    return { text: `${t.trader?.name || trader}: ${as.label || 'unlabelled'} on ${as.sampleSize ?? 0} scored public calls. ${compact(as)}`, structured: { trader: t.trader, assessment: as } };
  }
  if (name === 'market_overview') {
    const o = await tools.overview();
    return { text: compact(o), structured: null };
  }
  if (name === 'ask_guardian') {
    const q = str(args.question, 2000);
    if (!q) throw invalid('question is required.');
    const r = await tools.ask(q);
    return { text: r?.answer ? `${r.answer}${r.citations?.length ? `\nCitations: ${compact(r.citations)}` : ''}` : compact(r), structured: null };
  }
  const e = new Error(`Unknown tool: ${name}`);
  e.code = -32602;
  throw e;
}

function invalid(message) {
  const e = new Error(message);
  e.code = -32602;
  return e;
}

const reply = (id, result) => ({ jsonrpc: '2.0', id, result });
const fail = (id, code, message) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message } });

export async function handleMcpMessage(msg, tools, { name = 'triad', version = '2.0.0' } = {}) {
  if (!msg || typeof msg !== 'object' || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') {
    return fail(msg?.id, -32600, 'Invalid JSON-RPC request.');
  }
  const isNotification = msg.id === undefined || msg.id === null;
  const { id, method, params = {} } = msg;
  if (isNotification) return null;
  switch (method) {
    case 'initialize': {
      const asked = params.protocolVersion;
      return reply(id, {
        protocolVersion: SUPPORTED_VERSIONS.includes(asked) ? asked : MCP_PROTOCOL_VERSION,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name, title: 'TRIAD second opinion', version },
        instructions: 'Call second_opinion before copying a trade. Verdicts are research from Centaur tracked public data, not financial advice.',
      });
    }
    case 'ping':
      return reply(id, {});
    case 'tools/list':
      return reply(id, { tools: MCP_TOOLS });
    case 'tools/call': {
      const tool = MCP_TOOLS.find((t) => t.name === params.name);
      if (!tool) return fail(id, -32602, `Unknown tool: ${params.name}`);
      try {
        const out = await callTool(params.name, params.arguments || {}, tools);
        const result = { content: [{ type: 'text', text: out.text }], isError: Boolean(out.isError) };
        if (out.structured) result.structuredContent = out.structured;
        return reply(id, result);
      } catch (err) {
        if (err.code === -32602) return fail(id, -32602, err.message);
        return reply(id, { content: [{ type: 'text', text: `TRIAD could not complete ${params.name}: ${err.message || 'upstream error'}.` }], isError: true });
      }
    }
    default:
      return fail(id, -32601, `Method not found: ${method}`);
  }
}

export async function handleMcpBody(body, tools, info) {
  if (Array.isArray(body)) {
    if (!body.length) return fail(null, -32600, 'Empty batch.');
    const out = (await Promise.all(body.slice(0, 20).map((m) => handleMcpMessage(m, tools, info)))).filter(Boolean);
    return out.length ? out : null;
  }
  return handleMcpMessage(body, tools, info);
}
