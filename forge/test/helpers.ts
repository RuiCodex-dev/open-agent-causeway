// Test dependencies: in-memory storage and a fake Confluence that serves storage-format fixtures. No network.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Deps } from "../src/causeway";
import { InputError } from "../src/errors";
import type { ConfluencePage } from "../src/figures";
import { makeHandlers } from "../src/handlers";
import { MemoryKeyValueStore } from "../src/storage";
import snapshot from "../src/data/snapshot.json";

export const fixture = (name: string): string => readFileSync(join(__dirname, "fixtures", name), "utf8");

/** Pages by id: storage body and title. Unknown ids behave like Confluence's 404 (an InputError). */
export function fakeConfluence(pages: Record<string, { title: string; storage: string }>) {
  const calls: string[] = [];
  return {
    calls,
    async getPage(id: string): Promise<ConfluencePage> {
      calls.push(id);
      const p = pages[id];
      if (!p) throw new InputError(`page ${id} was not found, or you do not have permission to view it`);
      return { id, title: p.title, version: 3, storage: p.storage };
    },
  };
}

export function testDeps(pages: Record<string, { title: string; storage: string }> = {}) {
  const kv = new MemoryKeyValueStore();
  const confluence = fakeConfluence(pages);
  const deps: Deps = { kv, confluence, now: () => new Date("2026-12-03T09:00:00Z") };
  return { deps, kv, confluence, h: makeHandlers(deps) };
}

/** A storage-format page whose figures table holds one bundled business's ledger, months in a shuffled order. */
export function storageTableFor(businessId: string): string {
  const t = (snapshot as unknown as { tables: Record<string, { columns: string[]; rows: unknown[][] }> }).tables.business_period!;
  const c = (n: string) => t.columns.indexOf(n);
  const rows = t.rows.filter((r) => r[c("business_id")] === businessId);
  const shuffled = [...rows.filter((_, i) => i % 2 === 1), ...rows.filter((_, i) => i % 2 === 0)];
  const cell = (v: unknown) => `<td><p>${String(v)}</p></td>`;
  return [
    "<p>Our books</p>",
    '<table data-layout="default"><tbody>',
    "<tr><th><p><strong>Month</strong></p></th><th><p><strong>Revenue</strong></p></th><th><p><strong>Units</strong></p></th><th><p><strong>Transactions</strong></p></th><th><p><strong>COGS</strong></p></th></tr>",
    ...shuffled.map((r) => `<tr>${cell(r[c("period")])}${cell(r[c("revenue")])}${cell(r[c("units")])}${cell(r[c("transactions")])}${cell(r[c("cogs")])}</tr>`),
    "</tbody></table>",
  ].join("\n");
}
