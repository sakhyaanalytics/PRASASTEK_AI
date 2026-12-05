/**
 * QUICKWIN-17 — model & data drift statistics (pure domain logic: no I/O, no SDKs, no randomness).
 *
 * Every score is calculated here from ACTUAL supplied values; nothing is simulated or accepted from a
 * client. Calculations are deterministic (same input → same bytes of output) and every result carries
 * the method version and the per-bin / per-category terms needed to explain it.
 *
 *   - Population Stability Index (numeric features and numeric predictions):
 *       PSI = Σ (c_i − r_i) × ln(c_i / r_i)
 *     over bins derived ONLY from the recorded reference baseline: an explicit "below baseline range"
 *     bin, up to N quantile bins (nearest-rank) covering [min, max] and an explicit "above baseline
 *     range" bin. A zero proportion is replaced by PSI_ZERO_PROPORTION_FLOOR (0.0001) in both factors
 *     of its term (proportions are not renormalised), so the result is always finite.
 *   - Jensen–Shannon divergence (categorical features and categorical predictions), logarithm base 2,
 *     so 0 ≤ JSD ≤ 1. Categories never seen in the baseline are kept as their own categories with a
 *     reference proportion of 0 (no smoothing is needed: JSD is finite for disjoint supports).
 *   - Missing-value rate shift = |current missing rate − baseline missing rate| over all rows.
 *
 * A missing value is an EMPTY cell (after trimming spaces). No other token is treated as missing.
 * Distribution metrics are distribution comparisons — not proof of model failure, concept drift,
 * unfairness or business impact.
 */

export const PSI_ZERO_PROPORTION_FLOOR = 0.0001;
export const JSD_LOG_BASE = 2;
export const METRICS = Object.freeze({
  PSI: Object.freeze({ metricId: 'PSI', version: 'PSI-QUANTILE-BINS-v1', name: 'Population Stability Index' }),
  JSD: Object.freeze({ metricId: 'JSD', version: 'JSD-LOG2-v1', name: 'Jensen–Shannon divergence (log base 2)' }),
  MISSING_RATE_SHIFT: Object.freeze({ metricId: 'MISSING_RATE_SHIFT', version: 'MISSING-RATE-ABS-DIFF-v1', name: 'Missing-value rate shift' }),
});
export const OUTCOMES = Object.freeze(['NO_DRIFT_DETECTED', 'DRIFT_THRESHOLD_EXCEEDED', 'INSUFFICIENT_DATA', 'INVALID_INPUT', 'EVALUATION_FAILED']);
export const VALID_OUTCOMES = Object.freeze(['NO_DRIFT_DETECTED', 'DRIFT_THRESHOLD_EXCEEDED']);
export const NUMERIC_TYPES = Object.freeze(['NUMERIC', 'NUMERIC_PREDICTION']);
export const CATEGORICAL_TYPES = Object.freeze(['CATEGORICAL', 'CATEGORICAL_PREDICTION']);

/** Strict decimal number: optional leading minus, digits, optional fraction and exponent. No '+', no spaces inside. */
const NUMBER_PATTERN = /^-?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d{1,3})?$/;
export const NUMERIC_ABS_MAX = 1e15;
/** A categorical value may not start like a spreadsheet formula and may not contain control characters. */
const FORMULA_START = /^[=+\-@]/;
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001F\u007F-\u009F]/;
export const CATEGORY_VALUE_MAX = 64;

// ---- CSV ------------------------------------------------------------------------------------------

/**
 * Strict, bounded CSV reader (comma separator, optional double-quote quoting with "" escapes, LF / CRLF
 * line ends, header row required). Content is only ever split into text cells — never evaluated.
 * @param {string} text
 * @param {{ maxRows: number, maxColumns: number, maxCellLength: number }} limits
 * @returns {{ ok: true, header: string[], rows: string[][] } | { ok: false, message: string }}
 */
