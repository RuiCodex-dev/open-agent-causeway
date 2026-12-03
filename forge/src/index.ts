// Forge function handlers for the Rovo actions declared in manifest.yml, wired to the Forge platform
// (Key-Value Store and Confluence). The handler logic lives in handlers.ts; tests build it over in-memory fakes.
import { makeHandlers } from "./handlers";
import { forgeDeps } from "./platform";

export { inputsOf } from "./handlers";

const h = makeHandlers(forgeDeps);

export const listBusinesses = h.listBusinesses;
export const listCauses = h.listCauses;
export const measureChange = h.measureChange;
export const testCause = h.testCause;
export const investigate = h.investigate;
export const verifyAnswer = h.verifyAnswer;
export const rememberFact = h.rememberFact;
export const listFacts = h.listFacts;
export const forgetFact = h.forgetFact;
export const loadFigures = h.loadFigures;
