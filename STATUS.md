# STATUS: Causeway

## Atlassian Codegeist 2026 (TUM #30): Causeway rebuilt as a Forge / Rovo agent

Owner approval: 13 Nov 2026, "Evet, ≤ 16 sa" (at most 16 hours). Submission window ends **22 Dec 2026 12:00 PT
(21:00 Brussels)**; internal target 19 Dec. Video and submission are shown to the owner first.

### Hours

| Session | Date (UTC) | Hours | Work |
|---|---|---|---|
| Build 1 | 2026-12-01 08:41-08:55 | 0.25 | Forge app scaffold in `forge/`: manifest (rovo:agent + 6 actions + 6 functions), engine sync from `src/`, in-memory SQL engine, Rovo prompt, 42 tests, owner steps |
| **Total** | | **0.25 of 16** | |

### State after build 1

- `forge/` is a complete Forge app source: `manifest.yml`, `src/index.ts`, `src/causeway.ts`, `prompts/agent-prompt.md`,
  generated `src/engine/` (the original agent's deterministic core), `src/data/snapshot.json`.
- Tests: `npx vitest run` = 116 passed (74 original + 42 Forge). The Forge Analyst matches the original Analyst on
  DuckDB exactly (verdicts, rules, numbers, evidence ids) on four investigations; every SQL template gives the same
  result hash in memory as in DuckDB.
- Not yet run on Atlassian: needs the owner steps in `forge/OWNER_STEPS.md` (Node >= 22.23.4 for Forge CLI 16,
  `forge login`, developer site with Rovo, `forge register`, `forge deploy`, `forge install`).
- Commits are local only. No remote was added and nothing was pushed.

### Next (build 2, 3 Dec)

1. After the owner steps: `forge lint`, deploy to development, run the hero question in Rovo, fix what the real runtime
   shows (payload shape, output size).
2. Owner facts through Forge Storage (enables `supplier_change`, the memory demo of the original).
3. Read the owner's monthly figures from a Confluence page table (an Atlassian-native data source).
4. Then: production deploy, installation link, Marketplace listing (bonus), video under 5 minutes, Devpost text.
