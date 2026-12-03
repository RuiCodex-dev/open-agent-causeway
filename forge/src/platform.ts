// The Forge platform side of the Deps interfaces: the Key-Value Store (@forge/kvs, scope storage:app) and the
// Confluence REST API v2 as the calling user (@forge/api requestConfluence, scope read:page:confluence).
// Only index.ts imports this file; tests inject in-memory implementations instead.
import { asUser, route } from "@forge/api";
import { kvs } from "@forge/kvs";
import type { Deps } from "./causeway";
import { InputError } from "./errors";
import type { ConfluencePage, ConfluencePages } from "./figures";
import type { KeyValueStore } from "./storage";

export const forgeKeyValueStore: KeyValueStore = {
  get: <T>(key: string) => kvs.get<T>(key),
  set: <T>(key: string, value: T) => kvs.set<T>(key, value),
  delete: (key: string) => kvs.delete(key),
};

/** Largest page body read (the figures table of a few years is a few tens of kilobytes). */
const MAX_BODY_CHARS = 2_000_000;

export const forgeConfluencePages: ConfluencePages = {
  async getPage(pageId: string): Promise<ConfluencePage> {
    if (!/^\d{1,20}$/.test(pageId)) throw new InputError(`"${pageId}" is not a page id`);
    // As the user: the app reads only pages the person asking can see.
    const res = await asUser().requestConfluence(route`/wiki/api/v2/pages/${pageId}?body-format=storage`, { headers: { Accept: "application/json" } });
    if (res.status === 404 || res.status === 403) throw new InputError(`page ${pageId} was not found, or you do not have permission to view it`);
    if (res.status === 401) throw new InputError("Causeway is not allowed to read Confluence for you yet; allow the app access when Rovo asks, then try again");
    if (!res.ok) throw new Error(`Confluence returned HTTP ${res.status} for page ${pageId}`);
    const body = (await res.json()) as { id?: string; title?: string; version?: { number?: number }; body?: { storage?: { value?: string } } };
    const storage = body.body?.storage?.value;
    if (typeof storage !== "string") throw new Error(`Confluence returned no storage body for page ${pageId}`);
    if (storage.length > MAX_BODY_CHARS) throw new InputError(`page ${pageId} is too large to read (over ${MAX_BODY_CHARS} characters)`);
    return { id: String(body.id ?? pageId), title: String(body.title ?? ""), version: typeof body.version?.number === "number" ? body.version.number : null, storage };
  },
};

export const forgeDeps: Deps = { kv: forgeKeyValueStore, confluence: forgeConfluencePages };
