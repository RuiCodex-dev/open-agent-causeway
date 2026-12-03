// Causeway for Rovo: the deterministic side of the agent.
// Rovo (the model) frames the question, proposes causes and writes the answer. These functions decide:
// every statistic, every verdict and every check of the written answer is computed here, by the same code the
// original Causeway agent uses (copied into ./engine by scripts/forge-sync-engine.mjs).
// Storage (owner facts, the owner's figures) and Confluence are reached only through the Deps interfaces, so the
// same code runs on Forge (platform.ts) and in tests (in-memory implementations).
import { MemoryAdapter, type SnapshotTables } from "./engine/adapters/memory";
import { Analyst } from "./engine/agents/analyst";
import { applicableCauses, CAUSES } from "./engine/agents/catalogue";
import type { CauseType, Claim, Evidence, Frame, HypothesisResult } from "./engine/agents/types";
import { verify } from "./engine/agents/verifier";
import { expandPeriodSpec } from "./engine/stats/series";
import { METRICS, type Metric } from "./engine/tests/compiler";
import { InputError } from "./errors";
import { factCauses, FactStore, hypothesisFor, type OwnerFact } from "./facts";
import { businessIdForPage, DatasetStore, figuresFromStorage, pageIdOf, type ConfluencePages, type OwnerDataset } from "./figures";
import type { KeyValueStore } from "./storage";
import snapshot from "./data/snapshot.json";

export { InputError } from "./errors";

const DATA = snapshot as unknown as { snapshot_created_at: string; source: string; tables: SnapshotTables };

/** What the actions need from the platform: Forge KVS and Confluence on Forge, in-memory fakes in tests. */
export interface Deps {
  kv: KeyValueStore;
  confluence: ConfluencePages;
  now?: () => Date;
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
function coverageOf(tables: SnapshotTables, id: string): { first: string; last: string; months: number } {
  const t = tables.business_period!;
  const bi = t.columns.indexOf("business_id");
  const pi = t.columns.indexOf("period");
  const periods = t.rows.filter((r) => r[bi] === id).map((r) => String(r[pi])).sort();
  return { first: periods[0] ?? "", last: periods[periods.length - 1] ?? "", months: periods.length };
}

export const DEFAULT_SQL_BUDGET = 200;

// ---------- the data an action works on ----------

type DataSource =
  | { kind: "bundled-sample"; synthetic: true; snapshot_created_at: string }
  | (OwnerDataset["source"] & { synthetic: false });

/** One call's view: the business, the tables the engine runs on, and the owner facts stored for that business. */
interface Workspace {
  business: Business;
  tables: SnapshotTables;
  facts: OwnerFact[];
  source: DataSource;
}

/** The bundled tables plus one owner dataset, in the snapshot's own column layout (the engine sees no difference). */
export function tablesWith(d: OwnerDataset): SnapshotTables {
  const bp = DATA.tables.business_period!;
  const biz = DATA.tables.business!;
  const id = d.business.business_id;
  const row = (r: OwnerDataset["rows"][number]) => {
    const v: Record<string, unknown> = {
      row_key: `${id}:${r.period}`,
      business_id: id,
      period: r.period,
      units: r.units,
      transactions: r.transactions,
      revenue: r.revenue,
      cogs: r.cogs,
      gross_margin_pct: null, // derived columns are computed by the SQL templates, never read from here
      avg_ticket: null,
      synthetic: false,
    };
    return bp.columns.map((c) => {
      if (!(c in v)) throw new Error(`snapshot column ${c} has no owner value`);
      return v[c];
    });
  };
  return {
    ...DATA.tables,
    business: { columns: biz.columns, rows: [...biz.rows, biz.columns.map((c) => (d.business as unknown as Record<string, unknown>)[c])] },
    business_period: { columns: bp.columns, rows: d.rows.map(row) },
  };
}

async function workspace(deps: Deps, businessId: unknown): Promise<Workspace> {
  const key = str(businessId, "businessId").toLowerCase();
  const facts = new FactStore(deps.kv);
  const builtIn = BUSINESSES.find((x) => x.business_id === key);
  if (builtIn) {
    return { business: builtIn, tables: DATA.tables, facts: await facts.list(key), source: { kind: "bundled-sample", synthetic: true, snapshot_created_at: DATA.snapshot_created_at } };
  }
  if (/^confluence-\d{1,20}$/.test(key)) {
    const d = await new DatasetStore(deps.kv).get(key);
    if (!d) throw new InputError(`no figures are loaded for "${key}"; call load-figures with the Confluence page first`);
    return { business: d.business, tables: tablesWith(d), facts: await facts.list(key), source: { ...d.source, synthetic: false } };
  }
  throw new InputError(`unknown businessId "${key}"; call list-businesses for the valid ids`);
}

// ---------- input validation (Rovo fills these from the conversation; never trusted) ----------

function str(v: unknown, name: string): string {
  if (typeof v !== "string" || v.trim() === "") throw new InputError(`${name} is required`);
  return v.trim();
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
    const hint = key === "supplier_change" ? " (supplier_change needs an owner fact with the month of the change: call remember-fact first)" : "";
    throw new InputError(`cause "${key}" is not in the catalogue for this business and metric; allowed: ${allowed.join(", ")}${hint}`);
  }
  return key;
}

