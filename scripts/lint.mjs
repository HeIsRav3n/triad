// TRIAD lint: zero-dependency checks that run anywhere Node 20 runs.
//
//   npm run lint            lint this repo
//   node scripts/lint.mjs --root <dir>   lint another checkout/fixture
//
// Rules (each finding prints as file:line[:col] rule message):
//   syntax             node --check on every .js/.mjs in src, public,
//                      scripts and test
//   secret-log         console.* call naming a secret, token, password,
//                      authorization header or process.env value
//   secret-literal     hardcoded provider key / private key / long
//                      secret-named assignment outside test fixtures
//   leftover-marker    unfinished-work markers left in source
//   debug-statement    stray debug statements left in source
//   glyph-icon         emoji or glyph icons in public/index.html and
//                      public/app.js (use inline SVG; the prose arrow
//                      U+2192 is allowed)
//   css-braces         unbalanced braces in a stylesheet
//   css-transition-all transition shorthand/property using "all"
//   css-layout-transition  transitioning width/height/top/left (and
//                      min/max variants), which forces layout per frame.
//                      Documented exception: put a comment on the same
//                      line or the line above, in this exact shape:
//                        /* lint-allow: layout-transition -- reason */
//                      or add an entry to LAYOUT_TRANSITION_EXCEPTIONS.
//   css-duplicate      same property twice in one block (vendor-prefix
//                      and var() fallbacks are allowed)
//   html-lang, html-viewport, html-alt, html-icon-button,
//   html-duplicate-id  document basics for public/index.html; img alt
//                      and icon-button labels also apply to the markup
//                      templates in public/app.js
//   json               package.json, package-lock.json, the web app
//                      manifest and any other JSON in the scanned trees
//                      must parse
//   trailing-whitespace, final-newline, line-endings
//                      hygiene for every scanned text file
//
// Exit code is 1 when any finding is reported, 0 when clean, 2 on a
// usage error. Findings are sorted by file, then line, then rule.
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, extname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const SCAN_DIRS = ['src', 'public', 'scripts', 'test'];
const ROOT_FILES = ['package.json', 'package-lock.json', '.github/workflows/ci.yml'];
const JS_EXTS = new Set(['.js', '.mjs', '.cjs']);
const TEXT_EXTS = new Set(['.js', '.mjs', '.cjs', '.css', '.html', '.json', '.webmanifest', '.yml', '.yaml']);
const GLYPH_FILES = new Set(['public/index.html', 'public/app.js']);

// Documented layout-transition exceptions, e.g.
// { file: 'public/styles.css', property: 'width', reason: 'sidebar rail' }.
// Prefer the inline lint-allow comment, which survives line moves.
export const LAYOUT_TRANSITION_EXCEPTIONS = [];

const LAYOUT_PROPS = new Set([
  'width', 'height', 'top', 'left',
  'min-width', 'max-width', 'min-height', 'max-height',
]);

// Built from parts so this file does not flag itself.
const MARKERS = ['TO' + 'DO', 'FIX' + 'ME'];
const DEBUG_WORD = 'debug' + 'ger';

// Glyph icons that must be inline SVG instead. The prose arrow U+2192
// is deliberately absent and therefore allowed.
const ICON_GLYPHS = new Set([
  0x2630, // menu bars
  0x21bb, // reload arrow
  0x2039, 0x203a, // single guillemets used as chevrons
  0x2318, // command key
  0x2302, // house
  0x2699, // gear
  0x2605, 0x2606, // stars
  0x2713, 0x2714, 0x2715, 0x2716, 0x2717, // ticks and crosses
  0x25cf, 0x25cb, 0x25a0, 0x25a1, // circles and squares
  0x25b2, 0x25bc, 0x25c0, 0x25b6, 0x25c6, 0x25c7, // triangles, diamonds
  0x26a0, // warning sign
  0xfe0f, // emoji variation selector
]);

function isEmojiCodePoint(cp) {
  return (cp >= 0x1f000 && cp <= 0x1faff)
    || (cp >= 0x2600 && cp <= 0x27bf)
    || (cp >= 0x2b00 && cp <= 0x2bff);
}

function lineAt(text, index) {
  let line = 1;
  for (let i = 0; i < index && i < text.length; i += 1) {
    if (text[i] === '\n') line += 1;
  }
  return line;
}

function colAt(text, index) {
  const start = text.lastIndexOf('\n', index - 1);
  return index - start;
}

function finding(file, line, rule, message, col) {
  const out = { file, line, rule, message };
  if (col) out.col = col;
  return out;
}

