# STATUS: Causeway

## Atlassian Codegeist 2026 (TUM #30): Causeway rebuilt as a Forge / Rovo agent

Owner approval: 13 Nov 2026, "Evet, ≤ 16 sa" (at most 16 hours). Submission window ends **22 Dec 2026 12:00 PT
(21:00 Brussels)**; internal target 19 Dec. Video and submission are shown to the owner first.

### Hours

| Session | Date (UTC) | Hours | Work |
|---|---|---|---|
| Build 1 | 2026-12-01 08:41-08:55 | 0.25 | Forge app scaffold in `forge/`: manifest (rovo:agent + 6 actions + 6 functions), engine sync from `src/`, in-memory SQL engine, Rovo prompt, 42 tests, owner steps |
| Build 2 | 2026-12-03 08:45-09:05 | 0.35 | Owner facts on Forge Storage (supplier_change memory demo), owner's monthly figures from a Confluence page table, 48 new tests |
| **Total** | | **0.6 of 16** | |

### State after build 1

- `forge/` is a complete Forge app source: `manifest.yml`, `src/index.ts`, `src/causeway.ts`, `prompts/agent-prompt.md`,
  generated `src/engine/` (the original agent's deterministic core), `src/data/snapshot.json`.
- Tests: `npx vitest run` = 116 passed (74 original + 42 Forge). The Forge Analyst matches the original Analyst on
  DuckDB exactly (verdicts, rules, numbers, evidence ids) on four investigations; every SQL template gives the same
  result hash in memory as in DuckDB.
- Not yet run on Atlassian: needs the owner steps in `forge/OWNER_STEPS.md` (Node >= 22.23.4 for Forge CLI 16,
  `forge login`, developer site with Rovo, `forge register`, `forge deploy`, `forge install`).
- Commits are local only. No remote was added and nothing was pushed.

### Build 2 (3 Dec): done, local code only

- **Owner facts (Forge Storage).** New actions `remember-fact`, `list-facts`, `forget-fact`. The fact is mapped to a
  cause and start month in code by the original `interpretFact` (guarded copy in `forge/src/facts.ts`; a test fails
  if it drifts from `src/meterless/memory.ts`). `supplier_change` then appears in list-causes / test-cause /
  investigate / verify-answer as a Memory hypothesis, as in the original. Hero question + "We changed supplier in
  March 2025": supplier_change **supported** next to cocoa, other verdicts unchanged; the Forge result equals the
  original Analyst on DuckDB (verdict, rule, numbers, evidence ids).
- **Owner's figures from Confluence.** New action `load-figures` (page id or URL, optional NACE code and name):
  fetches `/wiki/api/v2/pages/{id}?body-format=storage` as the user, parses the table without an HTML library,
  validates strictly (missing/extra/repeated columns, bad or negative numbers, decimal commas, ambiguous `1.234`,
  duplicate or missing months, merged cells, nested tables: all listed with row numbers, nothing loaded) and stores
  the dataset as business `confluence-<page id>`. A page holding Atelier Noir's ledger gives the same verdicts and
  numbers as the bundled sample.
- Storage and Confluence sit behind interfaces (`KeyValueStore`, `ConfluencePages`) with in-memory fakes; the Forge
  implementations (`forge/src/platform.ts`) use `@forge/kvs` and `@forge/api` `asUser().requestConfluence`.
  Manifest: 10 actions/functions, scopes `storage:app` and `read:page:confluence`. Prompt updated.
- Tests: `npx vitest run` = 164 passed (116 before + 48). `npx tsc -p forge/tsconfig.json --noEmit`: 0 errors before,
  0 after. No network in tests (`@forge/*` mocked or injected).
- Needs the owner: `cd forge && npm install`, then `forge lint`, `forge deploy`, `forge install --upgrade` (new scopes)
  and the two demos in `forge/OWNER_STEPS.md` step 4b. Not verified on a real Forge runtime yet: the Rovo payload
  shape, action-description length limits (`forge lint`), and the user-consent flow for `asUser()`.

### Next (the build-2 list; items 2 and 3 done in code above)

1. After the owner steps: `forge lint`, deploy to development, run the hero question in Rovo, fix what the real runtime
   shows (payload shape, output size).
2. Owner facts through Forge Storage (enables `supplier_change`, the memory demo of the original).
3. Read the owner's monthly figures from a Confluence page table (an Atlassian-native data source).
4. Then: production deploy, installation link, Marketplace listing (bonus), video under 5 minutes, Devpost text.
