// The owner's monthly figures from a Confluence page table: parsing, strict validation, loading, investigating.
import { describe, expect, it } from "vitest";
import { InputError } from "../src/errors";
import { columnOf, decodeEntities, figuresFromStorage, monthOf, numberOf, pageIdOf, parseTables } from "../src/figures";
import { fixture, storageTableFor, testDeps } from "./helpers";

const HERO = { metric: "gross_margin_pct", period: "2025-H1" };

/** The InputError a call throws (message and problems), for asserting on error paths. */
function errorOf(fn: () => unknown): { message: string; problems: string[] } {
  try {
    fn();
  } catch (e) {
    if (e instanceof InputError) return { message: e.message, problems: e.problems };
    throw e;
  }
  throw new Error("expected an InputError");
}

const table = (rows: string[][], head = ["Month", "Revenue", "Units", "Transactions", "COGS"]) =>
  `<table><tbody><tr>${head.map((h) => `<th><p>${h}</p></th>`).join("")}</tr>${rows.map((r) => `<tr>${r.map((c) => `<td><p>${c}</p></td>`).join("")}</tr>`).join("")}</tbody></table>`;

describe("page id or URL", () => {
  it.each([
    ["123456", "123456"],
    [" 98765 ", "98765"],
    ["https://acme.atlassian.net/wiki/spaces/FIN/pages/123456/Monthly+figures", "123456"],
    ["https://acme.atlassian.net/wiki/spaces/FIN/pages/123456", "123456"],
    ["https://acme.atlassian.net/wiki/spaces/FIN/pages/edit-v2/123456?draftShareId=x", "123456"],
    ["https://acme.atlassian.net/wiki/pages/viewpage.action?pageId=777&foo=1", "777"],
  ])("%s -> %s", (input, id) => {
    expect(pageIdOf(input)).toBe(id);
  });

  it("refuses short links, other URLs and empty input", () => {
    expect(() => pageIdOf("https://acme.atlassian.net/wiki/x/AbCd")).toThrow(/short links/);
    expect(() => pageIdOf("https://example.com/report")).toThrow(/not a Confluence page id/);
    expect(() => pageIdOf("")).toThrow(/page is required/);
    expect(() => pageIdOf(42)).toThrow(/page is required/);
  });
});

describe("storage-format parsing", () => {
  it("decodes named and numeric entities and keeps unknown ones visible", () => {
    expect(decodeEntities("a&amp;b &lt;c&gt; &euro;&#8364;&#x20AC; &nbsp;|&bogus;")).toBe("a&b <c> €€€  |&bogus;");
  });

  it("reads top-level tables, with nested tags, entities, comments, CDATA and line breaks inside cells", () => {
    const tables = parseTables(fixture("figures-entities.storage.html"));
    expect(tables).toHaveLength(1);
    expect(tables[0]).toEqual([
      ["Period", "Sales (€)", "Units sold", "Tickets", "Cost of goods sold (€)"],
      ["Mar 2025", "€ 38 471.21", "4,172", "2454", "14 386.94 €"],
      ["April 2025", "41250", "4300", "2510", "EUR 15400.5"],
    ]);
    expect(parseTables('<table><tr><td><ac:plain-text-body><![CDATA[a < b]]></ac:plain-text-body></td></tr></table>')).toEqual([[["a < b"]]]);
  });

  it("refuses merged cells and tables nested in a cell", () => {
    expect(() => parseTables('<table><tr><td colspan="2">x</td></tr></table>')).toThrow(/merged cells \(colspan=2\)/);
    expect(() => parseTables("<table><tr><td rowspan='3'>x</td></tr></table>")).toThrow(/rowspan=3/);
    expect(() => parseTables('<table><tr><td colspan="1">x</td></tr></table>')).not.toThrow();
    expect(() => parseTables("<table><tr><td><table><tr><td>x</td></tr></table></td></tr></table>")).toThrow(/nested inside a table cell/);
  });
});

