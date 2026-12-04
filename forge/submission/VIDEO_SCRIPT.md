# Causeway for Rovo: demo video script

Target length **4:40** (the limit is under 5 minutes; keep a 20-second margin). About 450 words of voice-over, read
at a calm pace. English, plain, no music under the voice.

**What to expect on screen.** Rovo writes its own wording, so the exact sentences will differ from take to take.
The numbers and verdicts do not: they come from the actions. The tests pin these for the hero question (Atelier
Noir, gross margin, 2025-H1 against 2024-H1): change **−10.14 pp**, beyond seasonal noise; **cocoa-driven input
costs supported**; **own price change an offset**; **energy costs and Easter timing ruled out**. If the live answer
shows other verdicts, stop and check before recording. Do not say a number in the voice-over that is not on screen.

## Shot list

| # | Time | On screen | Voice-over |
|---|---|---|---|
| 1 | 0:00–0:12 | Title card: "Causeway for Rovo. Why did this number change, with evidence." Small line: "Atlassian Codegeist 2026 · Rovo agent". | "This is Causeway, a Rovo agent that explains why a business number changed, and shows the evidence." |
| 2 | 0:12–0:35 | Simple slide: a margin line chart dropping, with a chat bubble "Probably energy costs?" crossed out. | "When a small shop's margin falls, a chat model will give a confident reason. It may be wrong, and its numbers may be made up. An accountant can't send that to a client." |
| 3 | 0:35–1:00 | Slide: "Rovo proposes, code decides." Left: Rovo (frame the question, pick causes, write). Right: Forge actions (measure, test, verdict, verify). | "So Causeway splits the work. Rovo frames the question and writes the answer. Forge actions do everything else: they measure the change, test each cause against the books and Eurostat statistics, and a fixed rule table decides each verdict. Every statistic and every verdict is computed in code, not by the model." |
| 4 | 1:00–1:45 | **Live site.** Rovo chat, Causeway agent selected. Click the starter "Why did Atelier Noir's gross margin fall in the first half of 2025?". Show the action calls (investigate, verify-answer) and the answer. Zoom on the headline and the ruled-out causes. | "Here is the question. Causeway calls investigate, which tests every cause in the catalogue for this shop. The margin fell ten point one four points, beyond its normal seasonal noise. Cocoa-driven input costs are supported. The shop's own price rise pushed the other way, so it is an offset. Energy costs and Easter timing are ruled out, each with a reason. And before showing this, Rovo sent the draft to verify-answer: here is the call." |
| 5 | 1:45–2:00 | **Live site.** Expand one cause's evidence in the action output (or `forge logs` in a terminal): the SQL, the result hash and the evidence id. | "Every claim carries an evidence id: the query that ran and a hash of its result. Anyone can re-run it." |
| 6 | 2:00–2:40 | **Live site.** Type: "We changed supplier in March 2025." Show the remember-fact call and its reply (cause supplier_change, from 2025-03). Ask the hero question again. Show supplier_change supported next to cocoa. Then "What do you remember?" (list-facts) and "Forget it." (forget-fact). | "The owner knows things the books don't. Here the owner says they changed supplier in March. Causeway stores this in Forge Storage. Code, not the model, turns the sentence into a cause and a start month. Ask again, and the supplier change is now tested: supported, next to cocoa. The other verdicts don't change. The owner can list what Causeway remembers, and make it forget." |
| 7 | 2:40–3:35 | **Live site.** A Confluence page with the table Month / Revenue / Units / Transactions / COGS. First version has one cell `12,5`. In Rovo: "Load my figures from this page" + page URL + NACE G47.24. Show the problem list with the row number. Fix the cell on the page, ask again: loaded as `confluence-<page id>`. Ask the hero question for this business; same verdicts. | "Real owners keep their figures in Confluence. load-figures reads the page as the user, so it only sees pages they can see. It checks every cell. A decimal comma is ambiguous, so it refuses it and says which row, and it loads nothing. Fix the cell, load again, and the table becomes a business Causeway can investigate. Same question, same verdicts as the sample books." |
| 8 | 3:35–4:15 | **Live site.** Click the starter "Check my draft explanation before I send it to the accountant." Paste: "Gross margin fell by 10.14 pp in the first half of 2025. Energy costs explain 4.8 pp of the fall. Tourism also dropped sharply." Show verify-answer: first sentence verified, the other two struck with reasons. | "Last, the check. Here is a draft with two mistakes. verify-answer keeps the first sentence, because ten point one four is in the evidence. It strikes four point eight, because no test produced that number, and it strikes tourism, because tourism was never tested." |
| 9 | 4:15–4:30 | Terminal (local, no site): `npx vitest run forge/test` ending in "90 passed". | "All of this is tested without an Atlassian account: ninety Forge tests, including parity with the original agent on DuckDB." |
| 10 | 4:30–4:40 | End card: "Causeway for Rovo. Rovo proposes, code decides." Small print: "Sample books are synthetic. Driver series: Eurostat." | "Causeway. Rovo proposes, code decides." |

## Which shots need the owner's live Atlassian site

| Shot | Needs live site? | What must be ready |
|---|---|---|
| 1, 2, 3, 10 | No | Slides only. |
| 4, 5 | **Yes** | App deployed and installed (OWNER_STEPS.md step 4), Rovo on, Causeway agent visible. |
| 6 | **Yes** | Build-2 deploy and `forge install --upgrade` (step 4b), user consent given once. End the shot with forget-fact, so shot 8 runs on the same state as the tests. |
| 7 | **Yes** | A Confluence page with Atelier Noir's monthly figures. The test (`forge/test/figures.test.ts`) uses all 90 months of the sample. There is no script in the repo yet that prints this table for pasting; see CHECKLIST.md. Use the NACE code G47.24, or cocoa will not be tested. |
| 8 | **Yes** | Same as shot 4. |
| 9 | No | Local repo with `npm install` done. |

## Recording notes

- Record each live shot as a separate take; cut the waiting time while actions run.
- Do not show the API token, the e-mail address, or other pages and spaces on the site.
- Shot 4: if Rovo does not call verify-answer on its own in that take, record again; the prompt tells it to, but
  this is not yet confirmed on a live site.
- Before upload, check the final length is under 5:00 and show the video to the owner (STATUS.md).
