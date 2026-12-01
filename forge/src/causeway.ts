// Causeway for Rovo: the deterministic side of the agent.
// Rovo (the model) frames the question, proposes causes and writes the answer. These functions decide:
// every statistic, every verdict and every check of the written answer is computed here, by the same code the
// original Causeway agent uses (copied into ./engine by scripts/forge-sync-engine.mjs).
import { MemoryAdapter, type SnapshotTables } from "./engine/adapters/memory";
import { Analyst } from "./engine/agents/analyst";
import { applicableCauses, CAUSES } from "./engine/agents/catalogue";
import type { CauseType, Claim, Evidence, Frame, HypothesisResult } from "./engine/agents/types";
import { verify } from "./engine/agents/verifier";
import { expandPeriodSpec } from "./engine/stats/series";
import { METRICS, type Metric } from "./engine/tests/compiler";
import snapshot from "./data/snapshot.json";

const DATA = snapshot as unknown as { snapshot_created_at: string; source: string; tables: SnapshotTables };

export class InputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InputError";
  }
}

interface Business {
  business_id: string;
  name: string;
  city: string;
  nace: string;
  sector: string;
  synthetic: boolean;
}

function tableObjects<T>(name: string): T[] {
  const t = DATA.tables[name];
  if (!t) throw new Error(`snapshot has no table ${name}`);
  return t.rows.map((r) => Object.fromEntries(t.columns.map((c, i) => [c, r[i]])) as T);
}

const BUSINESSES = tableObjects<Business>("business");
const DRIVERS = new Map(
  tableObjects<{ series_id: string; dataset: string; label: string; unit_label: string; licence: string }>("driver_series").map((d) => [d.series_id, d]),
);

/** Months covered per business, from the ledger table. */
function coverageOf(id: string): { first: string; last: string; months: number } {
  const t = DATA.tables.business_period!;
  const bi = t.columns.indexOf("business_id");
  const pi = t.columns.indexOf("period");
  const periods = t.rows.filter((r) => r[bi] === id).map((r) => String(r[pi])).sort();
  return { first: periods[0] ?? "", last: periods[periods.length - 1] ?? "", months: periods.length };
}

export const DEFAULT_SQL_BUDGET = 200;

// ---------- input validation (Rovo fills these from the conversation; never trusted) ----------

function str(v: unknown, name: string): string {
  if (typeof v !== "string" || v.trim() === "") throw new InputError(`${name} is required`);
  return v.trim();
}

export function business(id: unknown): Business {
  const key = str(id, "businessId").toLowerCase();
  const b = BUSINESSES.find((x) => x.business_id === key);
  if (!b) throw new InputError(`unknown businessId "${key}"; call list-businesses for the valid ids`);
  return b;
}

export function metric(m: unknown): Metric {
  const key = str(m, "metric") as Metric;
  if (!(key in METRICS)) throw new InputError(`unknown metric "${key}"; use one of ${Object.keys(METRICS).join(", ")}`);
  return key;
}

export function periodSpec(p: unknown, name = "period"): string {
  const spec = str(p, name).toUpperCase().replace(/\s+/g, "");
  try {
    expandPeriodSpec(spec);
  } catch {
    throw new InputError(`${name} "${spec}" is not a period; use 2025-H1, 2025-Q2, 2025, 2025-03 or 2025-01..2025-06`);
  }
  return spec;
}

/** Same window one year earlier, written as a spec (2025-H1 -> 2024-H1). Months are two digits, years four. */
export function defaultBaseline(spec: string): string {
  return spec.replace(/\d{4}/g, (y) => String(Number(y) - 1));
}

export function causeType(c: unknown, allowed: CauseType[]): CauseType {
  const key = str(c, "cause").toLowerCase() as CauseType;
  if (!allowed.includes(key)) {
    throw new InputError(`cause "${key}" is not in the catalogue for this business and metric; allowed: ${allowed.join(", ")}`);
  }
  return key;
}

export interface FrameInput {
  businessId?: unknown;
  metric?: unknown;
  period?: unknown;
  baseline?: unknown;
}

export function frameOf(input: FrameInput): Frame {
  const b = business(input.businessId);
  const m = metric(input.metric);
  const period = periodSpec(input.period);
  const baseline = input.baseline === undefined || input.baseline === null || input.baseline === "" ? defaultBaseline(period) : periodSpec(input.baseline, "baseline");
  if (expandPeriodSpec(baseline).length !== expandPeriodSpec(period).length) {
    throw new InputError(`baseline ${baseline} must have as many months as period ${period}`);
  }
  return { business_id: b.business_id, metric: m, period, baseline, geo: "BE", question: `Why did ${m} change in ${period}?` };
}

function analyst(frame: Frame): Analyst {
  return new Analyst({ frame, data: new MemoryAdapter(DATA.tables), budget: { sql: DEFAULT_SQL_BUDGET } });
}

/** Evidence as returned to Rovo. `withSql` false keeps the one-call investigation small; ids are stable content hashes. */
function evidenceSummary(a: Analyst, ids: string[], withSql = true) {
  return ids
    .map((id) => a.evidence.get(id))
    .filter((e): e is Evidence => !!e)
    .map((e) => ({ id: e.id, purpose: e.purpose, ...(withSql ? { sql: e.sql } : {}), row_count: e.row_count, sha256: e.sha256, source_tables: e.source_tables }));
}

function causesFor(frame: Frame): CauseType[] {
  const b = business(frame.business_id);
  return applicableCauses(frame.metric, b.nace).map((c) => c.type);
}

// ---------- actions ----------

