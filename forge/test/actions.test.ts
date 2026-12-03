// The Rovo actions as Forge calls them, on the bundled snapshot. The handlers run over in-memory storage and a fake
// Confluence (test/helpers.ts); the Forge packages are mocked, so no test touches the network or a Forge runtime.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import * as index from "../src/index";
import { defaultBaseline, sentences } from "../src/causeway";
import { inputsOf } from "../src/handlers";
import { testDeps } from "./helpers";

vi.mock("@forge/kvs", () => ({ kvs: { get: vi.fn(), set: vi.fn(), delete: vi.fn() } }));
vi.mock("@forge/api", () => ({ asUser: vi.fn(), route: vi.fn() }));

const { h } = testDeps();

const HERO = { businessId: "atelier-noir", metric: "gross_margin_pct", period: "2025-H1" };

describe("inputs and validation", () => {
  it("reads inputs from the payload and from a nested inputs object", () => {
    expect(inputsOf({ businessId: "a", context: {} })).toMatchObject({ businessId: "a" });
    expect(index.inputsOf({ inputs: { businessId: "b" } })).toMatchObject({ businessId: "b" });
    expect(inputsOf(undefined)).toEqual({});
  });

  it("derives the baseline one year earlier", () => {
    expect(defaultBaseline("2025-H1")).toBe("2024-H1");
    expect(defaultBaseline("2025-01..2025-06")).toBe("2024-01..2024-06");
    expect(defaultBaseline("2023")).toBe("2022");
    expect(defaultBaseline("2025-03")).toBe("2024-03");
  });

  it("returns { error } for bad inputs instead of throwing", async () => {
    expect(await h.measureChange({ ...HERO, businessId: "nobody" })).toEqual({ error: expect.stringMatching(/unknown businessId/) });
    expect(await h.measureChange({ ...HERO, metric: "profit" })).toEqual({ error: expect.stringMatching(/unknown metric/) });
    expect(await h.measureChange({ ...HERO, period: "last spring" })).toEqual({ error: expect.stringMatching(/is not a period/) });
    expect(await h.measureChange({ ...HERO, baseline: "2024" })).toEqual({ error: expect.stringMatching(/as many months/) });
    expect(await h.testCause({ ...HERO, cause: "tourism_demand" })).toEqual({ error: expect.stringMatching(/not in the catalogue/) });
    expect(await h.verifyAnswer({ ...HERO })).toEqual({ error: "answer is required" });
  });
});

describe("list-businesses and list-causes", () => {
  it("lists the eight snapshot businesses, labelled synthetic, when no figures are loaded", async () => {
    const r = (await h.listBusinesses()) as Exclude<Awaited<ReturnType<typeof h.listBusinesses>>, { error: string }>;
    expect(r.businesses).toHaveLength(8);
    expect(r.businesses.every((b) => b.synthetic === true && b.months > 0)).toBe(true);
    expect(r.note).toMatch(/SYNTHETIC/);
  });

  it("offers only the catalogue causes that apply to the business and metric", async () => {
    const r = (await h.listCauses({ businessId: "atelier-noir", metric: "gross_margin_pct" })) as { causes: { cause: string }[] };
    expect(r.causes.map((c) => c.cause).sort()).toEqual(["easter_shift", "energy_cost", "input_cost_cocoa", "own_price_change"]);
  });
});

describe("investigate (the hero case from the original agent)", () => {
  it("finds cocoa supported, own price an offset, energy and Easter ruled out", async () => {
    const r = (await h.investigate(HERO)) as { outcome: { change: number; moved_beyond_noise: boolean }; summary: Record<string, string[]>; causes: { evidence: object[] }[] };
    expect(r.outcome.change).toBeCloseTo(-10.142, 3);
    expect(r.outcome.moved_beyond_noise).toBe(true);
    expect(r.summary).toEqual({ supported: ["input_cost_cocoa"], offsets: ["own_price_change"], ruled_out: ["energy_cost", "easter_shift"], inconclusive: [] });
    expect(r.causes.every((c) => c.evidence.every((e) => !("sql" in e)))).toBe(true);
  });

  it("supports no external cause for the null-control florist", async () => {
    const r = (await h.investigate({ businessId: "fleur-leuven", metric: "revenue", period: "2025-H1" })) as { summary: { supported: string[] } };
    expect(r.summary.supported.filter((c) => c !== "own_price_change")).toEqual([]);
  });

  it("returns stable evidence ids (content hashes) across calls", async () => {
    const a = (await h.testCause({ ...HERO, cause: "input_cost_cocoa" })) as { evidence: { id: string; sql: string }[] };
    const b = (await h.testCause({ ...HERO, cause: "input_cost_cocoa" })) as { evidence: { id: string }[] };
    expect(a.evidence.map((e) => e.id)).toEqual(b.evidence.map((e) => e.id));
    expect(a.evidence[0]!.sql).toMatch(/^SELECT /);
  });
});

