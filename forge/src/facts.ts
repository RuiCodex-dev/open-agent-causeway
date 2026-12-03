// Owner facts (the original agent's memory demo) on Forge Storage.
// The owner tells Rovo a fact ("we changed supplier in March 2025"). Code, not the model, maps it to a testable
// cause and its start month with the original agent's interpretFact; later investigations add that cause as a
// "Memory" hypothesis exactly like the original Hypothesiser does (supplier_change is only in the catalogue when
// such a fact exists).
import { createHash } from "node:crypto";
import { CAUSES } from "./engine/agents/catalogue";
import type { CauseType, Hypothesis } from "./engine/agents/types";
import { InputError } from "./errors";
import { KEYS, type KeyValueStore } from "./storage";

export interface OwnerFact {
  id: string;
  text: string;
  cause_type: CauseType | null;
  params: Record<string, string>;
  created: string;
}

// ---- BEGIN copy of src/meterless/memory.ts (interpretFact). forge/test/facts.test.ts fails if it drifts. ----
const MONTHS: Record<string, string> = {
  january: "01", february: "02", march: "03", april: "04", may: "05", june: "06",
  july: "07", august: "08", september: "09", october: "10", november: "11", december: "12",
};

/** Deterministic mapping from an owner's sentence to a testable cause and its start month. */
export function interpretFact(text: string): { cause_type: CauseType | null; params: Record<string, string> } {
  const t = text.toLowerCase();
  const params: Record<string, string> = {};
  const m = /\b(january|february|march|april|may|june|july|august|september|october|november|december)\s+(\d{4})\b/.exec(t) ?? /\b(\d{4})-(\d{2})\b/.exec(t);
  if (m) params.from = m[1]!.length === 4 ? `${m[1]}-${m[2]}` : `${m[2]}-${MONTHS[m[1]!]}`;
  let cause: CauseType | null = null;
  if (/supplier|vendor|couverture|wholesaler/.test(t)) cause = "supplier_change";
  else if (/price|prices|pricing/.test(t)) cause = "own_price_change";
  return { cause_type: cause, params };
}
// ---- END copy ----

export const MAX_FACTS_PER_BUSINESS = 50;
export const MAX_FACT_LENGTH = 500;

/** Owner facts per business, kept as one list per key (strictly consistent reads on Forge KVS). */
export class FactStore {
  constructor(private kv: KeyValueStore) {}

  /** Facts in the order they were confirmed (oldest first), as the original memory returns them. */
  async list(businessId: string): Promise<OwnerFact[]> {
    return (await this.kv.get<OwnerFact[]>(KEYS.facts(businessId))) ?? [];
  }

  /** Stores a fact. The same sentence twice is one fact (the id is a hash of the business and the text). */
  async add(businessId: string, text: string, now: Date = new Date()): Promise<{ fact: OwnerFact; created: boolean }> {
    const clean = text.replace(/\s+/g, " ").trim();
    if (clean === "") throw new InputError("fact is required");
    if (clean.length > MAX_FACT_LENGTH) throw new InputError(`fact is longer than ${MAX_FACT_LENGTH} characters`);
    const id = "fact-" + createHash("sha256").update(`${businessId}\n${clean.toLowerCase()}`).digest("hex").slice(0, 10);
    const facts = await this.list(businessId);
    const existing = facts.find((f) => f.id === id);
    if (existing) return { fact: existing, created: false };
    if (facts.length >= MAX_FACTS_PER_BUSINESS) throw new InputError(`this business already has ${MAX_FACTS_PER_BUSINESS} facts; forget one first`);
    const { cause_type, params } = interpretFact(clean);
    const fact: OwnerFact = { id, text: clean, cause_type, params, created: now.toISOString() };
    await this.kv.set(KEYS.facts(businessId), [...facts, fact]);
    return { fact, created: true };
  }

  /** The owner retracts a fact. Returns false if there was no such fact. */
  async forget(businessId: string, factId: string): Promise<boolean> {
    const facts = await this.list(businessId);
    const keep = facts.filter((f) => f.id !== factId);
    if (keep.length === facts.length) return false;
    if (keep.length === 0) await this.kv.delete(KEYS.facts(businessId));
    else await this.kv.set(KEYS.facts(businessId), keep);
    return true;
  }
}

/**
 * The hypothesis for a catalogue cause, as the original Hypothesiser builds it offline: a cause linked to an owner
 * fact is proposed by "Memory" and carries the fact's parameters (the start month). A cause that exists only because
 * of the fact (supplier_change) takes the owner's sentence as its mechanism; a catalogue cause keeps its own. The
 * first fact for a cause wins, as in the original (`facts.find`).
 */
export function hypothesisFor(id: string, cause: CauseType, facts: OwnerFact[]): Hypothesis {
  const fact = facts.find((f) => f.cause_type === cause);
  const def = CAUSES[cause];
  if (!fact) return { id, cause_type: cause, title: def.title, mechanism: def.mechanism, proposed_by: "Hypothesiser" };
  const mechanism = def.needs_fact ? `Owner said: "${fact.text}"` : def.mechanism;
  return { id, cause_type: cause, title: def.title, mechanism, proposed_by: "Memory", params: fact.params };
}

/** Facts in the shape the catalogue's applicableCauses expects. */
export function factCauses(facts: OwnerFact[]): { cause_type: string }[] {
  return facts.filter((f) => f.cause_type).map((f) => ({ cause_type: f.cause_type! }));
}
