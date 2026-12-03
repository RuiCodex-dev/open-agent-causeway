// Storage behind a small interface. Forge runs it on the Key-Value Store (@forge/kvs, see platform.ts); tests use the
// in-memory implementation. Only get / set / delete are used: Forge KVS `get` is strictly consistent, while
// `query` is eventually consistent, so lists are kept in one key per business instead of being queried by prefix.

export interface KeyValueStore {
  get<T>(key: string): Promise<T | undefined>;
  set<T>(key: string, value: T): Promise<void>;
  delete(key: string): Promise<void>;
}

/** In-memory store for tests and local runs. Values are copied through JSON, as Forge KVS serialises them. */
export class MemoryKeyValueStore implements KeyValueStore {
  readonly data = new Map<string, string>();

  async get<T>(key: string): Promise<T | undefined> {
    const v = this.data.get(key);
    return v === undefined ? undefined : (JSON.parse(v) as T);
  }

  async set<T>(key: string, value: T): Promise<void> {
    if (value === null || value === undefined) throw new Error("Forge KVS cannot store null or undefined");
    this.data.set(key, JSON.stringify(value));
  }

  async delete(key: string): Promise<void> {
    this.data.delete(key);
  }
}

/** Storage keys. Business ids are [a-z0-9-], which Forge KVS accepts in keys. */
export const KEYS = {
  facts: (businessId: string) => `facts:${businessId}`,
  dataset: (businessId: string) => `dataset:${businessId}`,
  datasets: "datasets",
} as const;