describe("cells", () => {
  it("columns: header names, case and a trailing unit are accepted", () => {
    expect(["Month", "PERIOD", "Revenue (EUR)", "Units sold", "tickets", "Cost of sales [€]", "COGS"].map(columnOf)).toEqual(["month", "month", "revenue", "units", "transactions", "cogs", "cogs"]);
    expect(columnOf("Profit")).toBeNull();
  });

  it("months: 2025-03, March 2025 and Mar 2025; nothing else", () => {
    expect(["2025-03", "March 2025", "mar 2025", "Sept 2025", "Sep. 2025"].map(monthOf)).toEqual(["2025-03", "2025-03", "2025-03", null, "2025-09"]);
    expect(["2025-13", "2025-3", "03/2025", "1999-12", "Smarch 2025", ""].map(monthOf)).toEqual([null, null, null, null, null, null]);
  });

  it("numbers: plain, comma or space grouped, euro sign; European separators and negatives are refused", () => {
    expect(["38471.21", "38,471.21", "38 471.21", "€ 1,234.50", "15400.5 €", "EUR 7", "0"].map((s) => numberOf(s))).toEqual(
      [38471.21, 38471.21, 38471.21, 1234.5, 15400.5, 7, 0].map((value) => ({ value })),
    );
    expect(numberOf("38471,21")).toEqual({ problem: expect.stringMatching(/decimal comma/) });
    expect(numberOf("1.234,56")).toEqual({ problem: expect.stringMatching(/decimal comma/) });
    expect(numberOf("1.234")).toEqual({ problem: expect.stringMatching(/ambiguous/) });
    expect(numberOf("1.234.567")).toEqual({ problem: expect.stringMatching(/ambiguous/) });
    expect(numberOf("-150")).toEqual({ problem: expect.stringMatching(/negative/) });
    expect(numberOf("12k")).toEqual({ problem: expect.stringMatching(/not a number/) });
    expect(numberOf("")).toEqual({ problem: "is empty" });
    expect(numberOf("1,23,456")).toEqual({ problem: expect.stringMatching(/not a number/) });
  });
});

describe("figures table validation", () => {
  it("a good table: picks the table with a Month column, sorts the months and reports spacer rows", () => {
    const f = figuresFromStorage(fixture("figures-good.storage.html"));
    expect(f.rows).toEqual([
      { period: "2024-01", revenue: 38471.21, units: 4172, transactions: 2454, cogs: 14386.94 },
      { period: "2024-02", revenue: 41250, units: 4300, transactions: 2510, cogs: 15400.5 },
      { period: "2024-03", revenue: 52040.75, units: 5120, transactions: 3001, cogs: 19870 },
    ]);
    expect(f.empty_rows).toBe(1);
  });

  it("entities and nested tags inside cells give the right numbers", () => {
    expect(figuresFromStorage(fixture("figures-entities.storage.html")).rows).toEqual([
      { period: "2025-03", revenue: 38471.21, units: 4172, transactions: 2454, cogs: 14386.94 },
      { period: "2025-04", revenue: 41250, units: 4300, transactions: 2510, cogs: 15400.5 },
    ]);
  });

  it("bad cells: every problem is listed with its row, and nothing is loaded", () => {
    const e = errorOf(() => figuresFromStorage(fixture("figures-bad-cells.storage.html")));
    expect(e.message).toBe("the figures table has 9 problem(s); nothing was loaded");
    expect(e.problems).toEqual([
      'row 2 (2025-01): revenue "38471,21" uses a decimal comma; write it with a decimal point',
      'row 3 (2025-02): revenue "abc" is not a number',
      'row 3 (2025-02): units "41.5" must be a whole number',
      'row 3 (2025-02): cogs "-150" is negative',
      'row 4: month "Smarch 2025" is not a month; write 2025-03 or March 2025',
      "row 4: transactions is empty",
      "row 5 (2025-02): duplicate month, also in row 3",
      'row 5 (2025-02): revenue "1.234" is ambiguous (is the dot a thousands separator?); write it without thousands dots, or with two decimals',
      "row 6: 4 cells, the header has 5",
    ]);
  });

  it("missing, extra and repeated columns are header errors", () => {
    const e = errorOf(() => figuresFromStorage(table([["2025-01", "1", "1", "1"]], ["Month", "Revenue", "Revenue", "Profit"])));
    expect(e.message).toBe("the figures table header is not valid");
    expect(e.problems).toEqual([
      'extra column "Profit" (allowed: month, revenue, units, transactions, cogs)',
      "column revenue appears 2 times",
      'missing column units (header "units" or "units sold")',
      'missing column transactions (header "transactions" or "tickets" or "receipts")',
      'missing column cogs (header "cogs" or "cost of goods sold" or "cost of sales" or "cost")',
    ]);
  });

  it("missing months between rows are an error, not a silent gap", () => {
    const e = errorOf(() => figuresFromStorage(table([["2025-01", "1", "1", "1", "1"], ["2025-04", "1", "1", "1", "1"], ["2025-05", "1", "1", "1", "1"]])));
    expect(e.problems).toEqual(["months 2025-02 to 2025-03 are missing; the months must be consecutive"]);
  });

  it("no table, no figures table, two figures tables and a header without rows are errors", () => {
    expect(() => figuresFromStorage("<p>No table here</p>")).toThrow(/the page has no table/);
    expect(() => figuresFromStorage(table([["a", "b"]], ["Supplier", "Since"]))).toThrow(/none of the 1 table\(s\) on the page has a Month column/);
    expect(() => figuresFromStorage(table([["2025-01", "1", "1", "1", "1"]]) + table([["2025-02", "1", "1", "1", "1"]]))).toThrow(/2 tables with a Month column/);
    expect(errorOf(() => figuresFromStorage(table([]))).problems).toEqual(["the table has a header but no monthly rows"]);
  });
});