export interface FrameInput {
  businessId?: unknown;
  metric?: unknown;
  period?: unknown;
  baseline?: unknown;
}

function frameOf(input: FrameInput, ws: Workspace): Frame {
  const m = metric(input.metric);
  const period = periodSpec(input.period);
  const baseline = input.baseline === undefined || input.baseline === null || input.baseline === "" ? defaultBaseline(period) : periodSpec(input.baseline, "baseline");
  if (expandPeriodSpec(baseline).length !== expandPeriodSpec(period).length) {
    throw new InputError(`baseline ${baseline} must have as many months as period ${period}`);
  }
  if (ws.source.kind === "confluence-page") {
    // The owner's own table: refuse windows it does not cover instead of measuring on missing months.
    const cov = coverageOf(ws.tables, ws.business.business_id);
    const outside = [...expandPeriodSpec(baseline), ...expandPeriodSpec(period)].filter((p) => p < cov.first || p > cov.last);
    if (outside.length) throw new InputError(`the figures on page ${ws.source.page_id} cover ${cov.first} to ${cov.last}; ${outside[0]} is outside them`);
  }
  return { business_id: ws.business.business_id, metric: m, period, baseline, geo: "BE", question: `Why did ${m} change in ${period}?` };
}

function analyst(frame: Frame, ws: Workspace): Analyst {
  return new Analyst({ frame, data: new MemoryAdapter(ws.tables), budget: { sql: DEFAULT_SQL_BUDGET } });
}

/** Evidence as returned to Rovo. `withSql` false keeps the one-call investigation small; ids are stable content hashes. */
function evidenceSummary(a: Analyst, ids: string[], withSql = true) {
  return ids
    .map((id) => a.evidence.get(id))
    .filter((e): e is Evidence => !!e)
    .map((e) => ({ id: e.id, purpose: e.purpose, ...(withSql ? { sql: e.sql } : {}), row_count: e.row_count, sha256: e.sha256, source_tables: e.source_tables }));
}

/** Catalogue causes for the business and metric; supplier_change only when an owner fact supports it. */
function causesFor(frame: Frame, ws: Workspace): CauseType[] {
  return applicableCauses(frame.metric, ws.business.nace, factCauses(ws.facts)).map((c) => c.type);
}

// ---------- actions ----------

export async function listBusinesses(deps: Deps) {
  const owner = await new DatasetStore(deps.kv).all();
  return {
    note: "Bundled business ledgers are SYNTHETIC demo data (labelled). Driver series are real Eurostat data. Businesses with synthetic=false are the owner's own figures, loaded from a Confluence page.",
    snapshot: { created_at: DATA.snapshot_created_at, source: DATA.source },
    metrics: Object.fromEntries(Object.entries(METRICS).map(([k, v]) => [k, v.label])),
    businesses: [
      ...BUSINESSES.map((b) => ({ ...b, ...coverageOf(DATA.tables, b.business_id) })),
      ...owner.map((d) => ({ ...d.business, ...coverageOf(tablesWith(d), d.business.business_id), source: d.source })),
    ],
  };
}

