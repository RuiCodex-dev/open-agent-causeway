<!--
Track: Rovo agent. Recommended category: Business Teams.
Why: Causeway's users are small-business owners and their accountants, and the question it answers ("why did my
margin fall?") is a finance and operations question, not a software-delivery one, so Software Teams does not fit.
Specialized Industries was considered: the sample books are Belgian retail and hospitality shops. But the agent is
not tied to one industry. The same actions run for a chocolatier, a café, a bike shop, a florist and a hair salon,
and for any business whose monthly figures sit in a Confluence table. Business Teams describes that best.
Check the category names and whether a Rovo agent can enter a category on codegeist.devpost.com/rules before
submitting.

Every claim below is backed by forge/README.md, forge/manifest.yml or a test in forge/test/. Placeholders in
[square brackets] must be filled in by the owner (video link, installation link). Do not add numbers that are not in
the tests.
-->

# Causeway for Rovo: why did this number change, with evidence

**Track:** Rovo agent · **Category:** Business Teams (see note at the top)

## Inspiration

Small-business owners see a number move (the gross margin is down, sales are flat) and want to know why. A chat
model will happily give a confident answer: "it is probably energy costs". That answer can be wrong, and its
numbers can be made up. An accountant cannot send that to a client.

Causeway started as an agent for the Open Agent Hackathon 2026 (track "The Agent That Can Explain Why"). Its rule
was: the model proposes, code decides. For Codegeist we rebuilt it as a Rovo agent on Atlassian Forge, so the
people who already keep their notes and figures in Confluence can ask it there.

## What it does

Causeway is a Rovo agent that explains why a business metric changed. It tests rival causes against the books and
Eurostat statistics, rules causes out with evidence, and checks every number in its answer before the user sees it.

**Every statistic and every verdict is computed in code, not by the LLM.** Rovo frames the question, picks causes
from a fixed catalogue and writes the answer. The Forge actions measure the change, run the statistical tests, apply
a fixed rule table that decides each verdict (supported, contradicted or inconclusive), and check the written answer
sentence by sentence. No model writes SQL, computes a number or issues a verdict.

The agent has ten actions:

- `list-businesses`, `list-causes`: what can be investigated, and which catalogue causes apply to this business and
  metric (eight causes, for example cocoa-driven input costs, energy costs, Easter timing, own price changes).
- `measure-change`: how much the metric moved and whether the move is beyond the metric's own seasonal noise.
- `test-cause`, `investigate`: the verdict for one cause or for all of them, the rule that fired, the statistics,
  and the evidence (the SQL that ran and a hash of its result).
- `verify-answer`: re-tests the causes, re-runs the cited queries, and strikes any sentence with an invented number,
  a cause that was never tested, a figure credited to the wrong cause, or a wrong use of "pp".
- `remember-fact`, `list-facts`, `forget-fact`: **owner facts in Forge Storage.** The owner says "We changed
  supplier in March 2025". Code (not the model) maps the sentence to the `supplier_change` cause and the start month
  2025-03, and stores it in the Forge Key-Value Store. From then on, investigations of that business also test the
  supplier change. A fact without a month is stored but stays inconclusive; a fact that names no testable cause is
  kept as a note.
- `load-figures`: **the owner's own monthly figures from a Confluence page table.** It reads the page as the user
  (`asUser()`, so only pages that person can see), finds the table with a Month column (Month, Revenue, Units,
  Transactions, COGS) and checks every cell. Decimal commas, ambiguous `1.234`, negative numbers, missing or repeated
  months, merged cells and nested tables are refused, not guessed. If anything is wrong it loads nothing and returns
  every problem with its row number. If the table is good, it becomes a business the other actions can use.

**The hero question:** "Why did Atelier Noir's gross margin fall in the first half of 2025?" The tests pin the
answer: the margin fell 10.14 pp; cocoa-driven input costs are supported; the shop's own price rise is an offset (it
pushed the other way); energy costs and Easter timing are ruled out. In a draft answer, "Energy costs explain 4.8 pp
of the fall" is struck (the number is not in the evidence), and "Tourism also dropped sharply" is struck (tourism was
never tested). After the owner says "We changed supplier in March 2025", the supplier change is supported next to
cocoa and the other verdicts do not change.

