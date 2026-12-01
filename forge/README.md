# Causeway for Rovo (Atlassian Forge app)

Causeway rebuilt on Atlassian Forge for Codegeist 2026: a **Rovo agent** that explains why a business metric changed.
It tests rival causes against the books and Eurostat statistics, and checks every number in its answer before the
user sees it.

**Principle: Rovo proposes, code decides.** Rovo frames the question, picks causes from the catalogue and writes the
answer. The Forge actions compute every statistic, apply the fixed rule table that decides each verdict, and verify the
written answer sentence by sentence. No model writes SQL, computes a number or issues a verdict.

## Modules (`manifest.yml`)

| Module | Key | What it does |
|---|---|---|
| `rovo:agent` | `causeway-agent` | The agent; prompt in `prompts/agent-prompt.md` |
| `action` | `list-businesses` | Businesses, sectors, months covered, metrics |
| `action` | `list-causes` | Catalogue causes valid for a business and metric (mechanism, Eurostat driver, lag window) |
| `action` | `measure-change` | Size of the change and whether it is beyond the metric's seasonal noise |
| `action` | `test-cause` | Verdict for one cause (supported / contradicted / inconclusive), the rule that fired, statistics, evidence with SQL and result hash |
| `action` | `investigate` | Measure plus every catalogue cause in one call |
| `action` | `verify-answer` | Re-tests the causes, re-executes the cited queries, strikes any sentence with an invented number, an untested cause, a figure credited to the wrong cause, or a wrong "pp" |

Six `function` modules (`src/index.ts`) back the actions. Runtime `nodejs22.x`. The app has **no egress, no storage
and no product scopes** in this version.

## How the original agent's code runs here

- `src/engine/` is a **generated copy** of the original agent's deterministic core (`src/stats`, `src/tests/compiler.ts`,
  `src/agents/analyst.ts`, `verifier.ts`, `catalogue.ts`, `types.ts`, `resultHash.ts`), produced by
  `node scripts/forge-sync-engine.mjs`. The only changes are extensionless imports and one declared type patch
  (`forge-memory` engine). A test fails if a copy drifts from its source.
- Forge functions cannot load DuckDB, so `src/engine/adapters/memory.ts` executes the **same compiled SQL templates**
  over `src/data/snapshot.json` (exported from the Zetaris snapshot by `npx tsx scripts/forge-export-data.ts`). It
  refuses any SQL the compiler did not write.
- `forge/test/parity.test.ts` proves the port: for every SQL template the in-memory result hash equals the DuckDB
  hash, and on four investigations (hero, café, bike shop, null-control florist) the Forge Analyst returns the same
  verdicts, rules, numbers and evidence ids as the original Analyst on DuckDB.

Data: business ledgers are **synthetic** (labelled); driver series are Eurostat data (re-use with attribution).

## Tests (no Atlassian account needed)

From the repository root:

```bash
npx vitest run forge/test         # 42 tests: sync drift, engine parity, actions, manifest wiring
npx tsc -p forge/tsconfig.json    # typecheck of the Forge app
```

## Deploy

Needs an Atlassian account and the Forge CLI: see `OWNER_STEPS.md`.

## Not in this version (planned)

- Owner facts (memory) through Forge Storage, which unlocks the `supplier_change` cause.
- Reading the owner's own monthly figures from a Confluence page table instead of the bundled demo ledgers.
