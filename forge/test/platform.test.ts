// The Forge side of the interfaces (platform.ts), with @forge/api and @forge/kvs mocked: no network, no Forge runtime.
import { beforeEach, describe, expect, it, vi } from "vitest";

const store = new Map<string, unknown>();
const requestConfluence = vi.fn();

vi.mock("@forge/kvs", () => ({
  kvs: {
    get: vi.fn(async (k: string) => store.get(k)),
    set: vi.fn(async (k: string, v: unknown) => void store.set(k, v)),
    delete: vi.fn(async (k: string) => void store.delete(k)),
  },
}));
vi.mock("@forge/api", () => ({
  asUser: vi.fn(() => ({ requestConfluence })),
  // route`...` escapes the interpolated values; the mock records the resulting path.
  route: (strings: TemplateStringsArray, ...values: unknown[]) => strings.reduce((a, s, i) => a + s + (i < values.length ? encodeURIComponent(String(values[i])) : ""), ""),
}));

const { forgeConfluencePages, forgeKeyValueStore } = await import("../src/platform");
const { FactStore } = await import("../src/facts");

const response = (status: number, body: unknown) => ({ status, ok: status >= 200 && status < 300, json: async () => body });

beforeEach(() => {
  store.clear();
  requestConfluence.mockReset();
});

describe("Forge Key-Value Store adapter", () => {
  it("stores owner facts through @forge/kvs get/set/delete", async () => {
    const facts = new FactStore(forgeKeyValueStore);
    const { fact } = await facts.add("atelier-noir", "We changed supplier in March 2025");
    expect(store.get("facts:atelier-noir")).toEqual([fact]);
    expect(await facts.forget("atelier-noir", fact.id)).toBe(true);
    expect(store.has("facts:atelier-noir")).toBe(false);
  });
});

describe("Confluence pages through requestConfluence", () => {
  it("calls the v2 page endpoint with body-format=storage and returns the storage body", async () => {
    requestConfluence.mockResolvedValue(response(200, { id: "123", title: "Figures", version: { number: 7 }, body: { storage: { value: "<table></table>", representation: "storage" } } }));
    expect(await forgeConfluencePages.getPage("123")).toEqual({ id: "123", title: "Figures", version: 7, storage: "<table></table>" });
    expect(requestConfluence).toHaveBeenCalledWith("/wiki/api/v2/pages/123?body-format=storage", { headers: { Accept: "application/json" } });
  });

  it("turns 404/403/401 into errors the agent can explain, and refuses bad ids before any request", async () => {
    requestConfluence.mockResolvedValueOnce(response(404, {}));
    await expect(forgeConfluencePages.getPage("9")).rejects.toThrow(/not found, or you do not have permission/);
    requestConfluence.mockResolvedValueOnce(response(403, {}));
    await expect(forgeConfluencePages.getPage("9")).rejects.toThrow(/do not have permission/);
    requestConfluence.mockResolvedValueOnce(response(401, {}));
    await expect(forgeConfluencePages.getPage("9")).rejects.toThrow(/allow the app access/);
    requestConfluence.mockResolvedValueOnce(response(500, {}));
    await expect(forgeConfluencePages.getPage("9")).rejects.toThrow(/HTTP 500/);
    requestConfluence.mockResolvedValueOnce(response(200, { id: "9", title: "x" }));
    await expect(forgeConfluencePages.getPage("9")).rejects.toThrow(/no storage body/);
    await expect(forgeConfluencePages.getPage("9/../../users")).rejects.toThrow(/not a page id/);
    expect(requestConfluence).toHaveBeenCalledTimes(5);
  });
});