export async function listCauses(input: { businessId?: unknown; metric?: unknown }, deps: Deps) {
  const ws = await workspace(deps, input.businessId);
  const m = metric(input.metric);
  const supplierFact = ws.facts.find((f) => f.cause_type === "supplier_change");
  return {
    business_id: ws.business.business_id,
    metric: m,
    causes: applicableCauses(m, ws.business.nace, factCauses(ws.facts)).map((c) => {
      const fact = ws.facts.find((f) => f.cause_type === c.type);
      return {
        cause: c.type,
        title: c.title,
        mechanism: c.mechanism,
        expected_effect_of_a_rise: c.effects[m],
        driver: c.driver ? { series_id: c.driver, ...DRIVERS.get(c.driver) } : null,
        lag_window_months: c.lag_window,
        ...(fact ? { owner_fact: { id: fact.id, text: fact.text, params: fact.params } } : {}),
      };
    }),
    ...(supplierFact
      ? {}
      : { not_offered: "supplier_change needs an owner-confirmed fact with the month of the change (remember-fact), for example \"we changed supplier in March 2025\"." }),
  };
}

export async function measureChange(input: FrameInput, deps: Deps) {
  const ws = await workspace(deps, input.businessId);
  return measure(frameOf(input, ws), ws);
}

async function measure(frame: Frame, ws: Workspace) {
  const a = analyst(frame, ws);
  const out = await a.outcome();
  return {
    frame: { business_id: frame.business_id, metric: frame.metric, period: frame.period, baseline: frame.baseline },
    data_source: ws.source,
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
    proposed_by: r.hypothesis.proposed_by,
    ...(r.hypothesis.proposed_by === "Memory" ? { owner_fact_params: r.hypothesis.params ?? {} } : {}),
    verdict: r.verdict,
    role: r.role,
    confidence: r.confidence,
    rule: r.rule,
    numbers: r.numbers,
    evidence: evidenceSummary(a, r.evidence_ids, withSql),
  };
}

async function runCauses(frame: Frame, ws: Workspace, causes: CauseType[]): Promise<{ a: Analyst; results: HypothesisResult[] }> {
  const a = analyst(frame, ws);
  const results: HypothesisResult[] = [];
  for (const [i, c] of causes.entries()) results.push(await a.test(hypothesisFor(`hyp-${i + 1}`, c, ws.facts)));
  return { a, results };
}

export async function testCause(input: FrameInput & { cause?: unknown }, deps: Deps) {
  const ws = await workspace(deps, input.businessId);
  const frame = frameOf(input, ws);
  const c = causeType(input.cause, causesFor(frame, ws));
  const { a, results } = await runCauses(frame, ws, [c]);
  return resultView(a, results[0]!);
}

const ORDER = { supported: 0, contradicted: 1, inconclusive: 2 } as const;