export function checkWhitespace(file, text) {
  const findings = [];
  if (text.includes('\r\n')) {
    findings.push(finding(file, lineAt(text, text.indexOf('\r\n')), 'line-endings', 'CRLF line endings; use LF'));
  }
  const lines = text.split('\n');
  lines.forEach((raw, i) => {
    const line = raw.endsWith('\r') ? raw.slice(0, -1) : raw;
    if (/[ \t]+$/.test(line)) {
      findings.push(finding(file, i + 1, 'trailing-whitespace', 'trailing whitespace'));
    }
  });
  if (text.length > 0 && !text.endsWith('\n')) {
    findings.push(finding(file, lines.length, 'final-newline', 'file does not end with a newline'));
  }
  return findings;
}

export function checkJson(file, text) {
  try {
    JSON.parse(text);
    return [];
  } catch (err) {
    const match = /position (\d+)/.exec(String(err && err.message));
    const line = match ? lineAt(text, Number(match[1])) : 1;
    return [finding(file, line, 'json', `invalid JSON: ${err.message}`)];
  }
}

const SECRET_LOG_RE = /(api[_-]?key|client[_-]?secret|secret|password|passwd|authorization|bearer|access[_-]?token|refresh[_-]?token|\btoken\b|private[_-]?key|process\.env)/i;