describe("load-figures and investigations on the owner's figures", () => {
  it("loads a page, lists it as a business and returns { error, problems } for a bad page", async () => {
    const { h, confluence, kv } = testDeps({
      "1001": { title: "Chez Test figures", storage: fixture("figures-good.storage.html") },
      "1002": { title: "Broken", storage: fixture("figures-bad-cells.storage.html") },
    });
    const r = await h.loadFigures({ page: "https://acme.atlassian.net/wiki/spaces/FIN/pages/1001/Chez+Test", nace: "g47.24" });
    expect(r).toMatchObject({
      business_id: "confluence-1001",
      name: "Chez Test figures",
      nace: "G47.24",
      months: 3,
      first: "2024-01",
      last: "2024-03",
      empty_rows_ignored: 1,
      source: { kind: "confluence-page", page_id: "1001", title: "Chez Test figures", version: 3, loaded_at: "2026-12-03T09:00:00.000Z" },
    });
    expect(confluence.calls).toEqual(["1001"]);
    expect([...kv.data.keys()].sort()).toEqual(["dataset:confluence-1001", "datasets"]);

    const list = (await h.listBusinesses()) as { businesses: { business_id: string; synthetic: boolean; months: number }[] };
    expect(list.businesses).toHaveLength(9);
    expect(list.businesses.at(-1)).toMatchObject({ business_id: "confluence-1001", synthetic: false, months: 3 });

    const bad = (await h.loadFigures({ page: "1002" })) as { error: string; problems: string[] };
    expect(bad.error).toMatch(/9 problem\(s\); nothing was loaded/);
    expect(bad.problems).toHaveLength(9);
    expect(kv.data.has("dataset:confluence-1002")).toBe(false);

    expect(await h.loadFigures({ page: "555" })).toEqual({ error: expect.stringMatching(/page 555 was not found/) });
    expect(await h.loadFigures({ page: "1001", nace: "chocolate" })).toEqual({ error: expect.stringMatching(/not a NACE code/) });
    expect(await h.measureChange({ ...HERO, businessId: "confluence-9" })).toEqual({ error: expect.stringMatching(/call load-figures/) });
  });

  it("refuses a period the owner's table does not cover", async () => {
    const { h } = testDeps({ "1001": { title: "Chez Test", storage: fixture("figures-good.storage.html") } });
    await h.loadFigures({ page: "1001" });
    expect(await h.measureChange({ businessId: "confluence-1001", metric: "revenue", period: "2024-Q1" })).toEqual({
      error: "the figures on page 1001 cover 2024-01 to 2024-03; 2023-01 is outside them",
    });
  });

  it("a page holding Atelier Noir's books gives the same investigation as the bundled sample", async () => {
    const { h } = testDeps({ "2002": { title: "Atelier books", storage: storageTableFor("atelier-noir") } });
    expect(await h.loadFigures({ page: "2002", nace: "G47.24" })).toMatchObject({ business_id: "confluence-2002", months: 90 });
    const sample = (await h.investigate({ ...HERO, businessId: "atelier-noir" })) as Inv;
    const own = (await h.investigate({ ...HERO, businessId: "confluence-2002" })) as Inv;
    expect(own.outcome.data_source).toMatchObject({ kind: "confluence-page", page_id: "2002", synthetic: false });
    expect(own.outcome.change).toBe(sample.outcome.change);
    expect(own.outcome.seasonal_z).toBe(sample.outcome.seasonal_z);
    expect(own.summary).toEqual({ supported: ["input_cost_cocoa"], offsets: ["own_price_change"], ruled_out: ["energy_cost", "easter_shift"], inconclusive: [] });
    expect(own.causes.map((c) => [c.cause, c.verdict, c.rule, c.numbers])).toEqual(sample.causes.map((c) => [c.cause, c.verdict, c.rule, c.numbers]));

    const v = (await h.verifyAnswer({ ...HERO, businessId: "confluence-2002", answer: "Gross margin fell by 10.14 pp in the first half of 2025. Energy costs explain 4.8 pp of the fall." })) as { sentences: { verified: boolean }[]; requery_failures: number };
    expect(v.sentences.map((s) => s.verified)).toEqual([true, false]);
    expect(v.requery_failures).toBe(0);
  }, 60_000);

  it("without a NACE code only the causes for every sector apply", async () => {
    const { h } = testDeps({ "2002": { title: "Atelier books", storage: storageTableFor("atelier-noir") } });
    const r = (await h.loadFigures({ page: "2002" })) as { note: string[] };
    expect(r.note.join(" ")).toMatch(/Without a NACE code/);
    const causes = (await h.listCauses({ businessId: "confluence-2002", metric: "gross_margin_pct" })) as { causes: { cause: string }[] };
    expect(causes.causes.map((c) => c.cause).sort()).toEqual(["energy_cost", "own_price_change"]);
  });
});

interface Inv {
  outcome: { change: number; seasonal_z: number; data_source: object };
  summary: Record<string, string[]>;
  causes: { cause: string; verdict: string; rule: string; numbers: object }[];
}