/** One call: the outcome plus every catalogue cause (and owner-fact causes), ranked supported -> contradicted -> inconclusive. */
export async function investigate(input: FrameInput, deps: Deps) {
  const ws = await workspace(deps, input.businessId);
  const frame = frameOf(input, ws);
  const outcome = await measure(frame, ws);
  const { a, results } = await runCauses(frame, ws, causesFor(frame, ws));
  const views = results.map((r) => resultView(a, r, false)).sort((x, y) => ORDER[x.verdict] - ORDER[y.verdict]);
  return {
    outcome,
    owner_facts_used: ws.facts.filter((f) => f.cause_type && views.some((v) => v.cause === f.cause_type)).map((f) => ({ id: f.id, text: f.text, cause: f.cause_type, params: f.params })),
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
export async function verifyAnswer(input: FrameInput & { answer?: unknown; causes?: unknown }, deps: Deps) {
  const ws = await workspace(deps, input.businessId);
  const frame = frameOf(input, ws);
  const answer = str(input.answer, "answer");
  if (answer.length > 8000) throw new InputError("answer is longer than 8,000 characters");
  const allowed = causesFor(frame, ws);
  const listed =
    typeof input.causes === "string" && input.causes.trim() !== ""
      ? [...new Set(input.causes.split(/[\s,;]+/).filter(Boolean).map((c) => causeType(c, allowed)))]
      : allowed;
  const { a, results } = await runCauses(frame, ws, listed);
  const out = await a.outcome();
  const allIds = [...new Set([...out.evidence, ...results.flatMap((r) => r.evidence_ids)])];
  const claims: Claim[] = sentences(answer).map((text, i) => ({ id: `c${i + 1}`, text, evidence_ids: allIds }));
  const report = await verify(claims, results, a.evidence, new MemoryAdapter(ws.tables));
  return {
    causes_tested: listed,
    sentences: report.claims.map((c) => ({ text: c.text, verified: c.verified === true, reason: c.struck_reason ?? null })),
    struck: report.struck,
    requeried: report.requery.length,
    requery_failures: report.requery.filter((r) => !r.ok).length,
    verified_answer: report.claims.filter((c) => c.verified).map((c) => c.text).join(" "),
  };
}

// ---------- owner facts (memory) ----------

function factView(f: OwnerFact) {
  const testable = f.cause_type !== null;
  return {
    id: f.id,
    text: f.text,
    cause: f.cause_type,
    params: f.params,
    created: f.created,
    effect: !testable
      ? "kept as a note; it names no cause Causeway can test (a supplier or a price change)"
      : f.cause_type === "supplier_change" && !f.params.from
        ? "supplier_change will be tested but stays inconclusive until the fact names the month of the change (e.g. March 2025)"
        : `${f.cause_type} will be tested in later investigations of this business${f.params.from ? ` (change from ${f.params.from})` : ""}`,
  };
}

/** Stores a fact the owner confirmed. The mapping to a cause and month is done in code (interpretFact), not by the model. */
export async function rememberFact(input: { businessId?: unknown; fact?: unknown }, deps: Deps) {
  const ws = await workspace(deps, input.businessId);
  const text = str(input.fact, "fact");
  const { fact, created } = await new FactStore(deps.kv).add(ws.business.business_id, text, deps.now?.() ?? new Date());
  return { business_id: ws.business.business_id, stored: created, already_known: !created, fact: factView(fact) };
}

export async function listFacts(input: { businessId?: unknown }, deps: Deps) {
  const ws = await workspace(deps, input.businessId);
  return { business_id: ws.business.business_id, facts: ws.facts.map(factView) };
}

export async function forgetFact(input: { businessId?: unknown; factId?: unknown }, deps: Deps) {
  const ws = await workspace(deps, input.businessId);
  const id = str(input.factId, "factId");
  if (!/^fact-[0-9a-f]{10}$/.test(id)) throw new InputError(`"${id}" is not a fact id; call list-facts for the ids`);
  const ok = await new FactStore(deps.kv).forget(ws.business.business_id, id);
  if (!ok) throw new InputError(`no fact ${id} for ${ws.business.business_id}; call list-facts for the ids`);
  return { business_id: ws.business.business_id, forgotten: id };
}

// ---------- the owner's figures from Confluence ----------

const NACE = /^[A-U](?:\d{2}(?:\.\d{1,2})?)?$/;

/**
 * Reads the monthly figures table from a Confluence page (as the calling user), validates it strictly and stores
 * it as a business dataset. Later actions take the returned business_id like a bundled sample business.
 */
export async function loadFigures(input: { page?: unknown; nace?: unknown; name?: unknown }, deps: Deps) {
  const pageId = pageIdOf(input.page);
  let nace = "";
  if (input.nace !== undefined && input.nace !== null && input.nace !== "") {
    nace = str(input.nace, "nace").toUpperCase().replace(/\s+/g, "");
    if (!NACE.test(nace)) throw new InputError(`nace "${nace}" is not a NACE code; use a section letter and class, for example G47.24 or I56`);
  }
  const page = await deps.confluence.getPage(pageId);
  const parsed = figuresFromStorage(page.storage);
  const name = typeof input.name === "string" && input.name.trim() !== "" ? input.name.trim().slice(0, 120) : page.title.slice(0, 120) || `Confluence page ${pageId}`;
  const businessId = businessIdForPage(pageId);
  const dataset: OwnerDataset = {
    business: { business_id: businessId, name, city: "", nace, sector: nace ? `NACE ${nace} (owner's figures)` : "owner's figures (no NACE code given)", synthetic: false },
    source: { kind: "confluence-page", page_id: pageId, title: page.title, version: page.version, loaded_at: (deps.now?.() ?? new Date()).toISOString() },
    rows: parsed.rows,
  };
  await new DatasetStore(deps.kv).put(dataset);
  const first = parsed.rows[0]!.period;
  const last = parsed.rows[parsed.rows.length - 1]!.period;
  return {
    business_id: businessId,
    name,
    nace: nace || null,
    source: dataset.source,
    months: parsed.rows.length,
    first,
    last,
    empty_rows_ignored: parsed.empty_rows,
    note: [
      `Use businessId ${businessId} in measure-change, list-causes, test-cause, investigate and verify-answer.`,
      "A period can be compared with the same months one year earlier only if both are in the table; the noise band uses up to three earlier years.",
      ...(nace ? [] : ["Without a NACE code only the causes that apply to every sector are tested (energy costs, own price changes, and supplier change with an owner fact)."]),
    ],
  };
}