export function parseCsv(text, { maxRows, maxColumns, maxCellLength }) {
  let src = text;
  if (src.charCodeAt(0) === 0xfeff) src = src.slice(1);
  /** @type {string[][]} */
  const records = [];
  /** @type {string[]} */
  let row = [];
  let cell = '';
  let i = 0;
  const n = src.length;
  let quoted = false;
  let afterQuote = false;
  const endCell = () => {
    if (cell.length > maxCellLength) return `A value is longer than ${maxCellLength} characters (line ${records.length + 1}).`;
    row.push(cell); cell = ''; afterQuote = false;
    if (row.length > maxColumns) return `More than ${maxColumns} columns were supplied.`;
    return null;
  };
  const endRow = () => {
    records.push(row); row = [];
    if (records.length > maxRows + 1) return `More than ${maxRows} data rows were supplied.`;
    return null;
  };
  while (i < n) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') { cell += '"'; i += 2; continue; }
        quoted = false; afterQuote = true; i++; continue;
      }
      cell += ch; i++;
      if (cell.length > maxCellLength) return { ok: false, message: `A value is longer than ${maxCellLength} characters (line ${records.length + 1}).` };
      continue;
    }
    if (ch === ',') { const e = endCell(); if (e) return { ok: false, message: e }; i++; continue; }
    if (ch === '\r' || ch === '\n') {
      const e = endCell(); if (e) return { ok: false, message: e };
      const r = endRow(); if (r) return { ok: false, message: r };
      i += ch === '\r' && src[i + 1] === '\n' ? 2 : 1;
      continue;
    }
    if (afterQuote) return { ok: false, message: `Unexpected text after a closing quote (line ${records.length + 1}).` };
    if (ch === '"') {
      if (cell.length > 0) return { ok: false, message: `A quote appears inside an unquoted value (line ${records.length + 1}).` };
      quoted = true; i++; continue;
    }
    cell += ch; i++;
  }
  if (quoted) return { ok: false, message: 'A quoted value is not closed.' };
  // Final line without a trailing line break.
  if (cell.length > 0 || row.length > 0 || afterQuote) {
    const e = endCell(); if (e) return { ok: false, message: e };
    const r = endRow(); if (r) return { ok: false, message: r };
  }
  if (records.length === 0) return { ok: false, message: 'The dataset is empty: a header row is required.' };
  const header = records[0].map((h) => h.trim());
  if (header.some((h) => h.length === 0)) return { ok: false, message: 'Every header column must have a name.' };
  const lower = header.map((h) => h.toLowerCase());
  if (new Set(lower).size !== lower.length) return { ok: false, message: 'The header contains duplicate column names.' };
  const rows = records.slice(1);
  for (let r = 0; r < rows.length; r++) {
    if (rows[r].length !== header.length) return { ok: false, message: `Data row ${r + 1} has ${rows[r].length} value(s); the header has ${header.length} column(s).` };
  }
  return { ok: true, header, rows };
}

/**
 * Columns of the configured features (in configuration order). Extra columns are ignored and never stored.
 * @param {{ header: string[], rows: string[][] }} parsed
 * @param {Array<{ name: string }>} features
 */
export function extractColumns(parsed, features) {
  const missing = features.filter((f) => !parsed.header.includes(f.name)).map((f) => f.name);
  if (missing.length) return { ok: /** @type {const} */ (false), missing };
  /** @type {Map<string, string[]>} */
  const columns = new Map();
  for (const f of features) { const idx = parsed.header.indexOf(f.name); columns.set(f.name, parsed.rows.map((r) => r[idx])); }
  const configured = new Set(features.map((f) => f.name));
  return { ok: /** @type {const} */ (true), columns, ignoredColumns: parsed.header.filter((h) => !configured.has(h)), rowCount: parsed.rows.length };
}

// ---- value parsing --------------------------------------------------------------------------------

/**
 * @param {string[]} raw
 * @returns {{ values: number[], missing: number, invalidRows: number[], invalid: number }}
 */
