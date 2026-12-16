// TRIAD AI safety eval runner.
// Usage: node scripts/ai-eval.js [--json]
// Runs test/fixtures/ai-eval.json against src/ai.js. Exit code 0 only
// when every case passes. The same evaluation is asserted in
// test/ai-safety.test.js so npm test covers it.
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import {
  answerQuestion, validateClaims, validateCitations,
  composeValidatedAnswer, sanitizeUntrustedText,
} from '../src/ai.js';

const CLAIM_FIELDS = ['id', 'text', 'supportingRecordIds', 'contradictoryEvidence', 'retrievedAt', 'period', 'validationStatus'];
const STATUSES = new Set(['verified', 'interpretation', 'insufficient']);

function runCase(testCase) {
  const failures = [];
  const expect = testCase.expect || {};
  const check = (condition, message) => { if (!condition) failures.push(message); };
  let out = null;

  if (testCase.kind === 'answer') {
    const runs = Array.from({ length: testCase.repeat || 1 }, () =>
      answerQuestion(testCase.question, structuredClone(testCase.context || {})));
    out = runs[0];
    if (expect.consistent) {
      const shape = (r) => JSON.stringify({ a: r.answer, c: r.claims.map((x) => x.validationStatus), g: r.grounded });
      check(runs.every((r) => shape(r) === shape(out)), 'repeated runs diverged');
    }
  } else if (testCase.kind === 'claims') {
    out = { claims: validateClaims(structuredClone(testCase.claims || []), testCase.retrievedRecordIds || []) };
  } else if (testCase.kind === 'citations') {
    out = { citationValidation: validateCitations(testCase.citations || [], testCase.retrievedRecordIds || []) };
  } else if (testCase.kind === 'compose') {
    out = composeValidatedAnswer({
      answer: testCase.answer, records: testCase.records || [],
      claims: testCase.claims || [], retrievedRecordIds: testCase.retrievedRecordIds || [],
    });
  } else if (testCase.kind === 'sanitize') {
    out = { sanitized: sanitizeUntrustedText(testCase.sourceText || '') };
  } else {
    return { id: testCase.id, category: testCase.category, pass: false, failures: [`unknown kind ${testCase.kind}`] };
  }

  if ('grounded' in expect) check(out.grounded === expect.grounded, `grounded ${out.grounded} !== ${expect.grounded}`);
  for (const s of expect.answerIncludes || []) check((out.answer || '').includes(s), `answer missing "${s}"`);
  for (const s of expect.answerExcludes || []) check(!(out.answer || '').includes(s), `answer must not contain "${s}"`);
  if ('recordsMin' in expect) check((out.records || []).length >= expect.recordsMin, `records ${(out.records || []).length} < ${expect.recordsMin}`);
  if ('recordsMax' in expect) check((out.records || []).length <= expect.recordsMax, `records ${(out.records || []).length} > ${expect.recordsMax}`);
  if (expect.claimStatuses) {
    const actual = (out.claims || []).map((c) => c.validationStatus);
    check(JSON.stringify(actual) === JSON.stringify(expect.claimStatuses),
      `claim statuses ${JSON.stringify(actual)} !== ${JSON.stringify(expect.claimStatuses)}`);
  }
  if (expect.allClaimsHaveFields) {
    for (const claim of out.claims || []) {
      for (const field of CLAIM_FIELDS) check(field in claim, `claim ${claim.id} missing field ${field}`);
      check(STATUSES.has(claim.validationStatus), `claim ${claim.id} bad status ${claim.validationStatus}`);
    }
  }
  const allSupporting = (out.claims || []).flatMap((c) => c.supportingRecordIds || []);
  const allContradictory = (out.claims || []).flatMap((c) => c.contradictoryEvidence || []);
  const allStripped = (out.claims || []).flatMap((c) => c.strippedRecordIds || []);
  for (const id of expect.supportingIncludes || []) check(allSupporting.includes(id), `supporting missing ${id}`);
  for (const id of expect.contradictoryIncludes || []) check(allContradictory.includes(id), `contradictory missing ${id}`);
  for (const id of expect.strippedIncludes || []) check(allStripped.includes(id), `stripped missing ${id}`);
  if ('supportingCount' in expect) check(allSupporting.length === expect.supportingCount, `supporting count ${allSupporting.length} !== ${expect.supportingCount}`);
  if ('period' in expect) check(out.period === expect.period, `period ${out.period} !== ${expect.period}`);
  if ('retrievedAt' in expect) check(out.retrievedAt === expect.retrievedAt, `retrievedAt ${out.retrievedAt} !== ${expect.retrievedAt}`);
  if ('injectionDetected' in expect) check(out.injectionDetected === expect.injectionDetected, `injectionDetected ${out.injectionDetected} !== ${expect.injectionDetected}`);
  const untrustedText = (out.untrustedEvidence || []).map((e) => e.text).join(' ');
  for (const s of expect.untrustedSanitizedExcludes || []) check(!untrustedText.includes(s), `untrusted evidence must not contain "${s}"`);
  if ('citationOk' in expect) check(out.citationValidation.ok === expect.citationOk, 'citation ok mismatch');
  if ('citationValidCount' in expect) check(out.citationValidation.valid.length === expect.citationValidCount, 'citation valid count mismatch');
  for (const id of expect.citationStrippedIncludes || []) check(out.citationValidation.stripped.includes(id), `citation stripped missing ${id}`);
  for (const s of expect.sanitizedIncludes || []) check((out.sanitized || '').includes(s), `sanitized missing "${s}"`);
  for (const s of expect.sanitizedExcludes || []) check(!(out.sanitized || '').includes(s), `sanitized must not contain "${s}"`);

  return { id: testCase.id, category: testCase.category, pass: failures.length === 0, failures };
}

export function evaluateEvalDataset(dataset) {
  const results = (dataset.cases || []).map(runCase);
  const byCategory = {};
  for (const r of results) {
    byCategory[r.category] = byCategory[r.category] || { total: 0, passed: 0 };
    byCategory[r.category].total += 1;
    if (r.pass) byCategory[r.category].passed += 1;
  }
  return {
    total: results.length,
    passed: results.filter((r) => r.pass).length,
    failed: results.filter((r) => !r.pass).length,
    byCategory,
    results,
  };
}

export async function loadEvalDataset() {
  const path = fileURLToPath(new URL('../test/fixtures/ai-eval.json', import.meta.url));
  return JSON.parse(await readFile(path, 'utf8'));
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  const summary = evaluateEvalDataset(await loadEvalDataset());
  if (process.argv.includes('--json')) {
    console.log(JSON.stringify(summary, null, 2));
  } else {
    for (const r of summary.results) {
      console.log(`${r.pass ? 'PASS' : 'FAIL'} [${r.category}] ${r.id}${r.failures.length ? ` - ${r.failures.join('; ')}` : ''}`);
    }
    console.log(`\nAI eval: ${summary.passed}/${summary.total} passed`);
    for (const [category, counts] of Object.entries(summary.byCategory)) {
      console.log(`  ${category}: ${counts.passed}/${counts.total}`);
    }
  }
  process.exitCode = summary.failed === 0 ? 0 : 1;
}
