---
type: reference
title: Architecture (draft)
updated: 2026-12-23
---

# Architecture (draft)

Stated from the README and the code layout; the user should review it.

- Static web app: vanilla HTML/CSS/JS in `index.html`, `js/`, `styles.css`. No build step, no dependencies.
- Modules: aim for about 400 lines a file. `state.js`, `blocks.js`, `dashboard.js`, `import-plan.js` and `develop.js` re-export what was split out of them (`time.js`, `tasks.js`, `year-rhythm.js`, `block-placement.js`, `day-calendar.js`, `project-board.js`, `import-*.js`, `develop-*.js`), so other modules keep importing from those five. A module can't assign a variable it imports: keep a mutable `let` in the file that changes it.
- Hosting: GitHub Pages for the published site; Vercel previews for `staging`.
- Data: `data.json` lives in a private repo (`task-brain-data`, staging: `task-brain-data-staging`), read and written through the GitHub API with a fine-grained PAT kept in the browser. The data repo is chosen from the address. Records carry `updatedAt`; deletions leave tombstones; sync merges record by record.
- Schema: `schema/plan.schema.json` is the source of truth for imported weekly plans. Import accepts `.json`, `.csv`, `.xlsx`.
- Scripts (`scripts/`): `extract_week.mjs` (transcript to week JSON and prebrief), `eval_extract.mjs`, `agent_runner.mjs` (assistant runner on a desktop, installed by `scripts/agent-runner/install.sh`).
- Encrypted sync (being built; on staging only, not on the published site): `js/box-crypto.js`, `js/box-sync.js`, `js/box-ui.js` and the Cloudflare server in `server/`. Plan and design: [encrypted sync](../work/2026-12-31-encrypted-sync.md).
- No other backend. Supabase was tried in April 2026 and dropped. Hosted auth with per-user storage (Supabase or similar) is worth revisiting only if the app becomes a hosted service; the open-source app stays static and syncs through GitHub.
- CI: `.github/workflows/extract-week.yml` runs the extraction in the cloud (owner only).
- Constraints (also in [AGENTS.md](../../AGENTS.md)): no secrets or API keys in client JS; personal data only in a private repo; no new dependencies without asking the owner; every data-shape change ships with a migration (bump `version`).
- CSV input format: [week-plan-csv.md](week-plan-csv.md). Planning rules (domains, LNO, skills, someday): [domain.md](domain.md).
