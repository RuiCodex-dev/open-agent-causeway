// Forge-side stand-in for src/adapters/zetaris.ts: only the data-adapter types the copied Analyst and Verifier
// import. Forge functions do not call Zetaris; evidence comes from the in-memory engine (./memory).
export interface QueryResult {
  columns: string[];
  rows: unknown[][];
  engine: "zetaris" | "duckdb-snapshot" | "forge-memory";
  elapsed_ms: number;
}

export interface DataAdapter {
  readonly engine: QueryResult["engine"];
  query(sql: string, opts?: { limit?: number; signal?: AbortSignal }): Promise<QueryResult>;
}