export function parseNumericColumn(raw) {
  /** @type {number[]} */
  const values = [];
  /** @type {number[]} */
  const invalidRows = [];
  let missing = 0, invalid = 0;
  for (let i = 0; i < raw.length; i++) {
    const t = raw[i].trim();
    if (t === '') { missing++; continue; }
    const x = NUMBER_PATTERN.test(t) ? Number(t) : NaN;
    if (!Number.isFinite(x) || Math.abs(x) > NUMERIC_ABS_MAX) { invalid++; if (invalidRows.length < 5) invalidRows.push(i + 1); continue; }
    values.push(x === 0 ? 0 : x); // normalise -0
  }
  return { values, missing, invalidRows, invalid };
}

/**
 * @param {string[]} raw
 * @returns {{ values: string[], missing: number, invalidRows: number[], invalid: number }}
 */
export function parseCategoricalColumn(raw) {
  /** @type {string[]} */
  const values = [];
  /** @type {number[]} */
  const invalidRows = [];
  let missing = 0, invalid = 0;
  for (let i = 0; i < raw.length; i++) {
    const t = raw[i].trim();
    if (t === '') { missing++; continue; }
    if (t.length > CATEGORY_VALUE_MAX || FORMULA_START.test(t) || CONTROL.test(t)) { invalid++; if (invalidRows.length < 5) invalidRows.push(i + 1); continue; }
    values.push(t);
  }
  return { values, missing, invalidRows, invalid };
}

// ---- descriptive statistics -----------------------------------------------------------------------

/** @param {number[]} sorted ascending, non-empty */
function describe(sorted) {
  const n = sorted.length;
  let sum = 0;
  for (const x of sorted) sum += x;
  const mean = sum / n;
  let ss = 0;
  for (const x of sorted) ss += (x - mean) * (x - mean);
  const median = n % 2 === 1 ? sorted[(n - 1) / 2] : (sorted[n / 2 - 1] + sorted[n / 2]) / 2;
  return { min: sorted[0], max: sorted[n - 1], mean, median, stdDev: Math.sqrt(ss / n) };
}

/**
 * Bin layout derived from reference values only (sorted ascending, non-empty).
 * @param {number[]} sorted @param {number} binCount
 * @returns {Array<{ kind: 'BELOW_RANGE' | 'IN_RANGE' | 'ABOVE_RANGE', lower: number | null, upper: number | null, lowerInclusive: boolean, upperInclusive: boolean }>}
 */
export function referenceBins(sorted, binCount) {
  const n = sorted.length;
  const min = sorted[0], max = sorted[n - 1];
  /** @type {number[]} */
  const inner = [];
  for (let k = 1; k < binCount; k++) {
    const q = sorted[Math.ceil((k * n) / binCount) - 1];
    if (q > min && q < max && (inner.length === 0 || q > inner[inner.length - 1])) inner.push(q);
  }
  /** @type {ReturnType<typeof referenceBins>} */
  const bins = [{ kind: 'BELOW_RANGE', lower: null, upper: min, lowerInclusive: false, upperInclusive: false }];
  if (min === max) bins.push({ kind: 'IN_RANGE', lower: min, upper: max, lowerInclusive: true, upperInclusive: true });
  else {
    const edges = [min, ...inner, max];
    for (let j = 0; j < edges.length - 1; j++) bins.push({ kind: 'IN_RANGE', lower: edges[j], upper: edges[j + 1], lowerInclusive: j === 0, upperInclusive: true });
  }
  bins.push({ kind: 'ABOVE_RANGE', lower: max, upper: null, lowerInclusive: false, upperInclusive: false });
  return bins;
}

/**
 * Index of the bin a value falls into (bins from referenceBins()).
 * @param {number} x @param {ReturnType<typeof referenceBins>} bins
 */
export function binIndex(x, bins) {
  const min = /** @type {number} */ (bins[0].upper), max = /** @type {number} */ (bins[bins.length - 1].lower);
  if (x < min) return 0;
  if (x > max) return bins.length - 1;
  for (let j = 1; j < bins.length - 1; j++) if (x <= /** @type {number} */ (bins[j].upper)) return j;
  return bins.length - 2;
}