// Remove quoted prose from a line, keeping template interpolations, so
// naming an env var in a message is not mistaken for logging its value.
function stripQuoted(line) {
  let out = '';
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === "'" || ch === '"') {
      i += 1;
      while (i < line.length && line[i] !== ch) {
        if (line[i] === '\\') i += 1;
        i += 1;
      }
    } else if (ch === '`') {
      i += 1;
      while (i < line.length && line[i] !== '`') {
        if (line[i] === '\\') {
          i += 2;
        } else if (line[i] === '$' && line[i + 1] === '{') {
          let depth = 1;
          i += 2;
          while (i < line.length && depth > 0) {
            if (line[i] === '{') depth += 1;
            else if (line[i] === '}') depth -= 1;
            if (depth > 0) out += line[i];
            i += 1;
          }
        } else {
          i += 1;
        }
      }
    } else {
      out += ch;
    }
  }
  return out;
}
const PROVIDER_KEY_RES = [
  /\bsk-(?:ant-)?[A-Za-z0-9_-]{20,}\b/,
  /\bghp_[A-Za-z0-9]{20,}\b/,
  /\bgithub_pat_[A-Za-z0-9_]{20,}\b/,
  /\bAKIA[0-9A-Z]{16}\b/,
  /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/,
  /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/,
];
const SECRET_ASSIGN_RE = /\b(api[_-]?key|client[_-]?secret|secret|password)\s*[:=]\s*(['"`])([^'"`]{20,})\2/i;
const PLACEHOLDER_RE = /(example|test|fake|placeholder|your[-_]|redacted|sample|xxxx|\$\{)/i;

export function checkMarkers(file, text) {
  const findings = [];
  const markerRe = new RegExp(`\\b(${MARKERS.join('|')})\\b`, 'g');
  for (const match of text.matchAll(markerRe)) {
    findings.push(finding(file, lineAt(text, match.index), 'leftover-marker',
      `${match[1]} marker left in source`, colAt(text, match.index)));
  }
  return findings;
}

export function checkJsText(file, text, { hardcodedAssignment = true } = {}) {
  const findings = checkMarkers(file, text);
  const debugRe = new RegExp(`\\b${DEBUG_WORD}\\b\\s*;`, 'g');
  for (const match of text.matchAll(debugRe)) {
    findings.push(finding(file, lineAt(text, match.index), 'debug-statement',
      'stray debug statement left in source', colAt(text, match.index)));
  }
  text.split('\n').forEach((line, i) => {
    if (/\bconsole\.(log|info|warn|error|debug|trace)\s*\(/.test(line)
      && SECRET_LOG_RE.test(stripQuoted(line))) {
      findings.push(finding(file, i + 1, 'secret-log',
        'console call names a secret, token, password or env value; never log credentials'));
    }
  });
  for (const re of PROVIDER_KEY_RES) {
    for (const match of text.matchAll(new RegExp(re.source, 'g'))) {
      findings.push(finding(file, lineAt(text, match.index), 'secret-literal',
        'hardcoded credential pattern; move it to an environment variable',
        colAt(text, match.index)));
    }
  }
  if (hardcodedAssignment) {
    for (const match of text.matchAll(new RegExp(SECRET_ASSIGN_RE.source, 'gi'))) {
      if (!PLACEHOLDER_RE.test(match[3])) {
        findings.push(finding(file, lineAt(text, match.index), 'secret-literal',
          `hardcoded value assigned to ${match[1]}; move it to an environment variable`,
          colAt(text, match.index)));
      }
    }
  }
  return findings;
}

export function checkGlyphs(file, text) {
  // Shortcut symbols inside <kbd> are text naming a key, not icons.
  text = blankPreservingLines(text, /<kbd\b[^>]*>[\s\S]*?<\/kbd>/gi);
  const findings = [];
  let index = 0;
  for (const ch of text) {
    const cp = ch.codePointAt(0);
    if (ICON_GLYPHS.has(cp) || isEmojiCodePoint(cp)) {
      const hex = cp.toString(16).toUpperCase().padStart(4, '0');
      findings.push(finding(file, lineAt(text, index), 'glyph-icon',
        `glyph/emoji icon U+${hex}; use an inline SVG icon instead`,
        colAt(text, index)));
    }
    index += ch.length;
  }
  return findings;
}

function blankPreservingLines(text, re) {
  return text.replace(re, (chunk) => chunk.replace(/[^\n]/g, ' '));
}

function checkImgAlt(file, text, findings) {
  for (const match of text.matchAll(/<img\b[^>]*>/gi)) {
    if (!/\balt\s*=/.test(match[0])) {
      findings.push(finding(file, lineAt(text, match.index), 'html-alt',
        'img without an alt attribute (use alt="" for decorative images)',
        colAt(text, match.index)));
    }
  }
}

function checkIconButtons(file, text, findings) {
  for (const match of text.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/gi)) {
    const attrs = match[1];
    const inner = match[2];
    if (/\baria-label\s*=|\baria-labelledby\s*=|\btitle\s*=/.test(attrs)) continue;
    if (inner.includes('${')) continue; // dynamic label; cannot judge statically
    const words = inner
      .replace(/<svg\b[\s\S]*?<\/svg>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&[a-z]+;|&#\d+;/gi, ' ');
    if (!/[A-Za-z]{2,}/.test(words)) {
      findings.push(finding(file, lineAt(text, match.index), 'html-icon-button',
        'icon-only button without aria-label', colAt(text, match.index)));
    }
  }
}

export function checkHtml(file, text, { document = true } = {}) {
  const findings = [];
  const clean = blankPreservingLines(text, /<!--[\s\S]*?-->/g);
  if (document) {
    if (!/<html\b[^>]*\blang\s*=\s*["'][^"']+["']/i.test(clean)) {
      findings.push(finding(file, 1, 'html-lang', 'html element is missing a lang attribute'));
    }
    const viewport = /<meta\b[^>]*\bname\s*=\s*["']viewport["'][^>]*>/i.exec(clean);
    if (!viewport) {
      findings.push(finding(file, 1, 'html-viewport', 'missing viewport meta tag'));
    } else if (!/width\s*=\s*device-width/.test(viewport[0])) {
      findings.push(finding(file, lineAt(clean, viewport.index), 'html-viewport',
        'viewport meta does not set width=device-width'));
    }
    const seenIds = new Map();
    for (const match of clean.matchAll(/\bid\s*=\s*["']([^"']+)["']/g)) {
      const line = lineAt(clean, match.index);
      if (seenIds.has(match[1])) {
        findings.push(finding(file, line, 'html-duplicate-id',
          `duplicate id "${match[1]}" (first used on line ${seenIds.get(match[1])})`,
          colAt(clean, match.index)));
      } else {
        seenIds.set(match[1], line);
      }
    }
  }
  checkImgAlt(file, clean, findings);
  checkIconButtons(file, clean, findings);
  return findings;
}

// Blank comments, strings and url(...) bodies while preserving every
// newline and column, so structural parsing never sees their contents.
function blankCssNoise(text) {
  const out = text.split('');
  const blank = (from, to) => {
    for (let i = from; i < to && i < out.length; i += 1) {
      if (out[i] !== '\n') out[i] = ' ';
    }
  };
  let i = 0;
  while (i < text.length) {
    if (text.startsWith('/*', i)) {
      const end = text.indexOf('*/', i + 2);
      const stop = end === -1 ? text.length : end + 2;
      blank(i, stop);
      i = stop;
    } else if (text[i] === '"' || text[i] === "'") {
      const quote = text[i];
      let j = i + 1;
      while (j < text.length && text[j] !== quote) {
        if (text[j] === '\\') j += 1;
        j += 1;
      }
      blank(i, Math.min(j + 1, text.length));
      i = j + 1;
    } else if (/^url\(/i.test(text.slice(i, i + 4))) {
      let j = i + 4;
      while (j < text.length && text[j] !== ')') j += 1;
      blank(i, Math.min(j + 1, text.length));
      i = j + 1;
    } else {
      i += 1;
    }
  }
  return out.join('');
}

function splitTopLevel(value, separator) {
  const parts = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < value.length; i += 1) {
    if (value[i] === '(') depth += 1;
    else if (value[i] === ')') depth = Math.max(0, depth - 1);
    else if (value[i] === separator && depth === 0) {
      parts.push(value.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(value.slice(start));
  return parts;
}

export function checkCss(file, text) {
  const findings = [];
  // Inline documented exceptions: same line as the declaration, or the
  // line directly above it.
  const allowedLines = new Set();
  text.split('\n').forEach((line, i) => {
    if (/lint-allow:\s*layout-transition\s*(?:--|:)\s*\S+/.test(line)) {
      allowedLines.add(i + 1);
      allowedLines.add(i + 2);
    }
  });
  const clean = blankCssNoise(text);
  const stack = []; // frames: { braceLine, props: Map }
  let chunkStart = 0;
  let parenDepth = 0;

  const handleDeclaration = (chunk, startIndex) => {
    if (stack.length === 0) return;
    const match = /^\s*(--[\w-]+|-?[a-zA-Z][\w-]*)\s*:\s*([\s\S]*?)\s*$/.exec(chunk);
    if (!match) return;
    const prop = match[1].toLowerCase();
    const value = match[2];
    const line = lineAt(clean, startIndex + (chunk.length - chunk.trimStart().length));
    const frame = stack[stack.length - 1];
    const previous = frame.props.get(prop);
    if (previous) {
      const fallback = /-(webkit|moz|ms|o)-/.test(previous.value)
        || /-(webkit|moz|ms|o)-/.test(value)
        || value.includes('var(')
        || previous.value.includes('var(')
        || /(gradient|image-set|color-mix)\(/.test(value)
        || (prop === 'src' && /^@font-face\b/.test(frame.prelude || ''));
      if (!fallback) {
        findings.push(finding(file, line, 'css-duplicate',
          `duplicate property "${prop}" in one block (first on line ${previous.line})`));
      }
      frame.props.set(prop, { line: previous.line, value });
    } else {
      frame.props.set(prop, { line, value });
    }
    const bareProp = prop.replace(/^-(webkit|moz|ms|o)-/, '');
    if (bareProp === 'transition' || bareProp === 'transition-property') {
      const timingWords = new Set([
        'ease', 'linear', 'ease-in', 'ease-out', 'ease-in-out',
        'step-start', 'step-end', 'none', 'initial', 'inherit',
        'unset', 'revert', 'normal',
      ]);
      for (const part of splitTopLevel(value, ',')) {
        const tokens = part.trim().split(/\s+/).filter(Boolean);
        // A shorthand part naming no property defaults to "all".
        if (bareProp === 'transition' && tokens.length > 0
          && !part.includes('var(')
          && !tokens.every((token) => timingWords.has(token.toLowerCase()))
          && !tokens.some((token) => {
            const name = token.replace(/,$/, '').toLowerCase();
            return (/^-?[a-z][a-z-]*$/.test(name) || name.startsWith('--'))
              && !timingWords.has(name);
          })) {
          findings.push(finding(file, line, 'css-transition-all',
            'transition shorthand names no property, so it defaults to "all"; '
            + 'name the properties (transform, opacity, ...)'));
        }
        for (const token of tokens) {
          const name = token.replace(/,$/, '').toLowerCase();
          if (name === 'all') {
            findings.push(finding(file, line, 'css-transition-all',
              'transition uses "all"; name the properties (transform, opacity, ...)'));
          } else if (LAYOUT_PROPS.has(name)) {
            const excepted = allowedLines.has(line)
              || LAYOUT_TRANSITION_EXCEPTIONS.some(
                (entry) => entry.file === file && entry.property === name);
            if (!excepted) {
              findings.push(finding(file, line, 'css-layout-transition',
                `transition animates layout property "${name}"; use transform/opacity, `
                + 'or document an exception with a lint-allow comment'));
            }
          }
        }
      }
    }
  };

  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i];
    if (ch === '(') parenDepth += 1;
    else if (ch === ')') parenDepth = Math.max(0, parenDepth - 1);
    else if (parenDepth === 0 && ch === '{') {
      stack.push({
        braceLine: lineAt(clean, i),
        props: new Map(),
        prelude: clean.slice(chunkStart, i).trim(),
      });
      chunkStart = i + 1;
    } else if (parenDepth === 0 && ch === ';') {
      handleDeclaration(clean.slice(chunkStart, i), chunkStart);
      chunkStart = i + 1;
    } else if (parenDepth === 0 && ch === '}') {
      handleDeclaration(clean.slice(chunkStart, i), chunkStart);
      if (stack.length === 0) {
        findings.push(finding(file, lineAt(clean, i), 'css-braces',
          'closing brace without a matching opening brace'));
      } else {
        stack.pop();
      }
      chunkStart = i + 1;
    }
  }
  for (const frame of stack) {
    findings.push(finding(file, frame.braceLine, 'css-braces',
      'opening brace is never closed'));
  }
  return findings;
}

function checkSyntax(absPath, file) {
  const result = spawnSync(process.execPath, ['--check', absPath], { encoding: 'utf8' });
  if (result.status === 0) return [];
  const stderr = String(result.stderr || result.stdout || 'syntax check failed');
  const lineMatch = /:(\d+)(?::\d+)?\s*\n/.exec(stderr);
  const detail = stderr.split('\n').map((l) => l.trim()).filter(Boolean)
    .slice(0, 3).join(' | ').slice(0, 300);
  return [finding(file, lineMatch ? Number(lineMatch[1]) : 1, 'syntax',
    `node --check failed: ${detail}`)];
}

function walk(dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === '.git') continue;
    const abs = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(abs));
    else if (entry.isFile()) out.push(abs);
  }
  return out;
}

export function lintRoot(root, { syntax = true } = {}) {
  const absRoot = resolve(root);
  const files = [];
  for (const dir of SCAN_DIRS) {
    const absDir = join(absRoot, dir);
    if (existsSync(absDir)) files.push(...walk(absDir));
  }
  for (const rel of ROOT_FILES) {
    const abs = join(absRoot, rel);
    if (existsSync(abs)) files.push(abs);
  }
  files.sort();

  const findings = [];
  let jsChecked = 0;
  let filesChecked = 0;
  for (const abs of files) {
    const file = relative(absRoot, abs).split('\\').join('/');
    const ext = extname(file).toLowerCase();
    if (!TEXT_EXTS.has(ext)) continue;
    filesChecked += 1;
    const text = readFileSync(abs, 'utf8');
    findings.push(...checkWhitespace(file, text));
    if (JS_EXTS.has(ext)) {
      jsChecked += 1;
      if (syntax) findings.push(...checkSyntax(abs, file));
      findings.push(...checkJsText(file, text, {
        hardcodedAssignment: !file.startsWith('test/'),
      }));
    }
    if (ext === '.css') {
      findings.push(...checkCss(file, text));
      findings.push(...checkMarkers(file, text));
    }
    if (ext === '.html') {
      findings.push(...checkHtml(file, text, { document: true }));
      // Inline scripts and comments get the same marker/secret rules.
      findings.push(...checkJsText(file, text));
    }
    if (file === 'public/app.js') {
      findings.push(...checkHtml(file, text, { document: false }));
    }
    if (GLYPH_FILES.has(file)) findings.push(...checkGlyphs(file, text));
    if (ext === '.json' || ext === '.webmanifest') {
      findings.push(...checkJson(file, text));
    }
  }
  findings.sort((a, b) => a.file.localeCompare(b.file)
    || a.line - b.line
    || a.rule.localeCompare(b.rule));
  return { findings, filesChecked, jsChecked };
}

function main(argv) {
  let root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--root' && argv[i + 1]) {
      root = resolve(argv[i + 1]);
      i += 1;
    } else if (argv[i] === '--help' || argv[i] === '-h') {
      console.log('usage: node scripts/lint.mjs [--root <dir>]');
      return 0;
    } else {
      console.error(`lint: unknown argument "${argv[i]}" (try --help)`);
      return 2;
    }
  }
  const { findings, filesChecked, jsChecked } = lintRoot(root);
  for (const item of findings) {
    const where = item.col ? `${item.file}:${item.line}:${item.col}` : `${item.file}:${item.line}`;
    console.log(`${where} ${item.rule} ${item.message}`);
  }
  if (findings.length > 0) {
    const touched = new Set(findings.map((item) => item.file)).size;
    console.log(`lint: ${findings.length} finding(s) in ${touched} file(s); `
      + `checked ${filesChecked} file(s), ${jsChecked} JS/MJS syntax`);
    return 1;
  }
  console.log(`lint: clean; checked ${filesChecked} file(s), ${jsChecked} JS/MJS syntax`);
  return 0;
}

const invokedAsScript = process.argv[1]
  && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (invokedAsScript) {
  process.exitCode = main(process.argv.slice(2));
}
