// The Rovo action handlers, built over injected dependencies (Forge KVS and Confluence in index.ts, in-memory
// fakes in tests). Rovo passes the action inputs as properties of the payload (plus a `context` object). Every
// handler returns a JSON-serialisable object; a bad input returns { error, problems? } so the agent can correct
// itself instead of failing.
import * as causeway from "./causeway";
import { InputError } from "./errors";

export type Payload = Record<string, unknown> | undefined | null;

/** Action inputs, read from the payload. Tolerates a nested `inputs` object as well. */
export function inputsOf(payload: Payload): Record<string, unknown> {
  if (!payload || typeof payload !== "object") return {};
  const nested = payload.inputs;
  return nested && typeof nested === "object" ? { ...payload, ...(nested as Record<string, unknown>) } : payload;
}

async function respond<T>(fn: () => T | Promise<T>): Promise<T | { error: string; problems?: string[] }> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof InputError) return e.problems.length ? { error: e.message, problems: e.problems } : { error: e.message };
    console.error("causeway action failed", (e as Error).message);
    return { error: "internal error while computing the evidence; nothing was decided" };
  }
}

export function makeHandlers(deps: causeway.Deps) {
  const action =
    <I, R>(fn: (input: I, deps: causeway.Deps) => Promise<R>) =>
    async (payload: Payload) =>
      respond(() => fn(inputsOf(payload) as I, deps));
  return {
    listBusinesses: async () => respond(() => causeway.listBusinesses(deps)),
    listCauses: action(causeway.listCauses),
    measureChange: action(causeway.measureChange),
    testCause: action(causeway.testCause),
    investigate: action(causeway.investigate),
    verifyAnswer: action(causeway.verifyAnswer),
    rememberFact: action(causeway.rememberFact),
    listFacts: action(causeway.listFacts),
    forgetFact: action(causeway.forgetFact),
    loadFigures: action(causeway.loadFigures),
  };
}