The sample books (eight Belgian small businesses, including two "null control" businesses where only noise moves)
are **synthetic** and labelled as such. The driver series are real Eurostat data. Figures loaded from Confluence are
the owner's own.

## How we built it

- **Forge app** (`forge/manifest.yml`): one `rovo:agent` module with a prompt, ten `action` modules and ten
  `function` modules on the `nodejs22.x` runtime. No egress. Two scopes: `storage:app` and `read:page:confluence`.
- **The deterministic core is reused, not rewritten.** `forge/src/engine/` is a generated copy of the original
  agent's statistics, SQL template compiler, Analyst, Verifier and cause catalogue. A test fails if a copy drifts
  from its source.
- **No DuckDB on Forge**, so we wrote a small in-memory engine that runs the same compiled SQL templates over a
  bundled snapshot (`forge/src/data/snapshot.json`). It refuses any SQL the compiler did not write.
- **Parity tests** prove the port: for every SQL template the in-memory result hash equals the DuckDB hash, and on
  four investigations (the chocolatier, the café, a bike shop and the null-control florist) the Forge version gives
  the same verdicts, rules, numbers and evidence ids as the original on DuckDB.
- **Forge Storage** (`@forge/kvs`) holds owner facts (one key per business) and loaded figures.
- **Confluence REST API v2** (`GET /wiki/api/v2/pages/{id}?body-format=storage` through
  `asUser().requestConfluence`) reads the figures page. The storage-format table parser has no HTML library.
- Storage and Confluence sit behind small interfaces with in-memory fakes, so all tests run without an Atlassian
  account or network: 90 Forge tests, 164 in the whole repository.

## Challenges we ran into

- **Forge functions cannot load DuckDB.** The original agent ran its SQL on DuckDB. We had to run the exact same
  queries in memory and prove, by result hash, that nothing changed.
- **Reading a human-made table safely.** Real Confluence tables have `&nbsp;`, euro signs, bold text, line breaks
  and merged cells. "1.234" can mean one thousand or one point two. We chose to refuse anything ambiguous and list
  the problem, instead of guessing a number that then drives a verdict.
- **Keeping the model away from the numbers.** The prompt says the model never computes a number, but a prompt is
  not a guarantee. `verify-answer` is the guarantee: it checks the draft against the evidence before it is shown.
- **Not yet run on a live Atlassian site.** The Rovo payload shape and the user-consent flow for `asUser()` are
  checked against the documentation and mocks only. [Owner: update this line after the live deploy.]

## Accomplishments that we're proud of

- The Forge version gives the same verdicts and numbers as the original agent, shown by parity tests, not by
  eyeballing.
- A wrong sentence cannot reach the user unnoticed: invented numbers, untested causes and misattributed figures are
  struck, with the reason.
- The owner's memory ("we changed supplier in March 2025") changes the investigation through a tested code path,
  not through the model's interpretation.
- A Confluence page holding Atelier Noir's books gives exactly the same investigation as the bundled sample.

## What we learned

- Rovo agents fit this "model proposes, code decides" design well: actions are typed tools, and the prompt can stay
  short because the actions carry the rules.
- Refusing bad input with a clear list of problems is more useful to an owner than a silent best guess.
- Interfaces with in-memory fakes let us test Forge Storage and Confluence logic fully before having a site.

## What's next for Causeway

- Run on a live site, fix what the real runtime shows (payload shape, output size), then production deploy.
- Reload figures when the Confluence page changes (today the loaded figures are a snapshot of the page).
- More causes in the catalogue and more Eurostat driver series, and more owner-fact types.
- A Marketplace listing, if the owner decides to publish.

## Built with

Atlassian Forge · Rovo agent (`rovo:agent`, `action`) · Forge Key-Value Store (`@forge/kvs`) · Confluence REST API
v2 (`@forge/api`) · TypeScript · Node.js 22 · Vitest · DuckDB (original agent and parity tests) · Eurostat data

## Links

- Demo video: [owner: YouTube link, under 5 minutes]
- Installation link: [owner: from the Forge developer console after the production deploy]
- Code: [owner decision: public repo link, or leave out; see CHECKLIST.md]