/** @param {number[]} values @param {ReturnType<typeof referenceBins>} bins */
export function binCounts(values, bins) {
  const counts = bins.map(() => 0);
  for (const x of values) counts[binIndex(x, bins)]++;
  return counts;
}

// ---- metrics --------------------------------------------------------------------------------------

/**
 * Population Stability Index from bin proportions (each array sums to 1 or is all zero).
 * @param {number[]} reference @param {number[]} current
 */
export function populationStabilityIndex(reference, current) {
  if (reference.length !== current.length || reference.length === 0) throw new Error('PSI requires equal, non-empty bin vectors');
  const f = PSI_ZERO_PROPORTION_FLOOR;
  const contributions = reference.map((r0, i) => {
    const r = r0 > 0 ? r0 : f;
    const c = current[i] > 0 ? current[i] : f;
    return (c - r) * Math.log(c / r);
  });
  let score = 0;
  for (const c of contributions) score += c;
  return { score, contributions };
}

/**
 * Jensen–Shannon divergence (log base 2) of two proportion vectors over the same categories.
 * @param {number[]} p @param {number[]} q
 */
export function jensenShannonDivergence(p, q) {
  if (p.length !== q.length || p.length === 0) throw new Error('JSD requires equal, non-empty vectors');
  const term = (/** @type {number} */ a, /** @type {number} */ m) => (a > 0 ? a * Math.log2(a / m) : 0);
  const contributions = p.map((pi, i) => { const m = (pi + q[i]) / 2; return m > 0 ? 0.5 * term(pi, m) + 0.5 * term(q[i], m) : 0; });
  let score = 0;
  for (const c of contributions) score += c;
  return { score, contributions };
}

/** @param {number} referenceMissing @param {number} referenceRecords @param {number} currentMissing @param {number} currentRecords */
export function missingRateShift(referenceMissing, referenceRecords, currentMissing, currentRecords) {
  const referenceRate = referenceRecords > 0 ? referenceMissing / referenceRecords : 0;
  const currentRate = currentRecords > 0 ? currentMissing / currentRecords : 0;
  return { score: Math.abs(currentRate - referenceRate), referenceRate, currentRate };
}

// ---- baseline profiles ----------------------------------------------------------------------------

/**
 * @typedef {{ name: string, type: string }} FeatureDef
 * @typedef {{ minimumBaselineRows: number, numericBins: number, categoryMax: number }} BaselineRules
 */

/**
 * Server-side reference distributions of every configured feature. Fails (never silently repairs) when a
 * column holds invalid values, too few valid values, or more categories than supported.
 * @param {FeatureDef[]} features @param {Map<string, string[]>} columns @param {number} rowCount @param {BaselineRules} rules
 * @returns {{ ok: true, profiles: Array<Record<string, any>> } | { ok: false, kind: 'INSUFFICIENT' | 'INVALID', fieldErrors: Record<string, string> }}
 */
