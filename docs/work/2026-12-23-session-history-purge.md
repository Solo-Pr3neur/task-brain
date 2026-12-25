---
type: work
title: "Session 12 Dec 2026: purge data.json and the old Supabase key from public history"
updated: 2026-12-24
expires: 2027-01-22
---

# Session 12 Dec 2026: purge data.json and the old Supabase key from public history

**Chat scope:** this thread (+ forks), not whole-repo. Ran 10–12 Dec; closed 23 Dec.
**Branch (this chat):** `chore/drop-supabase` @ `beaee19`, merged as PR #36 into `staging`
**Related:** PRs #36, #44, #45; the rewrite force-pushed by the user on 12 Dec; a GitHub Support ticket opened through the Virtual Assistant on 12 Dec
**Forge log:** not a Forge project

### What happened this session
- **Problem:** `Solo-Pr3neur/task-brain` is public, and its history held `data.json` (real tasks, 6 commits) and an old Supabase anon key plus the project URL and ref (`3e9ed6f`: the key sat inside `index.html`, the rest in `supabase/.temp/`).
  **Action:** in a mirror clone, ran `git filter-repo --invert-paths --path data.json --path supabase/.temp/ --replace-text`. The rules file was regex only, with no key value: the JWT pattern and `*.supabase.co`. `index.html` couldn't be deleted, so it was redacted.
  **Outcome:**
  - 0 hits in every branch commit;
  - the tip trees of all 4 branches stayed byte-identical;
  - 7 commits that only touched data.json were dropped;
  - tests 83/85, the same before and after (2 runner tests are blocked by the local git guard).
- **Operator steps**. The user:
  - took a fresh rollback bundle;
  - force-pushed all 4 heads atomically under `GUARDRAILS_OVERRIDE`;
  - reset the local checkout and the pr-goblin worktree. That worktree's `.git` still pointed at the old `~/Dev/projects/back-up/task-brain`, so `git worktree repair` was added to the step.
- **GitHub Support:** the Virtual Assistant route ("Clear cached views" → "Remove the commit references") created a ticket. `old-shas.txt` (114 old SHAs) went to the ticket by email. Avoid the "Deletes" and "Remove LFS objects" form options: they lead to deleting or recreating the repo.
- **PR #36:** removed the Supabase leftovers (migration, backlog mentions) and noted in `docs/reference/architecture.md` that Supabase is only for a future hosted service. Merged 12 Dec.
- **State on 23 Dec:**
  - `cdb1425`, `164736c`, `3e9ed6f` and `16ed989` still return 200 from the GitHub API, so the purge isn't done.
  - The timers have since been repointed by someone else and are active.

- **Purge confirmed on 24 Dec:** after GitHub Support replied, all 114 old commits are gone from the API, sampled commit pages and the raw `data.json` return 404, no remote ref points at the old history, and the repo has no forks.
- **Old `data.json` compared with the private repo (23 Dec):** all 31 tasks had reached it. The owner needs nothing restored.

- **Module split (23–24 Dec):** `develop.js`, `state.js`, `import-plan.js`, `dashboard.js` and `blocks.js` were split into smaller files, moves only (PR #44). Old and new versions matched in 396 browser click scenarios. That comparison caught a broken Develop sheet that the unit tests missed: a split file assigned a variable it imported.
- **Release (24 Dec):** the owner tested on a phone and merged PR #45 to `main`; #24 and #25 closed. The published site serves the new version.
- **Sync token (24 Dec):** it has no expiry date. The owner plans to replace it with a GitHub App (SOL-22).

### Commits this session
| Commit | Summary |
|---|---|
| `beaee19` (PR #36) | Drop Supabase leftovers; note Supabase in architecture as a hosted-service option only |
| PR #44 | Split the five largest modules, one commit per module |
| PR #45 | Promote `staging` to `main` |

### Next actions
#### Must do
- [x] GitHub Support purge confirmed, 24 Dec.
- [x] **Don't push `85b4b6a`** (the claude.ai distill). It sits on the pre-purge history: 99 commits not on `staging`, 6 of them with data.json. It was integrated on 2026-12-21: its items are in Linear, and the text stays local in `_inputs/claude-ai-distill-2026-12.md`, never in the public repo. Removed from that NEXT line on 2026-12-23.
#### Should do
- [x] Local rollback bundles with the old history deleted, 24 Dec.
- [ ] SOL-22
#### Nice to have
- [x] Removed the `wt-supabase` worktree and the merged `chore/drop-supabase` branch, 24 Dec.

### Operator steps
None left; step 6 (the final check) passed on 24 Dec.

### Learning topics
- Rewriting public git history with filter-repo: drop paths versus redact text, then verify by comparing tip trees.
- GitHub keeps old commits reachable through PR refs and caches, and only Support can purge them.
- `git worktree repair` after a repo moves on disk.
