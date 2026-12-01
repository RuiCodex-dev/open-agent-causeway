// Forge-side stand-in for src/orchestrator/trace.ts: the copied agents only use the Trace type. Forge functions
// keep no trace files; each action returns its evidence ids, SQL and result hashes instead.
export interface Trace {
  log(agent: string, action: string, data?: Record<string, unknown>): unknown;
}
