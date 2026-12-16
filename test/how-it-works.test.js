import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { VERDICT_MEANINGS, verdictMeaning } from '../src/score.js';
import { formatCheck } from '../bin/triad.js';

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

test('every verdict carries one plain meaning everywhere', async () => {
  assert.equal(verdictMeaning('NO EDGE'), 'No clear advantage. Evidence is balanced or too weak, so TRIAD refuses to push you either way.');
  assert.equal(VERDICT_MEANINGS.FOLLOW, 'Evidence leans with the crowd, source checked.');
  assert.equal(VERDICT_MEANINGS.FADE, 'Crowd looks crowded or late, evidence leans against copying.');
  const [app, ai, agent, report] = await Promise.all([
    read('public/app.js'), read('src/ai.js'), read('src/agent.js'), read('src/report.js'),
  ]);
  for (const source of [app, ai, agent, report]) assert.match(source, /verdictMeaning|VERDICT_MEANINGS/);
  assert.match(app, /title="\$\{esc\(verdictMeaning\(v\)\)\}"/);
  assert.match(app, /class="verdictMeaning"/);
  assert.match(app, /verdictLegend\(\)/);
  assert.match(app, /verdictScale\(v\.score, v\.coverage, v\.coverageTotal\)/);
  assert.match(app, /Coverage means how many of the six checks TRIAD could actually read/);
  const cli = formatCheck({ mode: 'live', asset: { ticker: 'BTC', name: 'Bitcoin' }, verdict: { verdict: 'NO EDGE', score: 0, coverage: 2, coverageTotal: 6, components: [] } });
  assert.match(cli, /No clear advantage/);
  assert.match(cli, /Coverage: 2 of 6 signals had data/);
});

test('score scale zones and thresholds are labelled in plain words', async () => {
  const app = await read('public/app.js');
  for (const text of ['−100', '−25', '+25', '+100', 'FADE is minus 25 or lower', 'FOLLOW is plus 25 or higher', 'Fewer than two checks with data always reads NO EDGE']) {
    assert.ok(app.includes(text), text);
  }
});

test('How TRIAD works is structured, detailed and layman first', async () => {
  const app = await read('public/app.js');
  const sections = [
    'TRIAD checks the trader, the crowd and the argument',
    'The problem: copying blind',
    'Who is trading?',
    'How a verdict is made',
    'Trader receipts and the weak source cap',
    'Reading scores and coverage',
    'Verified, Calculated and Guardian view',
    'Live data and history',
    'Guardian Agent and terminal',
    'What TRIAD cannot do',
    'Glossary in plain words',
    'Questions people ask',
    'Does NO EDGE mean sell?',
    'Why can the same asset change verdict through different traders?',
  ];
  for (const text of sections) assert.ok(app.includes(text), text);
  for (const step of ['Smart money', 'Crowding cost', 'Specialists', 'Leaders confluence', 'Momentum and timing', 'Thesis balance']) {
    assert.ok(app.includes(`<h3>${step}</h3>`), step);
  }
  assert.match(app, /class="howAcc"/);
  assert.doesNotMatch(app, /Opening the guide/);
  assert.match(app, /function howGuideHtml\(\)/);
  assert.doesNotMatch(app, /async function howGuideHtml/);
  assert.match(app, /class="howSteps"/);
  assert.match(app, /class="howGlossary"/);
  assert.match(app, /class="howFaq"/);
});