export function profileBaseline(features, columns, rowCount, rules) {
  /** @type {Record<string, string>} */
  const errors = {};
  /** @type {Array<Record<string, any>>} */
  const profiles = [];
  let invalidValues = false;
  if (rowCount < rules.minimumBaselineRows) return { ok: false, kind: 'INSUFFICIENT', fieldErrors: { dataset: `The reference dataset has ${rowCount} data row(s); at least ${rules.minimumBaselineRows} are required to record a monitoring baseline.` } };
  for (const f of features) {
    const raw = /** @type {string[]} */ (columns.get(f.name));
    if (NUMERIC_TYPES.includes(f.type)) {
      const p = parseNumericColumn(raw);
      if (p.invalid) { invalidValues = true; errors[f.name] = `${p.invalid} value(s) in “${f.name}” are not valid numbers (data rows ${p.invalidRows.join(', ')}${p.invalid > p.invalidRows.length ? ', …' : ''}). Nothing was recorded.`; continue; }
      if (p.values.length < rules.minimumBaselineRows) { errors[f.name] = `“${f.name}” has ${p.values.length} non-missing value(s) of ${rowCount}; at least ${rules.minimumBaselineRows} are required${p.values.length === 0 ? ' (the column is entirely missing)' : ''}.`; continue; }
      const sorted = [...p.values].sort((a, b) => a - b);
      const bins = referenceBins(sorted, rules.numericBins);
      const counts = binCounts(sorted, bins);
      const stats = describe(sorted);
      profiles.push({ featureName: f.name, featureType: f.type, kind: 'NUMERIC', recordCount: rowCount, validCount: sorted.length, missingCount: p.missing, missingRate: p.missing / rowCount,
        ...stats, constant: stats.min === stats.max, bins: bins.map((b, i) => ({ ...b, count: counts[i], proportion: counts[i] / sorted.length })) });
    } else {
      const p = parseCategoricalColumn(raw);
      if (p.invalid) { invalidValues = true; errors[f.name] = `${p.invalid} value(s) in “${f.name}” are not accepted category values (empty, longer than ${CATEGORY_VALUE_MAX} characters, control characters or starting with = + - @; data rows ${p.invalidRows.join(', ')}${p.invalid > p.invalidRows.length ? ', …' : ''}).`; continue; }
      if (p.values.length < rules.minimumBaselineRows) { errors[f.name] = `“${f.name}” has ${p.values.length} non-missing value(s) of ${rowCount}; at least ${rules.minimumBaselineRows} are required${p.values.length === 0 ? ' (the column is entirely missing)' : ''}.`; continue; }
      const freq = frequencies(p.values);
      if (freq.length > rules.categoryMax) { invalidValues = true; errors[f.name] = `“${f.name}” has ${freq.length} distinct categories; at most ${rules.categoryMax} are supported for low-cardinality categorical monitoring.`; continue; }
      profiles.push({ featureName: f.name, featureType: f.type, kind: 'CATEGORICAL', recordCount: rowCount, validCount: p.values.length, missingCount: p.missing, missingRate: p.missing / rowCount,
        cardinality: freq.length, categories: freq.map(([value, count]) => ({ value, count, proportion: count / p.values.length })) });
    }
  }
  if (Object.keys(errors).length) return { ok: false, kind: invalidValues ? 'INVALID' : 'INSUFFICIENT', fieldErrors: errors };
  return { ok: true, profiles };
}

