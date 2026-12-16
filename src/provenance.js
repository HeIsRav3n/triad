// Provenance and data quality for TRIAD records.
//
// Every record the server shows or the AI cites should be traceable to a
// provider, a record id, the time the source stamped it, and the time we
// retrieved it. Freshness is a plain classification of source age at
// retrieval time, with thresholds documented here and in docs/ai-safety.md:
//
//   Fresh       source age <= 5 minutes
//   Delayed     source age <= 60 minutes
//   Stale       source age > 60 minutes
//   Unavailable no usable source timestamp (missing, unparseable, or
//               implausibly in the future beyond clock skew allowance)
//
// Thresholds are defaults, overridable per call, because a 7 day trending
// window and a live positioning snapshot age differently. Callers that
// override must say so in the UI; the classification never hides its basis.

export const METHODOLOGY_VERSION = 'triad-provenance-v1';

export const FRESHNESS_THRESHOLDS = Object.freeze({
  freshMs: 5 * 60_000,
  delayedMs: 60 * 60_000,
  // Source clocks drift. A timestamp slightly ahead of retrieval is
  // treated as age zero; beyond this it is not trustworthy.
  maxFutureSkewMs: 5 * 60_000,
});

export const FRESHNESS_LEVELS = Object.freeze(['Fresh', 'Delayed', 'Stale', 'Unavailable']);

const toTime = (value) => {
  if (value === null || value === undefined || value === '') return null;
  const t = value instanceof Date ? value.getTime() : new Date(value).getTime();
  return Number.isFinite(t) ? t : null;
};

const toIso = (value) => {
  const t = toTime(value);
  return t === null ? null : new Date(t).toISOString();
};

export function classifyFreshness(sourceTimestamp, retrievedAt = new Date(), thresholds = {}) {
  const limits = { ...FRESHNESS_THRESHOLDS, ...thresholds };
  const source = toTime(sourceTimestamp);
  const retrieved = toTime(retrievedAt) ?? Date.now();
  if (source === null) return 'Unavailable';
  const ageMs = retrieved - source;
  if (ageMs < -limits.maxFutureSkewMs) return 'Unavailable';
  if (ageMs <= limits.freshMs) return 'Fresh';
  if (ageMs <= limits.delayedMs) return 'Delayed';
  return 'Stale';
}

// Build the provenance block attached to a record or citation.
// provider: where the record came from ('centaur', 'sample', 'triad-calculated').
// recordId: stable id of the underlying record, never invented at render time.
export function buildProvenance({
  provider = 'centaur',
  recordId = null,
  sourceTimestamp = null,
  retrievedAt = new Date(),
  methodologyVersion = METHODOLOGY_VERSION,
  thresholds,
} = {}) {
  const retrievedIso = toIso(retrievedAt) || new Date().toISOString();
  return {
    provider,
    recordId: recordId === null || recordId === undefined ? null : String(recordId),
    sourceTimestamp: toIso(sourceTimestamp),
    retrievedAt: retrievedIso,
    freshness: classifyFreshness(sourceTimestamp, retrievedIso, thresholds),
    methodologyVersion,
  };
}

// A usable record id is a positive integer or a non empty string.
// Zero, negatives, floats, blanks and objects are invalid: they cannot be
// cited, joined, or deduplicated safely.
export function isValidRecordId(id) {
  if (Number.isInteger(id)) return id > 0;
  if (typeof id === 'string') return id.trim().length > 0;
  return false;
}

const issue = (type, severity, index, recordId, field, message) => ({
  type, severity, index,
  recordId: recordId === undefined ? null : recordId,
  field: field ?? null,
  message,
});

// Structured data quality scan over a retrieved record set.
// Returns { ok, checked, issues, counts } where issues carry
// type: duplicate | missing_field | invalid_id | invalid_timestamp | stale_record
// Options: requiredFields, idField, timestampField (string or array of
// candidate field names, first present wins), now, staleAfterMs,
// thresholds. Staleness is only judged when a timestamp field is given
// or found on the record.
export function checkDataQuality(records, options = {}) {
  const {
    requiredFields = ['id'],
    idField = 'id',
    timestampField = null,
    now = new Date(),
    staleAfterMs = FRESHNESS_THRESHOLDS.delayedMs,
  } = options;
  const list = Array.isArray(records) ? records : [];
  const issues = [];
  const seen = new Map();
  const nowMs = toTime(now) ?? Date.now();
  const stampFields = timestampField
    ? (Array.isArray(timestampField) ? timestampField : [timestampField])
    : ['sourceTimestamp', 'calculationAt', 'updatedAt', 'timestamp', 'at', 'writtenAt', 'timeOfEvent', 'lastSupportAt', 'firstVoicedAt'];

  list.forEach((record, index) => {
    if (!record || typeof record !== 'object') {
      issues.push(issue('missing_field', 'error', index, null, null, `Record at index ${index} is not an object.`));
      return;
    }
    const id = record[idField];
    for (const field of requiredFields) {
      if (record[field] === null || record[field] === undefined || record[field] === '') {
        issues.push(issue('missing_field', 'error', index, id ?? null, field,
          `Record ${id ?? `at index ${index}`} is missing required field "${field}".`));
      }
    }
    if (id !== null && id !== undefined && id !== '' && !isValidRecordId(id)) {
      issues.push(issue('invalid_id', 'error', index, id, idField,
        `Record id ${JSON.stringify(id)} at index ${index} is not a positive integer or non empty string.`));
    } else if (isValidRecordId(id)) {
      const key = String(id);
      if (seen.has(key)) {
        issues.push(issue('duplicate', 'warning', index, id, idField,
          `Record id ${key} appears again at index ${index} (first at index ${seen.get(key)}).`));
      } else {
        seen.set(key, index);
      }
    }
    const stampField = stampFields.find((f) => record[f] !== null && record[f] !== undefined && record[f] !== '');
    if (stampField) {
      const t = toTime(record[stampField]);
      if (t === null) {
        issues.push(issue('invalid_timestamp', 'warning', index, id ?? null, stampField,
          `Record ${id ?? `at index ${index}`} has unparseable timestamp in "${stampField}".`));
      } else if (nowMs - t > staleAfterMs) {
        issues.push(issue('stale_record', 'warning', index, id ?? null, stampField,
          `Record ${id ?? `at index ${index}`} source timestamp is older than ${Math.round(staleAfterMs / 60_000)} minutes.`));
      }
    }
  });

  const counts = {};
  for (const i of issues) counts[i.type] = (counts[i.type] || 0) + 1;
  return {
    ok: !issues.some((i) => i.severity === 'error'),
    checked: list.length,
    issues,
    counts,
    methodologyVersion: METHODOLOGY_VERSION,
  };
}
