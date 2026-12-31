# task-brain: static day-planner web app (vanilla JS, no build). Docs map: [docs/README.md](docs/README.md)

## Rules
- No build step and no new dependencies without asking the owner.
- No secrets or API keys in client-side JS. Personal data lives only in the private `task-brain-data` repos, never here (`/data.json` is gitignored).
- Before changing import, LNO, skills or someday logic, read [docs/reference/domain.md](docs/reference/domain.md).
- Every data-shape change ships with a migration of existing `data.json` (bump `version`).

## Verify
- `node --test tests/*.test.mjs`: unit tests.
- After changing `server/`, also `cd server && npm install && npm test` (Cloudflare's local runtime; CI doesn't run it).

## Gotchas
- Staging, Vercel previews and localhost sync `task-brain-data-staging`; only the published site uses the real data repo.
