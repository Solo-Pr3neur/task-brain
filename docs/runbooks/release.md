---
type: runbook
title: Testing and release (draft)
updated: 2026-12-09
---

# Testing and release (draft)

From the README.

1. Run `node --test tests/*.test.mjs`.
2. Push to `staging`; check the Vercel staging preview. Previews, staging and localhost sync `task-brain-data-staging`, never the real data repo.
3. The live site changes only when a PR merges to `main` (promote PR from `staging`; the user merges).