export function listBusinesses() {
  return {
    note: "Business ledgers are SYNTHETIC demo data (labelled). Driver series are real Eurostat data.",
    snapshot: { created_at: DATA.snapshot_created_at, source: DATA.source },
    metrics: Object.fromEntries(Object.entries(METRICS).map(([k, v]) => [k, v.label])),
    businesses: BUSINESSES.map((b) => ({ ...b, ...coverageOf(b.business_id) })),
  };
}

export function listCauses(input: { businessId?: unknown; metric?: unknown }) {
  const b = business(input.businessId);
  const m = metric(input.metric);
  return {
    business_id: b.business_id,
    metric: m,
    causes: applicableCauses(m, b.nace).map((c) => ({
      cause: c.type,
      title: c.title,
      mechanism: c.mechanism,
      expected_effect_of_a_rise: c.effects[m],
      driver: c.driver ? { series_id: c.driver, ...DRIVERS.get(c.driver) } : null,
      lag_window_months: c.lag_window,
    })),
    not_offered: "supplier_change needs an owner-confirmed fact (start month); it is not available in this version.",
  };
}

export async function measureChange(input: FrameInput) {
  const frame = frameOf(input);
  const a = analyst(frame);
  const out = await a.outcome();
  return {
    frame: { business_id: frame.business_id, metric: frame.metric, period: frame.period, baseline: frame.baseline },
    target_months: expandPeriodSpec(frame.period),
    baseline_months: expandPeriodSpec(frame.baseline),
    change: out.change,
    change_unit: frame.metric === "gross_margin_pct" ? "percentage points (margin of window totals)" : "absolute change of the monthly mean",
    relative_change: out.delta.rel_change,
    seasonal_z: out.z,
    moved_beyond_noise: out.moved,
    target_mean: out.delta.target_mean,
    baseline_mean: out.delta.baseline_mean,
    evidence: evidenceSummary(a, out.evidence),
  };
}

function resultView(a: Analyst, r: HypothesisResult, withSql = true) {
  return {
    cause: r.hypothesis.cause_type,
    title: r.hypothesis.title,
    verdict: r.verdict,
    role: r.role,
    confidence: r.confidence,
    rule: r.rule,
    numbers: r.numbers,
    evidence: evidenceSummary(a, r.evidence_ids, withSql),
  };
}

async function runCauses(frame: Frame, causes: CauseType[]): Promise<{ a: Analyst; results: HypothesisResult[] }> {
  const a = analyst(frame);
  const results: HypothesisResult[] = [];
  for (const [i, c] of causes.entries()) {
    const def = CAUSES[c];
    results.push(await a.test({ id: `hyp-${i + 1}`, cause_type: c, title: def.title, mechanism: def.mechanism, proposed_by: "Hypothesiser" }));
  }
  return { a, results };
}

export async function testCause(input: FrameInput & { cause?: unknown }) {
  const frame = frameOf(input);
  const c = causeType(input.cause, causesFor(frame));
  const { a, results } = await runCauses(frame, [c]);
  return resultView(a, results[0]!);
}

const ORDER = { supported: 0, contradicted: 1, inconclusive: 2 } as const;

/** One call: the outcome plus every catalogue cause, ranked supported -> contradicted -> inconclusive. */
export async function investigate(input: FrameInput) {
  const frame = frameOf(input);
  const outcome = await measureChange(input);
  const { a, results } = await runCauses(frame, causesFor(frame));
  const views = results.map((r) => resultView(a, r, false)).sort((x, y) => ORDER[x.verdict] - ORDER[y.verdict]);
  return {
    outcome,
    causes: views,
    summary: {
      supported: views.filter((v) => v.verdict === "supported").map((v) => v.cause),
      offsets: views.filter((v) => v.role === "offset").map((v) => v.cause),
      ruled_out: views.filter((v) => v.verdict === "contradicted" && v.role !== "offset").map((v) => v.cause),
      inconclusive: views.filter((v) => v.verdict === "inconclusive").map((v) => v.cause),
    },
  };
}

/** Sentences of a draft answer; each becomes one claim for the Verifier. */
export function sentences(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.replace(/^[\s*\-•]+/, "").trim())
    .filter((s) => s.length > 0);
}

/**
 * Checks a draft answer before the user sees it. The causes are re-tested from the data, then every sentence is
 * checked by the original Verifier: cited queries re-executed and their hashes compared, every number must appear
 * in the evidence, no untested cause may be named, a number credited to one cause must be that cause's own figure,
 * and "pp" must be a percentage-point figure.
 */
export async function verifyAnswer(input: FrameInput & { answer?: unknown; causes?: unknown }) {
  const frame = frameOf(input);
  const answer = str(input.answer, "answer");
  if (answer.length > 8000) throw new InputError("answer is longer than 8,000 characters");
  const allowed = causesFor(frame);
  const listed =
    typeof input.causes === "string" && input.causes.trim() !== ""
      ? [...new Set(input.causes.split(/[\s,;]+/).filter(Boolean).map((c) => causeType(c, allowed)))]
      : allowed;
  const { a, results } = await runCauses(frame, listed);
  const out = await a.outcome();
  const allIds = [...new Set([...out.evidence, ...results.flatMap((r) => r.evidence_ids)])];
  const claims: Claim[] = sentences(answer).map((text, i) => ({ id: `c${i + 1}`, text, evidence_ids: allIds }));
  const report = await verify(claims, results, a.evidence, new MemoryAdapter(DATA.tables));
  return {
    causes_tested: listed,
    sentences: report.claims.map((c) => ({ text: c.text, verified: c.verified === true, reason: c.struck_reason ?? null })),
    struck: report.struck,
    requeried: report.requery.length,
    requery_failures: report.requery.filter((r) => !r.ok).length,
    verified_answer: report.claims.filter((c) => c.verified).map((c) => c.text).join(" "),
  };
}
