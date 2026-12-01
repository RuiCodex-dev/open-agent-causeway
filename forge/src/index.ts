// Forge function handlers for the Rovo actions declared in manifest.yml.
// Rovo passes the action inputs as properties of the payload (plus a `context` object). Every handler returns a
// JSON-serialisable object; a bad input returns { error } so the agent can correct itself instead of failing.
import * as causeway from "./causeway";

type Payload = Record<string, unknown> | undefined | null;

/** Action inputs, read from the payload. Tolerates a nested `inputs` object as well. */
export function inputsOf(payload: Payload): Record<string, unknown> {
  if (!payload || typeof payload !== "object") return {};
  const nested = payload.inputs;
  return nested && typeof nested === "object" ? { ...payload, ...(nested as Record<string, unknown>) } : payload;
}

async function respond<T>(fn: () => T | Promise<T>): Promise<T | { error: string }> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof causeway.InputError) return { error: e.message };
    console.error("causeway action failed", (e as Error).message);
    return { error: "internal error while computing the evidence; nothing was decided" };
  }
}

export const listBusinesses = async () => respond(() => causeway.listBusinesses());

export const listCauses = async (payload: Payload) => respond(() => causeway.listCauses(inputsOf(payload)));

export const measureChange = async (payload: Payload) => respond(() => causeway.measureChange(inputsOf(payload)));

export const testCause = async (payload: Payload) => respond(() => causeway.testCause(inputsOf(payload)));

export const investigate = async (payload: Payload) => respond(() => causeway.investigate(inputsOf(payload)));

export const verifyAnswer = async (payload: Payload) => respond(() => causeway.verifyAnswer(inputsOf(payload)));
