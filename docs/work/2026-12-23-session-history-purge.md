---
type: work
title: "Session 12 Dec 2026: purge data.json and the old Supabase key from public history"
updated: 2026-12-23
expires: 2027-01-22
---

# Session 12 Dec 2026: purge data.json and the old Supabase key from public history

**Chat scope:** this thread (+ forks), not whole-repo. Ran 10–12 Dec; closed 23 Dec.
**Branch (this chat):** `chore/drop-supabase` @ `beaee19`, merged as PR #36 into `staging`
**Related:** PR #36; the rewrite force-pushed by the user on 12 Dec; a GitHub Support ticket opened through the Virtual Assistant on 12 Dec
**Forge log:** not a Forge project

### What happened this session
- **Problem:** `Solo-Pr3neur/task-brain` is public, and its history held `data.json` (real tasks, 6 commits) and an old Supabase anon key plus the project URL and ref (`3e9ed6f`: the key sat inside `index.html`, the rest in `supabase/.temp/`).
  **Action:** in a mirror clone, ran `git filter-repo --invert-paths --path data.json --path supabase/.temp/ --replace-text`. The rules file was regex only, with no key value: the JWT pattern and `*.supabase.co`. `index.html` couldn't be deleted, so it was redacted.
  **Outcome:**
  - 0 hits in every branch commit;
  - the tip trees of all 4 branches stayed byte-identical;
  - 7 commits that only touched data.json were dropped;
  - tests 83/85, the same before and after (2 runner tests are blocked by the local git guard).
- **Operator steps** (in `~/Dev/tmp/task-brain-rewrite/briefing.md`, checker OK). The user:
  - took a fresh rollback bundle;
  - force-pushed all 4 heads atomically under `GUARDRAILS_OVERRIDE`;
  - reset the local checkout and the pr-goblin worktree. That worktree's `.git` still pointed at the old `~/Dev/projects/back-up/task-brain`, so `git worktree repair` was added to the step.
- **GitHub Support:** the Virtual Assistant route ("Clear cached views" → "Remove the commit references") created a ticket. `old-shas.txt` (114 old SHAs) went to the ticket by email. Avoid the "Deletes" and "Remove LFS objects" form options: they lead to deleting or recreating the repo.
- **PR #36:** removed the Supabase leftovers (migration, backlog mentions) and noted in `docs/reference/architecture.md` that Supabase is only for a future hosted service. Merged 12 Dec.
- **State on 23 Dec:**
  - `cdb1425`, `164736c`, `3e9ed6f` and `16ed989` still return 200 from the GitHub API, so the purge isn't done.
  - The timers have since been repointed by someone else and are active.

### Commits this session
| Commit | Summary |
|---|---|
| `beaee19` (PR #36) | Drop Supabase leftovers; note Supabase in architecture as a hosted-service option only |

### Next actions
#### Must do
- [ ] Follow up on the GitHub Support ticket if the old commits still resolve in early January. Already in NEXT.md under task-brain. Check: step 6 of `~/Dev/tmp/task-brain-rewrite/briefing.md`.
- [x] **Don't push `85b4b6a`** (the claude.ai distill). It sits on the pre-purge history: 99 commits not on `staging`, 6 of them with data.json. NEXT.md's "Release the claude.ai distills" line still lists it. It was integrated on 2026-12-21: its items are in Linear, and the text stays local in `_inputs/claude-ai-distill-2026-12.md`, never in the public repo. Removed from that NEXT line on 2026-12-23.
#### Should do
- [ ] After Support confirms and step 6 prints four `gone` lines, delete `~/Dev/tmp/task-brain-rewrite/` (rollback bundles holding the old history; `.keep` until 2027-01-31).
#### Nice to have
- [ ] Remove the `wt-supabase` worktree and the merged `chore/drop-supabase` branch (already in NEXT.md, 18 Dec).

### Operator steps
Outstanding: step 6 only (the final check after Support replies), written out with its expected output in
`/home/ikigai/Dev/tmp/task-brain-rewrite/briefing.md`.

### Learning topics
- Rewriting public git history with filter-repo: drop paths versus redact text, then verify by comparing tip trees.
- GitHub keeps old commits reachable through PR refs and caches, and only Support can purge them.
- `git worktree repair` after a repo moves on disk.
