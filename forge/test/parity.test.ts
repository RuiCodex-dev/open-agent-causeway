// Parity between the Forge app and the original Causeway agent.
// 1. The engine copies in forge/src/engine are exactly the sync transform of src/ (no silent drift).
// 2. The in-memory engine returns the same result hash as the DuckDB snapshot for every compiled SQL template.
// 3. The Forge Analyst gives the same verdicts, numbers and evidence ids as the original Analyst on DuckDB.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
// @ts-expect-error plain ESM script without type declarations
import { FILES, transform } from "../../scripts/forge-sync-engine.mjs";
import { SnapshotDuckdb } from "../../src/adapters/snapshotDuckdb.ts";
import { resultHash } from "../../src/adapters/resultHash.ts";
import { Analyst as OriginalAnalyst } from "../../src/agents/analyst.ts";
import { applicableCauses, CAUSES } from "../../src/agents/catalogue.ts";
import type { CauseType, Frame } from "../../src/agents/types.ts";
import { compile, resolve, type Metric } from "../../src/tests/compiler.ts";
import { MemoryAdapter, sqlRound, type SnapshotTables } from "../src/engine/adapters/memory";
import { Analyst as ForgeAnalyst } from "../src/engine/agents/analyst";
import snapshot from "../src/data/snapshot.json";

const ROOT = join(__dirname, "..", "..");
const tables = (snapshot as unknown as { tables: SnapshotTables }).tables;

describe("engine sync", () => {
  it.each(FILES as string[])("forge/src/engine/%s is the sync transform of src/", (rel) => {
    const src = readFileSync(join(ROOT, "src", rel), "utf8");
    const copy = readFileSync(join(ROOT, "forge", "src", "engine", rel), "utf8");
    expect(copy, `re-run: node scripts/forge-sync-engine.mjs`).toBe(transform(rel, src));
  });
});

describe("in-memory engine", () => {
  const duck = new SnapshotDuckdb();
  const mem = new MemoryAdapter(tables);
  const H1 = ["2025-01", "2025-02", "2025-03", "2025-04", "2025-05", "2025-06"];
  const specs = [
    ...(["revenue", "units", "gross_margin_pct", "avg_ticket", "unit_cost", "unit_price"] as Metric[]).map((metric) => ({
      kind: "outcome_series" as const,
      business_id: "atelier-noir",
      metric,
      from: "2021-01",
      to: "2025-06",
    })),
    { kind: "outcome_series" as const, business_id: "cafe-sablon", metric: "revenue" as Metric, from: "2019-01", to: "2026-06" },
    { kind: "driver_series" as const, series_id: "hicp_choc_i15", from: "2019-01", to: "2025-06" },
    { kind: "driver_series" as const, series_id: "tourism_nights", from: "2018-01", to: "2026-06" },
    { kind: "window_totals" as const, business_id: "atelier-noir", periods: H1 },
    { kind: "window_totals" as const, business_id: "nobody", periods: H1 },
    { kind: "calendar" as const, periods: ["2024-03", "2024-04", "2025-03", "2025-04"] },
  ];

  it.each(specs.map((s) => [s.kind + " " + JSON.stringify(s).slice(0, 80), s] as const))("%s gives the DuckDB result hash", async (_name, spec) => {
    const sql = resolve(compile(spec), "duckdb-snapshot");
    const a = await duck.query(sql);
    const b = await mem.query(sql);
    expect(b.columns).toEqual(a.columns);
    expect(b.rows.length).toBe(a.rows.length);
    expect(resultHash(b.columns, b.rows)).toBe(resultHash(a.columns, a.rows));
  });

  it("refuses SQL that the compiler did not write", async () => {
    await expect(mem.query("SELECT * FROM business_period")).rejects.toThrow(/only runs SQL compiled/);
    await expect(mem.query("DROP TABLE business")).rejects.toThrow();
  });

  it("rounds half away from zero, like SQL ROUND", () => {
    expect(sqlRound(2.5, 0)).toBe(3);
    expect(sqlRound(-2.5, 0)).toBe(-3);
    expect(sqlRound(1.23456, 4)).toBe(1.2346);
  });
});

describe("Analyst parity (original on DuckDB vs Forge in memory)", () => {
  const frames: Frame[] = [
    { business_id: "atelier-noir", metric: "gross_margin_pct", period: "2025-H1", baseline: "2024-H1", geo: "BE", question: "q" },
    { business_id: "cafe-sablon", metric: "revenue", period: "2022-Q2", baseline: "2021-Q2", geo: "BE", question: "q" },
    { business_id: "velo-schelde", metric: "units", period: "2023", baseline: "2022", geo: "BE", question: "q" },
    { business_id: "fleur-leuven", metric: "revenue", period: "2025-H1", baseline: "2024-H1", geo: "BE", question: "q" },
  ];
  const nace = (id: string) => {
    const t = tables.business!;
    const row = t.rows.find((r) => r[t.columns.indexOf("business_id")] === id)!;
    return String(row[t.columns.indexOf("nace")]);
  };

  it.each(frames.map((f) => [`${f.business_id} ${f.metric} ${f.period}`, f] as const))("%s: same verdicts, numbers and evidence ids", async (_n, frame) => {
    const causes = applicableCauses(frame.metric, nace(frame.business_id)).map((c) => c.type as CauseType);
    expect(causes.length).toBeGreaterThan(0);
    const orig = new OriginalAnalyst({ frame, data: new SnapshotDuckdb(), budget: { sql: 200 } });
    const forge = new ForgeAnalyst({ frame, data: new MemoryAdapter(tables), budget: { sql: 200 } });
    for (const [i, c] of causes.entries()) {
      const hyp = { id: `hyp-${i + 1}`, cause_type: c, title: CAUSES[c].title, mechanism: CAUSES[c].mechanism, proposed_by: "Hypothesiser" as const };
      const a = await orig.test(hyp);
      const b = await forge.test(hyp);
      expect({ cause: c, verdict: b.verdict, rule: b.rule, role: b.role, numbers: b.numbers, ids: b.evidence_ids }).toEqual({
        cause: c,
        verdict: a.verdict,
        rule: a.rule,
        role: a.role,
        numbers: a.numbers,
        ids: a.evidence_ids,
      });
    }
  }, 60_000);
});
