# Codegeist 2026 submission checklist: Causeway for Rovo

Deadline: **22 Dec 2026, 12:00 PM PT** (21:00 Brussels). Internal target: 19 Dec (STATUS.md).

Status values: **done** (in the repo now) · **owner step** (needs the owner's account, login or decision) ·
**open** (work still to do, no owner login needed).

"Source" says where the rule comes from. Where this draft is not sure of a rule, it says
**verify on codegeist.devpost.com/rules**. The rules were not re-read for this draft, so read them once in full
before submitting.

## Rules and requirements

| # | Requirement | Source | Status | Notes |
|---|---|---|---|---|
| 1 | The app is built on Atlassian Forge | Hackathon theme; verify on codegeist.devpost.com/rules | done | `forge/manifest.yml`, `nodejs22.x` runtime. |
| 2 | Entry type: Rovo agent | Task brief | done | `rovo:agent` module `causeway-agent` with ten actions. |
| 3 | Category (Software Teams / Business Teams / Specialized Industries) | verify on codegeist.devpost.com/rules | owner step | Recommended: **Business Teams** (reason at the top of DEVPOST.md). Check the category names and whether a Rovo agent enters a category or its own track. |
| 4 | Project started or substantially built during the submission period; rules on existing projects | verify on codegeist.devpost.com/rules | owner step | Causeway's core started in the Open Agent Hackathon 2026; the Forge app (`forge/`) was built from 1 Dec 2026. DEVPOST.md says this openly. Check whether the rules allow reuse of earlier code and how it must be declared. |
| 5 | App runs on a real Atlassian site | Implied by the installation link | owner step | Not run on Forge yet. OWNER_STEPS.md steps 0–4b (Node ≥ 22.23.4, Forge CLI, `forge login`, developer site with Rovo, register, deploy, install). |
| 6 | **Installation link** for judges | OWNER_STEPS.md step 5; verify on codegeist.devpost.com/rules | owner step | Production deploy, turn on distribution in the developer console, copy the link into DEVPOST.md. Check whether judges also need a test site or test account. |
| 7 | Marketplace listing | OWNER_STEPS.md step 5; verify on codegeist.devpost.com/rules | owner step | Not required to enter, as far as this draft knows. Needed only for the Marketplace bonus (row 8). Needs a partner profile for Rui Codex. |
| 8 | **Single-bonus rule:** one bonus prize per submission (Best Rovo app vs Best Marketplace app) | OWNER_STEPS.md step 5 (TUM #30 notes); verify on codegeist.devpost.com/rules | owner step | Owner choice. Recommendation: **Best Rovo app**: the app is a Rovo agent and needs no listing; a Marketplace listing adds a review process that may not finish by 22 Dec. Check the exact bonus names and whether the choice is made on the form. |
| 9 | Public code repository | OWNER_STEPS.md step 5 says not required (TUM #30 notes); verify on codegeist.devpost.com/rules | owner step | The Forge commits are local only. Pushing them to `RuiCodex-dev/open-agent-causeway`, or anywhere, is an owner decision. Licence is Apache-2.0 if published. |
| 10 | **Demo video under 5 minutes**, public (YouTube or similar) | Task brief; OWNER_STEPS.md step 5; verify on codegeist.devpost.com/rules for host and visibility (public vs unlisted) | open + owner step | Script ready: VIDEO_SCRIPT.md (target 4:40). Recording shots 4–8 needs the live site. Show the video to the owner before upload. |
| 11 | Video shows the app working on Atlassian | verify on codegeist.devpost.com/rules | owner step | Shots 4–8 are on the live site. |
| 12 | Project text on Devpost | Devpost form | done (draft) | DEVPOST.md. Owner approves; fill in the video and installation links. |
| 13 | Text and video in English | verify on codegeist.devpost.com/rules | done (draft) | Both drafts are in English. |
| 14 | Third-party data and licences declared | verify on codegeist.devpost.com/rules | done (draft) | DEVPOST.md says: sample books are synthetic; driver series are Eurostat data (re-use with attribution). |
| 15 | Team members and eligibility (country, age, employer) | verify on codegeist.devpost.com/rules | owner step | Devpost account and team list are the owner's. |
| 16 | Devpost registration for the hackathon | Devpost | owner step | Register before submitting, if not done yet. |
| 17 | Submit before the deadline | Devpost | owner step | 22 Dec 2026, 12:00 PM PT. Devpost lets you edit until the deadline; verify on codegeist.devpost.com/rules. |
| 18 | Judges can test without our data | verify on codegeist.devpost.com/rules | done in code | The app ships eight synthetic sample businesses, so the hero question needs no data from the judges. Not yet tried on a live install. |

## Work items before submitting

| Item | Status | Notes |
|---|---|---|
| Forge app source, ten actions, prompt | done | `forge/`. |
| Tests | done | `npx vitest run`: 164 passed (12 files), of which 90 in `forge/test`. Re-run before submitting. |
| Owner facts on Forge Storage (`remember-fact`, `list-facts`, `forget-fact`) | done in code | Not yet seen on a live site. |
| Figures from a Confluence page table (`load-figures`) | done in code | Not yet seen on a live site; user-consent flow for `asUser()` not yet seen. |
| `forge lint` (action description length limits) | owner step | Needs the Forge CLI (OWNER_STEPS.md). |
| First live run of the hero question; fix payload shape or output size if needed | owner step, then open | After `forge deploy`. |
| Confluence demo page with Atelier Noir's monthly figures | open | The test builds this table from the snapshot (90 months). No script in the repo prints it for pasting yet; a small export, or copying the rows by hand, is needed for video shot 7. |
| Production deploy and installation link | owner step | OWNER_STEPS.md step 5. |
| Video recorded, checked under 5:00, owner approved, uploaded | owner step | VIDEO_SCRIPT.md. |
| DEVPOST.md approved; links filled in; "not yet run on a live site" line updated | owner step | |
| Bonus choice (Rovo vs Marketplace) | owner step | Row 8. |
| Push the Forge commits / make a repo public | owner step | Row 9. |


## Rule check note (lane 35, 2026-12-04T00:21Z)

Read codegeist.devpost.com/rules over HTTP. The page text served at that URL still shows the 2024 dates (Submission Period 15 Oct - 10 Dec 2024), so re-read the 2026 rules page before submitting. Its "New & Existing" clause: "Projects must be either newly created by the Entrant, not yet published prior to The Hackathon Submission Period, or, if the Project existed prior to the Hackathon Submission Period, must have been updated or rebuilt in the Forge platform after the start of the Hackathon Submission Period and must have a Forge manifest file and include at least one Forge module." Causeway's Forge app was built from 1 Dec 2026 with a manifest and Rovo modules, so row 4 is met under that clause if the 2026 text is the same. The video must be "less than five (5) minutes".
