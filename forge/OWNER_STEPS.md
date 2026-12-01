# Owner steps: Causeway on Forge (Codegeist 2026, TUM #30)

Claude does not log in, create accounts or type tokens. Each step below needs the owner. Commands run in
`C:\Users\Admin\Desktop\Software\Hackathons\open-agent-causeway\forge` unless stated.

## 0. Node version (blocker for the Forge CLI)

`@forge/cli` 16.0.0 (npm, read 2026-12-01) requires Node `^22.23.4 || ^24.22.1 || >=26.12.1`. This machine has
**Node 22.18.0**. Options (owner decision, because other sessions share the machine-wide Node):

- **A (recommended, touches nothing else):** a portable Node 24 LTS (>= 24.22.1) zip from nodejs.org unpacked into
  `C:\tools\node24`, used only in the Forge shell:
  `$env:Path = "C:\tools\node24;" + $env:Path` (PowerShell), then `node --version`.
- B: upgrade the machine-wide Node 22 to >= 22.23.4.

## 1. Install the Forge CLI (in the shell from step 0)

```powershell
npm install -g @forge/cli@16.0.0
forge --version
```

## 2. Log in (owner only)

1. Create an API token at https://id.atlassian.com/manage-profile/security/api-tokens (label: `forge-causeway`).
2. Run `forge login` and enter the Atlassian account e-mail and the token. Claude never sees the token.

Needed: which Atlassian account owns the app (Rui Codex account, for example info@ruicodex.com).

## 3. Developer site with Rovo

1. Create a free developer site at https://go.atlassian.com/cloud-dev (Confluence, and Jira if offered).
2. In admin.atlassian.com, check that Rovo / Atlassian Intelligence is turned on for the site.

Needed: the site URL, for example `ruicodex-dev.atlassian.net`.

## 4. Register, lint, deploy, install

```powershell
forge register          # app name: Causeway. This replaces the placeholder app.id in manifest.yml
forge lint
forge deploy -e development
forge install --site <site>.atlassian.net --product confluence -e development
```

Then open Rovo on the site, choose the **Causeway** agent and ask:
"Why did Atelier Noir's gross margin fall in the first half of 2025?"
Expected: cocoa costs supported, own price rise an offset, energy and Easter ruled out, every sentence verified.
`forge logs -e development` shows the action calls. Commit the changed `manifest.yml` (app id only) afterwards;
the app id is not a secret.

## 5. For the Devpost submission (later sessions prepare, owner approves)

- `forge deploy -e production` and `forge install ... -e production`; in the developer console
  (https://developer.atlassian.com/console/myapps/) turn on distribution and copy the **installation link** for
  the judges.
- Bonus prize (one per submission): **Best Marketplace app** needs a Marketplace listing submitted (partner
  profile for Rui Codex on the Atlassian Marketplace); the alternative is **Best Rovo app**. Owner choice.
- A public YouTube video under 5 minutes; shown to the owner before upload.
- Public repo: not required by the rules (TUM #30 notes). This repo has an existing `origin` remote
  (`RuiCodex-dev/open-agent-causeway`); the Forge commits are **local only**. Pushing them there, or anywhere, is an
  owner decision.
