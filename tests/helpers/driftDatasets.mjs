// QUICKWIN-17: deterministic SYNTHETIC datasets for drift monitoring tests and demonstrations. No real data:
// values come from a seeded pseudo-random generator (mulberry32 + Box–Muller), so every run produces the
// same CSV text, digests and statistics.

/** @param {number} seed */
export function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
/** @param {() => number} r @param {number} mean @param {number} sd */
const normal = (r, mean, sd) => { const u = Math.max(r(), 1e-12), v = r(); return mean + sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
/** @param {() => number} r @param {Array<[string, number]>} probs */
const pick = (r, probs) => { const x = r(); let acc = 0; for (const [v, p] of probs) { acc += p; if (x < acc) return v; } return probs[probs.length - 1][0]; };

export const DEMO_FEATURES = Object.freeze([
  { name: 'income', type: 'NUMERIC' },
  { name: 'transaction_amount', type: 'NUMERIC' },
  { name: 'product_category', type: 'CATEGORICAL' },
  { name: 'risk_score', type: 'NUMERIC_PREDICTION' },
]);

export const PROFILES = Object.freeze({
  reference: { income: [55000, 12000], amount: [4.0, 0.5], categories: [['Grocery', 0.4], ['Electronics', 0.3], ['Apparel', 0.2], ['Home', 0.1]], risk: [0.3, 0.1], incomeMissing: 0.02 },
  stable: { income: [55000, 12000], amount: [4.0, 0.5], categories: [['Grocery', 0.4], ['Electronics', 0.3], ['Apparel', 0.2], ['Home', 0.1]], risk: [0.3, 0.1], incomeMissing: 0.02 },
  shifted: { income: [70000, 14000], amount: [4.6, 0.6], categories: [['Grocery', 0.25], ['Electronics', 0.1], ['Apparel', 0.2], ['Home', 0.35], ['Garden', 0.1]], risk: [0.5, 0.12], incomeMissing: 0.18 },
});

/**
 * @param {{ rows: number, seed: number, profile: keyof typeof PROFILES, extraColumn?: boolean, transform?: (row: string[], i: number) => string[] }} o
 * @returns {string} CSV text with a header row
 */
export function syntheticCsv({ rows, seed, profile, extraColumn = true, transform }) {
  const p = PROFILES[profile];
  const r = rng(seed);
  const header = [...(extraColumn ? ['record_ref'] : []), 'income', 'transaction_amount', 'product_category', 'risk_score'];
  const lines = [header.join(',')];
  for (let i = 0; i < rows; i++) {
    const income = r() < p.incomeMissing ? '' : Math.max(0, normal(r, p.income[0], p.income[1])).toFixed(2);
    const amount = Math.exp(normal(r, p.amount[0], p.amount[1])).toFixed(2);
    const cat = pick(r, /** @type {Array<[string, number]>} */ (p.categories));
    const risk = Math.min(1, Math.max(0, normal(r, p.risk[0], p.risk[1]))).toFixed(4);
    let row = [...(extraColumn ? [`SYN-${String(i + 1).padStart(5, '0')}`] : []), income, amount, cat, risk];
    if (transform) row = transform(row, i);
    lines.push(row.join(','));
  }
  return lines.join('\n') + '\n';
}
