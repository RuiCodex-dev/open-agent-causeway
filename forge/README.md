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
| `action` | `remember-fact` | Stores a fact the owner states ("we changed supplier in March 2025"); code maps it to a cause and start month |
| `action` | `list-facts` | The owner facts stored for a business, with ids, cause and start month |
| `action` | `forget-fact` | Deletes one owner fact when the owner retracts it |
| `action` | `load-figures` | Reads the owner's monthly figures from a Confluence page table, validates every cell, stores them as business `confluence-<page id>` |

Ten `function` modules (`src/index.ts`) back the actions. Runtime `nodejs22.x`. No egress.

### Scopes (`permissions.scopes`)

| Scope | Why |
|---|---|
| `storage:app` | Forge Key-Value Store (`@forge/kvs`): owner facts (`facts:<business_id>`) and loaded figures (`dataset:<business_id>`, index `datasets`) |
| `read:page:confluence` | `GET /wiki/api/v2/pages/{id}?body-format=storage` through `requestConfluence`, **as the user** (`asUser()`), so the app reads only pages the person asking can see. The v2 API accepts only granular scopes. |

Adding scopes needs `forge deploy` and then `forge install --upgrade` on the site; users are asked once to allow
access (see `OWNER_STEPS.md`).

## Owner facts (memory, Forge Storage)

The original agent's memory demo. The owner tells Rovo a fact, for example *"We changed supplier in March 2025"*.
`remember-fact` stores the sentence and maps it **in code** to a cause and start month with the original agent's
`interpretFact` (`src/facts.ts`, a guarded copy of `src/meterless/memory.ts`; `test/facts.test.ts` fails if the text
drifts). `supplier_change` exists in the catalogue only when such a fact exists (`needs_fact`), so from then on
`list-causes`, `test-cause`, `investigate` and `verify-answer` include it for that business, built as a `Memory`
hypothesis exactly as the original Hypothesiser builds it (start month in `params.from`).

On the hero question, *"We changed supplier in March 2025"* makes `supplier_change` **supported** next to cocoa
(unit-cost step after 2025-03 not explained by cocoa prices); the other verdicts do not change. With the original
demo sentence (May 2025) the step is 6.64 % at z = 11.36, the same numbers as the original agent on DuckDB.
A fact without a month is stored, but the test stays inconclusive until the month is given; a fact that names no
testable cause is kept as a note. Facts are per business, one KVS key each (KVS `get` is strictly consistent,
`query` is not), deduplicated by text, at most 50 per business.

## The owner's figures from a Confluence page

`load-figures` takes a page id or URL (and optionally a NACE code and a name), fetches the page in storage format
and reads the one table whose first row has a Month column:

| Month | Revenue | Units | Transactions | COGS |
|---|---|---|---|---|
| 2025-01 | 38471.21 | 4172 | 2454 | 14386.94 |

- Headers are case-insensitive, a trailing unit is ignored (`Revenue (EUR)`), and a few names are accepted
  (`Period`, `Sales`/`Turnover`, `Units sold`, `Tickets`/`Receipts`, `Cost of goods sold`/`Cost of sales`/`Cost`).
- Months: `2025-03`, `March 2025` or `Mar 2025`; consecutive, no duplicates.
- Numbers: `38471.21`, `38,471.21`, `38 471.21`, with or without `€`/`EUR`. A decimal comma (`38471,21`) and a dot as
  thousands separator (`1.234`) are **refused, not guessed**; negatives are refused; units and transactions must be
  whole numbers.
- Missing or extra columns, merged cells, a table nested in a cell, several figures tables, bad cells, duplicate or
  missing months: the action loads **nothing** and returns `{ error, problems: [...] }` with every problem and its row.
- Entities (`&nbsp;`, `&euro;`, `&#8364;`) and tags inside cells (`<strong>`, `<span>`, `<br/>`, macros) are handled.

The figures are stored as business `confluence-<page id>` and run on the same in-memory engine and the same SQL
templates as the bundled sample books: a page holding Atelier Noir's ledger gives the same verdicts, rules and
numbers as the sample (`test/figures.test.ts`). Periods outside the table are refused. Without a NACE code only the
causes valid for every sector apply.

## Code layout

| File | Role |
|---|---|
| `src/index.ts` | Forge handlers, wired to the platform |
| `src/handlers.ts` | Handlers over injected dependencies (`{ error, problems? }` on bad input) |
| `src/causeway.ts` | The actions: workspace per call (sample or owner figures, plus owner facts), Analyst, Verifier |
| `src/facts.ts` | Owner facts: `interpretFact` (copy), `FactStore`, Memory hypotheses |
| `src/figures.ts` | Page id/URL, storage-format table parser, strict validation, `DatasetStore` |
| `src/storage.ts` | `KeyValueStore` interface and the in-memory implementation |
| `src/platform.ts` | Forge implementations: `@forge/kvs`, `@forge/api` `asUser().requestConfluence` |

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

Tests use in-memory storage, storage-format fixtures (`test/fixtures/`) and mocks of `@forge/api` / `@forge/kvs`:
no network, no Forge runtime. `cd forge && npm install` once, so the typecheck finds the Forge packages. From the
repository root:

```bash
npx vitest run forge/test         # 90 tests: sync drift, engine parity, actions, facts, figures, platform adapters, manifest
npx tsc -p forge/tsconfig.json    # typecheck of the Forge app
```

## Deploy

Needs an Atlassian account and the Forge CLI: see `OWNER_STEPS.md`.

## Not in this version

- Not yet run on a real Forge runtime (owner steps); the Rovo payload shape and the user-consent flow for
  `asUser()` are verified only against the documentation and mocks.
- Loaded figures are a snapshot of the page: after editing the page, call `load-figures` again.
