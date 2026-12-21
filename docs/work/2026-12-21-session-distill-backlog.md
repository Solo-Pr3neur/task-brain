---
type: work
title: "Session 21 Dec 2026: claude.ai distill and backlog into Linear"
updated: 2026-12-21
expires: 2027-01-20
---

# Session 21 Dec 2026: claude.ai distill and backlog into Linear

**Chat scope:** this thread, not whole-repo
**Branch (this chat):** none open; `fix/lno-overhead` merged
**Related:** [#43](https://github.com/Solo-Pr3neur/task-brain/pull/43)
**Forge log:** not a Forge project

### What happened this session
- The claude.ai distill for this project was checked against the repo and updated. It stays local, never in this repo.
- The local backlog was closed. Live items moved to Linear (team Solo-Preneur, label `product:task-brain`), which is now the only list.
- Four old items were dropped: cleaning the 19 Oct import, "try the assistant", the Drive/Notion/KPI wish list (still under Planned in the README) and a delegation skill.
- Importance "O" is now called Overhead instead of Optional (#43). Stored data is unchanged and CSVs with `optional` still import.

### Commits this session
| Commit | Summary |
|---|---|
| `f61cd69` | Call the O importance level Overhead, not Optional |

### Next actions
#### Must do
- [ ] SOL-16: pin or vendor SheetJS
- [ ] SOL-15: log manual import fixes and count three clean weekly cycles
#### Should do
- [ ] SOL-17: separate checkouts for the staging and production runners
- [ ] SOL-22: separate sync tokens for production and staging
- [ ] Look at the Overhead label on staging, then promote `staging` to `main` (#42 and #43; closes #24 and #25)
#### Nice to have
- [ ] SOL-23: write the first decision docs
- [ ] SOL-18 to SOL-21: project stages, voice planning, email input, other users

### Learning topics
- Rewriting git history does not remove data from every copy
- Pinning third-party scripts on pages that hold credentials
- Least privilege: one token per environment
- Renaming a label without migrating stored data