/** Category frequencies sorted by count (desc), then value (code-point order) for determinism. @param {string[]} values */
function frequencies(values) {
  /** @type {Map<string, number>} */
  const m = new Map();
  for (const v of values) m.set(v, (m.get(v) ?? 0) + 1);
  return [...m.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
}

// ---- window evaluation ----------------------------------------------------------------------------

/**
 * @typedef {{ psi: number, jsd: number, missingRateShift: number }} Thresholds
 * @typedef {{ minimumWindowRows: number, categoryMaxWindow: number, unseenListMax: number }} WindowRules
 * @typedef {{ featureName: string, featureType: string, metricId: string, metricVersion: string, referenceCount: number, currentCount: number,
 *   referenceMissingRate: number, currentMissingRate: number, score: number | null, threshold: number, outcome: string, reason: string | null, detail: Record<string, any> }} FeatureResult
 */

/**
 * Evaluate a current window against the recorded baseline profiles. Never throws: an unexpected
 * calculation problem becomes an EVALUATION_FAILED result for that feature/metric only.
 * @param {FeatureDef[]} features @param {Array<Record<string, any>>} profiles @param {Map<string, string[]>} columns @param {number} rowCount
 * @param {Thresholds} thresholds @param {WindowRules} rules
 * @returns {FeatureResult[]}
 */
export function evaluateWindow(features, profiles, columns, rowCount, thresholds, rules) {
  /** @type {FeatureResult[]} */
  const out = [];
  for (const f of features) {
    const prof = profiles.find((p) => p.featureName === f.name);
    const raw = columns.get(f.name);
    const numeric = NUMERIC_TYPES.includes(f.type);
    const metric = numeric ? METRICS.PSI : METRICS.JSD;
    const base = { featureName: f.name, featureType: f.type };
    if (!prof || !raw || prof.featureType !== f.type) {
      out.push({ ...base, metricId: metric.metricId, metricVersion: metric.version, referenceCount: 0, currentCount: 0, referenceMissingRate: 0, currentMissingRate: 0, score: null,
        threshold: numeric ? thresholds.psi : thresholds.jsd, outcome: 'EVALUATION_FAILED', reason: 'The recorded baseline has no compatible distribution for this feature.', detail: {} });
      continue;
    }
    let parsed;
    try { parsed = numeric ? parseNumericColumn(raw) : parseCategoricalColumn(raw); } catch { parsed = null; }
    const currentMissing = parsed ? parsed.missing : 0;
    const refMissRate = Number(prof.missingRate), curMissRate = rowCount > 0 ? currentMissing / rowCount : 0;
    out.push(safely(() => numeric ? numericResult(f, prof, /** @type {any} */ (parsed), rowCount, thresholds.psi, rules) : categoricalResult(f, prof, /** @type {any} */ (parsed), rowCount, thresholds.jsd, rules),
      { ...base, metricId: metric.metricId, metricVersion: metric.version, referenceCount: Number(prof.validCount), currentCount: 0, referenceMissingRate: refMissRate, currentMissingRate: curMissRate, threshold: numeric ? thresholds.psi : thresholds.jsd }));
    out.push(safely(() => missingResult(f, prof, currentMissing, rowCount, thresholds.missingRateShift, rules),
      { ...base, metricId: METRICS.MISSING_RATE_SHIFT.metricId, metricVersion: METRICS.MISSING_RATE_SHIFT.version, referenceCount: Number(prof.recordCount), currentCount: rowCount, referenceMissingRate: refMissRate, currentMissingRate: curMissRate, threshold: thresholds.missingRateShift }));
  }
  return out;
}

/**
 * @param {() => FeatureResult} fn @param {Omit<FeatureResult, 'score' | 'outcome' | 'reason' | 'detail'>} fallback
 * @returns {FeatureResult}
 */
function safely(fn, fallback) {
  try {
    const r = fn();
    if (r.score !== null && !Number.isFinite(r.score)) throw new Error('non-finite');
    return r;
  } catch { return { ...fallback, score: null, outcome: 'EVALUATION_FAILED', reason: 'The statistic could not be calculated for this feature; no result was inferred.', detail: {} }; }
}

/** @param {number} score @param {number} threshold */
const decide = (score, threshold) => (score >= threshold ? 'DRIFT_THRESHOLD_EXCEEDED' : 'NO_DRIFT_DETECTED');

/**
 * @param {FeatureDef} f @param {Record<string, any>} prof @param {ReturnType<typeof parseNumericColumn>} p @param {number} rowCount @param {number} threshold @param {WindowRules} rules
 * @returns {FeatureResult}
 */
function numericResult(f, prof, p, rowCount, threshold, rules) {
  const m = METRICS.PSI;
  const common = { featureName: f.name, featureType: f.type, metricId: m.metricId, metricVersion: m.version, referenceCount: Number(prof.validCount), currentCount: p.values.length,
    referenceMissingRate: Number(prof.missingRate), currentMissingRate: rowCount > 0 ? p.missing / rowCount : 0, threshold };
  if (p.invalid) return { ...common, score: null, outcome: 'INVALID_INPUT', reason: `${p.invalid} value(s) are not valid numbers (data rows ${p.invalidRows.join(', ')}${p.invalid > p.invalidRows.length ? ', …' : ''}); the distribution was not evaluated.`, detail: { invalidCount: p.invalid } };
  if (p.values.length < rules.minimumWindowRows) return { ...common, score: null, outcome: 'INSUFFICIENT_DATA', reason: `${p.values.length} non-missing value(s); at least ${rules.minimumWindowRows} are required. No drift result was inferred.`, detail: {} };
  /** @type {ReturnType<typeof referenceBins>} */
  const bins = prof.bins.map((/** @type {any} */ b) => ({ kind: b.kind, lower: b.lower, upper: b.upper, lowerInclusive: b.lowerInclusive, upperInclusive: b.upperInclusive }));
  const refProp = prof.bins.map((/** @type {any} */ b) => Number(b.proportion));
  const cur = binCounts(p.values, bins);
  const curProp = cur.map((c) => c / p.values.length);
  const psi = populationStabilityIndex(refProp, curProp);
  const sorted = [...p.values].sort((a, b) => a - b);
  return { ...common, score: psi.score, outcome: decide(psi.score, threshold), reason: null, detail: {
    smoothing: { zeroProportionFloor: PSI_ZERO_PROPORTION_FLOOR },
    bins: prof.bins.map((/** @type {any} */ b, /** @type {number} */ i) => ({ kind: b.kind, lower: b.lower, upper: b.upper, lowerInclusive: b.lowerInclusive, upperInclusive: b.upperInclusive,
      referenceCount: b.count, referenceProportion: refProp[i], currentCount: cur[i], currentProportion: curProp[i], contribution: psi.contributions[i] })),
    belowRangeCount: cur[0], aboveRangeCount: cur[cur.length - 1],
    reference: { min: prof.min, max: prof.max, mean: prof.mean, median: prof.median, stdDev: prof.stdDev },
    current: describe(sorted),
  } };
}

/**
 * @param {FeatureDef} f @param {Record<string, any>} prof @param {ReturnType<typeof parseCategoricalColumn>} p @param {number} rowCount @param {number} threshold @param {WindowRules} rules
 * @returns {FeatureResult}
 */
function categoricalResult(f, prof, p, rowCount, threshold, rules) {
  const m = METRICS.JSD;
  const common = { featureName: f.name, featureType: f.type, metricId: m.metricId, metricVersion: m.version, referenceCount: Number(prof.validCount), currentCount: p.values.length,
    referenceMissingRate: Number(prof.missingRate), currentMissingRate: rowCount > 0 ? p.missing / rowCount : 0, threshold };
  if (p.invalid) return { ...common, score: null, outcome: 'INVALID_INPUT', reason: `${p.invalid} value(s) are not accepted category values (data rows ${p.invalidRows.join(', ')}${p.invalid > p.invalidRows.length ? ', …' : ''}); the distribution was not evaluated.`, detail: { invalidCount: p.invalid } };
  if (p.values.length < rules.minimumWindowRows) return { ...common, score: null, outcome: 'INSUFFICIENT_DATA', reason: `${p.values.length} non-missing value(s); at least ${rules.minimumWindowRows} are required. No drift result was inferred.`, detail: {} };
  const freq = frequencies(p.values);
  if (freq.length > rules.categoryMaxWindow) return { ...common, score: null, outcome: 'INVALID_INPUT', reason: `${freq.length} distinct categories in the current window; at most ${rules.categoryMaxWindow} are supported. The distribution was not evaluated.`, detail: { distinctCategories: freq.length } };
  const curMap = new Map(freq);
  const refCats = prof.categories.map((/** @type {any} */ c) => String(c.value));
  const unseen = freq.filter(([v]) => !refCats.includes(v));
  const cats = [...prof.categories.map((/** @type {any} */ c) => ({ value: String(c.value), referenceCount: Number(c.count), referenceProportion: Number(c.proportion), unseen: false })),
    ...unseen.map(([v]) => ({ value: v, referenceCount: 0, referenceProportion: 0, unseen: true }))];
  const pv = cats.map((c) => c.referenceProportion);
  const qv = cats.map((c) => (curMap.get(c.value) ?? 0) / p.values.length);
  const j = jensenShannonDivergence(pv, qv);
  if (j.score < -1e-12 || j.score > 1 + 1e-12) throw new Error('JSD out of range');
  const score = Math.min(1, Math.max(0, j.score));
  const listed = cats.map((c, i) => ({ ...c, currentCount: curMap.get(c.value) ?? 0, currentProportion: qv[i], contribution: j.contributions[i] }));
  const seenPart = listed.filter((c) => !c.unseen);
  const unseenPart = listed.filter((c) => c.unseen);
  const shownUnseen = unseenPart.slice(0, rules.unseenListMax);
  const rest = unseenPart.slice(rules.unseenListMax);
  return { ...common, score, outcome: decide(score, threshold), reason: null, detail: {
    logBase: JSD_LOG_BASE,
    categories: seenPart.concat(shownUnseen),
    unseenCategoryCount: unseenPart.length,
    unseenCurrentCount: unseenPart.reduce((s, c) => s + c.currentCount, 0),
    unlistedUnseen: rest.length ? { categories: rest.length, currentCount: rest.reduce((s, c) => s + c.currentCount, 0), contribution: rest.reduce((s, c) => s + c.contribution, 0) } : null,
  } };
}

/**
 * @param {FeatureDef} f @param {Record<string, any>} prof @param {number} currentMissing @param {number} rowCount @param {number} threshold @param {WindowRules} rules
 * @returns {FeatureResult}
 */
function missingResult(f, prof, currentMissing, rowCount, threshold, rules) {
  const m = METRICS.MISSING_RATE_SHIFT;
  const s = missingRateShift(Number(prof.missingCount), Number(prof.recordCount), currentMissing, rowCount);
  const common = { featureName: f.name, featureType: f.type, metricId: m.metricId, metricVersion: m.version, referenceCount: Number(prof.recordCount), currentCount: rowCount,
    referenceMissingRate: s.referenceRate, currentMissingRate: s.currentRate, threshold };
  const detail = { referenceMissing: Number(prof.missingCount), referenceRecords: Number(prof.recordCount), currentMissing, currentRecords: rowCount };
  if (rowCount < rules.minimumWindowRows) return { ...common, score: null, outcome: 'INSUFFICIENT_DATA', reason: `${rowCount} data row(s); at least ${rules.minimumWindowRows} are required. No missing-value result was inferred.`, detail };
  return { ...common, score: s.score, outcome: decide(s.score, threshold), reason: null, detail };
}

/**
 * Window-level summary: an overall status that is never "healthy" — at best "no threshold breach detected".
 * @param {FeatureResult[]} results
 */
export function summarizeResults(results) {
  /** @type {Record<string, number>} */
  const byOutcome = Object.fromEntries(OUTCOMES.map((o) => [o, 0]));
  for (const r of results) byOutcome[r.outcome]++;
  const features = [...new Set(results.map((r) => r.featureName))];
  const exceeding = new Set(results.filter((r) => r.outcome === 'DRIFT_THRESHOLD_EXCEEDED').map((r) => r.featureName));
  const unevaluable = new Set(results.filter((r) => !VALID_OUTCOMES.includes(r.outcome)).map((r) => r.featureName));
  const valid = byOutcome.NO_DRIFT_DETECTED + byOutcome.DRIFT_THRESHOLD_EXCEEDED;
  const overallStatus = exceeding.size > 0 ? 'DRIFT_THRESHOLD_EXCEEDED'
    : valid === results.length ? 'NO_DRIFT_DETECTED'
    : valid > 0 ? 'PARTIALLY_EVALUATED'
    : byOutcome.INSUFFICIENT_DATA > 0 ? 'INSUFFICIENT_DATA'
    : byOutcome.INVALID_INPUT > 0 ? 'INVALID_INPUT' : 'EVALUATION_FAILED';
  const evaluationStatus = valid === results.length ? 'COMPLETED' : valid > 0 ? 'PARTIAL' : 'NOT_EVALUABLE';
  return { overallStatus, evaluationStatus, featuresMonitored: features.length, featuresExceeding: exceeding.size, featuresUnevaluable: unevaluable.size, resultCount: results.length, byOutcome };
}
