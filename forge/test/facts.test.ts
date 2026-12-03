// Owner facts on Forge Storage: the original agent's memory demo (supplier_change) through Rovo actions.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { interpretFact as originalInterpretFact } from "../../src/meterless/memory.ts";
import { SnapshotDuckdb } from "../../src/adapters/snapshotDuckdb.ts";
import { Analyst as OriginalAnalyst } from "../../src/agents/analyst.ts";
import { CAUSES } from "../../src/agents/catalogue.ts";
import type { Frame } from "../../src/agents/types.ts";
import { FactStore, hypothesisFor, interpretFact, MAX_FACTS_PER_BUSINESS } from "../src/facts";
import { MemoryKeyValueStore } from "../src/storage";
import { storageTableFor, testDeps } from "./helpers";

const ROOT = join(__dirname, "..", "..");
const HERO = { businessId: "atelier-noir", metric: "gross_margin_pct", period: "2025-H1" };

/** The interpretFact block (MONTHS table + function) of a file, from `const MONTHS` to the function's closing brace. */
function interpretBlock(text: string): string {
  const t = text.replace(/\r\n/g, "\n");
  const start = t.indexOf("const MONTHS");
  const fn = t.indexOf("export function interpretFact", start);
  const end = t.indexOf("\n}\n", fn);
  expect(start, "const MONTHS not found").toBeGreaterThanOrEqual(0);
  expect(fn, "interpretFact not found").toBeGreaterThan(start);
  return t.slice(start, end + 2);
}

describe("interpretFact is the original's (no fork)", () => {
  it("forge/src/facts.ts holds the exact text of src/meterless/memory.ts", () => {
    const orig = interpretBlock(readFileSync(join(ROOT, "src", "meterless", "memory.ts"), "utf8"));
    const copy = interpretBlock(readFileSync(join(ROOT, "forge", "src", "facts.ts"), "utf8"));
    expect(copy, "copy the interpretFact block from src/meterless/memory.ts into forge/src/facts.ts").toBe(orig);
  });

  it.each([
    "We changed supplier in March 2025",
    "we changed supplier in March 2025.",
    "We switched to a more expensive couverture supplier in May 2025.",
    "New wholesaler since 2024-11",
    "We raised our prices in January 2025",
    "Our vendor changed",
    "We renovated the shop in June 2024",
    "",
  ])("gives the same result as the original for %j", (s) => {
    expect(interpretFact(s)).toEqual(originalInterpretFact(s));
  });

  it("maps the demo sentence to supplier_change from 2025-03", () => {
    expect(interpretFact("We changed supplier in March 2025")).toEqual({ cause_type: "supplier_change", params: { from: "2025-03" } });
  });
});

describe("FactStore", () => {
  it("adds, lists in order, deduplicates the same sentence and forgets", async () => {
    const s = new FactStore(new MemoryKeyValueStore());
    const a = await s.add("atelier-noir", "We changed supplier in March 2025", new Date("2026-12-01T00:00:00Z"));
    const b = await s.add("atelier-noir", "We raised our prices in January 2025", new Date("2026-12-02T00:00:00Z"));
    const again = await s.add("atelier-noir", "  we changed   supplier in march 2025 ", new Date("2026-12-03T00:00:00Z"));
    expect(a.created).toBe(true);
    expect(again).toEqual({ fact: a.fact, created: false });
    expect((await s.list("atelier-noir")).map((f) => f.id)).toEqual([a.fact.id, b.fact.id]);
    expect(await s.list("cafe-sablon")).toEqual([]);
    expect(a.fact.id).toMatch(/^fact-[0-9a-f]{10}$/);
    expect(await s.forget("atelier-noir", a.fact.id)).toBe(true);
    expect(await s.forget("atelier-noir", a.fact.id)).toBe(false);
    expect((await s.list("atelier-noir")).map((f) => f.cause_type)).toEqual(["own_price_change"]);
  });

  it("refuses empty and over-long facts and caps the number per business", async () => {
    const s = new FactStore(new MemoryKeyValueStore());
    await expect(s.add("x", "   ")).rejects.toThrow(/fact is required/);
    await expect(s.add("x", "a".repeat(501))).rejects.toThrow(/longer than 500/);
    for (let i = 0; i < MAX_FACTS_PER_BUSINESS; i++) await s.add("x", `note ${i}`);
    await expect(s.add("x", "one more")).rejects.toThrow(/already has 50 facts/);
  });

  it("builds Memory hypotheses like the original Hypothesiser (first fact per cause wins)", () => {
    const facts = [
      { id: "fact-1", text: "We changed supplier in March 2025", cause_type: "supplier_change" as const, params: { from: "2025-03" }, created: "" },
      { id: "fact-2", text: "New supplier since 2025-05", cause_type: "supplier_change" as const, params: { from: "2025-05" }, created: "" },
      { id: "fact-3", text: "We raised prices in January 2025", cause_type: "own_price_change" as const, params: { from: "2025-01" }, created: "" },
    ];
    expect(hypothesisFor("hyp-1", "supplier_change", facts)).toEqual({
      id: "hyp-1",
      cause_type: "supplier_change",
      title: "Supplier change",
      mechanism: 'Owner said: "We changed supplier in March 2025"',
      proposed_by: "Memory",
      params: { from: "2025-03" },
    });
    expect(hypothesisFor("hyp-2", "own_price_change", facts)).toMatchObject({ proposed_by: "Memory", mechanism: CAUSES.own_price_change.mechanism, params: { from: "2025-01" } });
    expect(hypothesisFor("hyp-3", "energy_cost", facts)).toMatchObject({ proposed_by: "Hypothesiser" });
  });
});