describe("verify-answer", () => {
  it("splits a draft into sentences and bullets", () => {
    expect(sentences("One. Two?\n- Three\n\n* Four")).toEqual(["One.", "Two?", "Three", "Four"]);
  });

  it("keeps true sentences and strikes invented numbers, untested causes and misattributed figures", async () => {
    const answer = [
      "Gross margin fell by 10.14 pp in the first half of 2025.",
      "Cocoa prices rose 10.72% and explain a 12.16 pp cost effect.",
      "Energy costs explain 4.8 pp of the fall.",
      "Tourism also dropped sharply.",
      "Our own price rise added 12.16 pp back.",
    ].join(" ");
    const r = (await h.verifyAnswer({ ...HERO, answer })) as { sentences: { text: string; verified: boolean; reason: string | null }[]; struck: number; requery_failures: number };
    const v = Object.fromEntries(r.sentences.map((s) => [s.text.split(" ")[0], s]));
    expect(v["Gross"]!.verified).toBe(true);
    expect(v["Cocoa"]!.verified).toBe(true);
    expect(v["Energy"]).toMatchObject({ verified: false, reason: expect.stringMatching(/4\.8/) });
    expect(v["Tourism"]).toMatchObject({ verified: false, reason: expect.stringMatching(/never tested/) });
    expect(v["Our"]).toMatchObject({ verified: false, reason: expect.stringMatching(/credited to own_price_change/) });
    expect(r.struck).toBe(3);
    expect(r.requery_failures).toBe(0);
  });

  it("only treats the listed causes as tested", async () => {
    const r = (await h.verifyAnswer({ ...HERO, causes: "input_cost_cocoa", answer: "Easter had nothing to do with it." })) as { sentences: { verified: boolean; reason: string | null }[] };
    expect(r.sentences[0]).toMatchObject({ verified: false, reason: expect.stringMatching(/easter_shift/) });
  });
});

describe("manifest", () => {
  const manifest = readFileSync(join(__dirname, "..", "manifest.yml"), "utf8");
  const handlers = [...manifest.matchAll(/handler: index\.(\w+)/g)].map((m) => m[1]!);
  const [agentPart, rest] = manifest.replace(/\r\n/g, "\n").split("\n  action:\n") as [string, string];
  const actionPart = rest.split("\n  function:\n")[0]!;
  const agentActions = [...(agentPart + "\n").match(/actions:\n((?:\s+- [\w-]+\n)+)/)![1]!.matchAll(/- ([\w-]+)/g)].map((m) => m[1]!);
  const actionKeys = [...actionPart.matchAll(/- key: ([\w-]+)/g)].map((m) => m[1]!);

  it("every handler named in the manifest is exported by src/index.ts", () => {
    expect(handlers.length).toBe(10);
    for (const name of handlers) expect(typeof (index as Record<string, unknown>)[name], name).toBe("function");
  });

  it("the agent lists exactly the declared actions", () => {
    expect(actionKeys).toHaveLength(10);
    expect(agentActions.sort()).toEqual(actionKeys.sort());
  });

  it("declares the storage and Confluence scopes the new actions need", () => {
    const permissions = manifest.replace(/\r\n/g, "\n").split("\npermissions:\n")[1]!.split("\napp:\n")[0]!;
    const scopes = [...permissions.matchAll(/^\s+- ([\w:]+)$/gm)].map((m) => m[1]);
    expect(scopes.sort()).toEqual(["read:page:confluence", "storage:app"]);
  });

  it("the prompt resource exists", () => {
    expect(manifest).toMatch(/prompt: resource:causeway-prompts;agent-prompt\.md/);
    expect(readFileSync(join(__dirname, "..", "prompts", "agent-prompt.md"), "utf8")).toMatch(/verify-answer/);
  });
});