describe("remember-fact, list-facts, forget-fact and the supplier_change demo", () => {
  it("before a fact, supplier_change is not offered and cannot be tested", async () => {
    const { h } = testDeps();
    const causes = (await h.listCauses({ businessId: "atelier-noir", metric: "gross_margin_pct" })) as { causes: { cause: string }[]; not_offered?: string };
    expect(causes.causes.map((c) => c.cause)).not.toContain("supplier_change");
    expect(causes.not_offered).toMatch(/remember-fact/);
    expect(await h.testCause({ ...HERO, cause: "supplier_change" })).toEqual({ error: expect.stringMatching(/call remember-fact first/) });
  });

  it("a remembered supplier fact adds supplier_change, tested exactly as the original Analyst on DuckDB tests it", async () => {
    const { h, kv } = testDeps();
    const r = (await h.rememberFact({ businessId: "Atelier-Noir", fact: "We changed supplier in March 2025" })) as { stored: boolean; fact: { id: string; cause: string; params: Record<string, string>; effect: string } };
    expect(r).toMatchObject({ stored: true, fact: { cause: "supplier_change", params: { from: "2025-03" } } });
    expect(r.fact.effect).toMatch(/supplier_change will be tested .*2025-03/);
    expect([...kv.data.keys()]).toEqual(["facts:atelier-noir"]);

    const causes = (await h.listCauses({ businessId: "atelier-noir", metric: "gross_margin_pct" })) as { causes: { cause: string; owner_fact?: { text: string } }[]; not_offered?: string };
    expect(causes.causes.find((c) => c.cause === "supplier_change")?.owner_fact?.text).toBe("We changed supplier in March 2025");
    expect(causes.not_offered).toBeUndefined();

    const t = (await h.testCause({ ...HERO, cause: "supplier_change" })) as { verdict: string; rule: string; numbers: Record<string, number | null>; proposed_by: string; owner_fact_params: Record<string, string>; evidence: { id: string }[] };
    expect(t.proposed_by).toBe("Memory");
    expect(t.owner_fact_params).toEqual({ from: "2025-03" });

    const frame: Frame = { business_id: "atelier-noir", metric: "gross_margin_pct", period: "2025-H1", baseline: "2024-H1", geo: "BE", question: "q" };
    const orig = await new OriginalAnalyst({ frame, data: new SnapshotDuckdb(), budget: { sql: 200 } }).test({
      id: "hyp-1",
      cause_type: "supplier_change",
      title: "Supplier change",
      mechanism: 'Owner said: "We changed supplier in March 2025"',
      proposed_by: "Memory",
      params: { from: "2025-03" },
    });
    expect({ verdict: t.verdict, rule: t.rule, numbers: t.numbers, ids: t.evidence.map((e) => e.id) }).toEqual({ verdict: orig.verdict, rule: orig.rule, numbers: orig.numbers, ids: orig.evidence_ids });
    expect(t.rule).toMatch(/unit-cost step after 2025-03/);
  }, 60_000);

  it("investigate includes the fact's cause and reports the fact it used; the other verdicts do not change", async () => {
    const { h } = testDeps();
    const before = (await h.investigate(HERO)) as { causes: { cause: string; verdict: string; numbers: object }[] };
    await h.rememberFact({ businessId: "atelier-noir", fact: "We changed supplier in March 2025" });
    const after = (await h.investigate(HERO)) as { owner_facts_used: { text: string; cause: string }[]; causes: { cause: string; verdict: string; numbers: object; proposed_by: string }[]; summary: Record<string, string[]> };
    expect(after.owner_facts_used).toEqual([expect.objectContaining({ text: "We changed supplier in March 2025", cause: "supplier_change" })]);
    const sup = after.causes.find((c) => c.cause === "supplier_change")!;
    expect(sup.proposed_by).toBe("Memory");
    // The memory demo: the supplier change joins cocoa as a supported cause; the rest of the answer is unchanged.
    expect(after.summary).toEqual({ supported: ["input_cost_cocoa", "supplier_change"], offsets: ["own_price_change"], ruled_out: ["energy_cost", "easter_shift"], inconclusive: [] });
    for (const c of before.causes) expect(after.causes.find((x) => x.cause === c.cause)).toMatchObject({ verdict: c.verdict, numbers: c.numbers });
  }, 60_000);

  it("a supplier fact without a month is stored but the test stays inconclusive", async () => {
    const { h } = testDeps();
    const r = (await h.rememberFact({ businessId: "atelier-noir", fact: "We changed our couverture supplier" })) as { fact: { effect: string } };
    expect(r.fact.effect).toMatch(/inconclusive until the fact names the month/);
    expect(await h.testCause({ ...HERO, cause: "supplier_change" })).toMatchObject({ verdict: "inconclusive", rule: "no valid change month in the owner's fact" });
  });

  it("a fact that names no testable cause is kept as a note and changes no investigation", async () => {
    const { h } = testDeps();
    const r = (await h.rememberFact({ businessId: "atelier-noir", fact: "We renovated the shop in June 2024" })) as { fact: { cause: null; effect: string } };
    expect(r.fact).toMatchObject({ cause: null, effect: expect.stringMatching(/kept as a note/) });
    const causes = (await h.listCauses({ businessId: "atelier-noir", metric: "gross_margin_pct" })) as { causes: { cause: string }[] };
    expect(causes.causes.map((c) => c.cause)).not.toContain("supplier_change");
  });

  it("list-facts and forget-fact; forgetting removes supplier_change again", async () => {
    const { h } = testDeps();
    const r = (await h.rememberFact({ businessId: "atelier-noir", fact: "We changed supplier in March 2025" })) as { fact: { id: string } };
    const again = (await h.rememberFact({ businessId: "atelier-noir", fact: "We changed supplier in March 2025" })) as { stored: boolean; already_known: boolean };
    expect(again).toMatchObject({ stored: false, already_known: true });
    expect(await h.listFacts({ businessId: "atelier-noir" })).toMatchObject({ facts: [{ id: r.fact.id, cause: "supplier_change" }] });
    expect(await h.listFacts({ businessId: "cafe-sablon" })).toEqual({ business_id: "cafe-sablon", facts: [] });
    expect(await h.forgetFact({ businessId: "atelier-noir", factId: r.fact.id })).toEqual({ business_id: "atelier-noir", forgotten: r.fact.id });
    expect(await h.listFacts({ businessId: "atelier-noir" })).toMatchObject({ facts: [] });
    expect(await h.testCause({ ...HERO, cause: "supplier_change" })).toEqual({ error: expect.stringMatching(/not in the catalogue/) });
  });

  it("returns clear errors for bad fact inputs", async () => {
    const { h } = testDeps();
    expect(await h.rememberFact({ businessId: "nobody", fact: "x" })).toEqual({ error: expect.stringMatching(/unknown businessId/) });
    expect(await h.rememberFact({ businessId: "atelier-noir" })).toEqual({ error: "fact is required" });
    expect(await h.forgetFact({ businessId: "atelier-noir", factId: "../etc" })).toEqual({ error: expect.stringMatching(/is not a fact id/) });
    expect(await h.forgetFact({ businessId: "atelier-noir", factId: "fact-0123456789" })).toEqual({ error: expect.stringMatching(/no fact fact-0123456789/) });
    expect(await h.rememberFact({ businessId: "confluence-42", fact: "We changed supplier in March 2025" })).toEqual({ error: expect.stringMatching(/call load-figures/) });
  });

  it("facts work for the owner's own figures loaded from Confluence", async () => {
    const { h } = testDeps({ "42": { title: "Atelier books", storage: storageTableFor("atelier-noir") } });
    await h.loadFigures({ page: "42", nace: "G47.24" });
    await h.rememberFact({ businessId: "confluence-42", fact: "We changed supplier in March 2025" });
    const own = (await h.testCause({ ...HERO, businessId: "confluence-42", cause: "supplier_change" })) as { verdict: string; numbers: object };
    const { h: h2 } = testDeps();
    await h2.rememberFact({ businessId: "atelier-noir", fact: "We changed supplier in March 2025" });
    const sample = (await h2.testCause({ ...HERO, cause: "supplier_change" })) as { verdict: string; numbers: object };
    expect(own).toMatchObject({ verdict: sample.verdict, numbers: sample.numbers });
  }, 60_000);
});
