---
type: work
title: "Session 31 Dec 2026: feedback on Organize and Act, notes, own domains, short start"
updated: 2026-12-31
expires: 2027-01-30
---

# Session 31 Dec 2026: feedback on Organize and Act, notes, own domains, short start

**Chat scope:** this thread, not whole-repo
**Branch (this chat):** none open; all merged and deleted
**Related:** #52, #54, #56, #57, #58, #59, #61, #64, #67; releases #53, #55, #60, #65, #69. Encrypted sync is another
thread: [plan](2026-12-31-encrypted-sync.md)
**Forge log:** not a Forge project

### What happened this session
- Notes got lost and sorted tasks stayed on Organize. The edit sheet now locks while there is unsaved text, sorted tasks
  leave, and tasks open in place on Act. Theme switch, week picker for imports.
- Added: notes with **+** on any tab, the ⋯ menu, pasted lists, Save a copy / Load a copy with Undo, report by email.
- Domains were names in the code. They are now the user's own list (data version 20). Testing on staging as a new user
  showed that an import turned unknown domains into projects under Personal; an import now adds them (#64).
- A first visit asks three questions and the year starts empty; the rest rhythm is an example (data version 21).
- All of it is live. The owner checked Act and Plan on the live site after #69.
- Not checked: a real phone, a screen reader, two devices syncing at once.

### Decisions
- Year rhythm: users choose their own; the owner's is an example.
- Bug reports: every app has its own intake.
- Sync tokens (SOL-22): two separate tokens, no GitHub App.
- Files for the assistant: agreed behaviour is in SOL-52.

### Good to know
- Undoing a release is not enough once a device saved a newer data version: the old app refuses that data. Fix forward,
  or revert and restore `data.json` from its earlier commit in the data repo.
- `defaults are not edits`: whatever a new device sets up by itself is marked clean, or it would win over an existing
  plan when that is connected later (`js/app.js`, `js/start.js`).

### Next actions
#### Must do
- [ ] Triage the 15 open `product:task-brain` issues with the owner. SOL-16 looks done: the SheetJS script is locked to
  one file since #66
- [ ] Planning assistant: put the owner's domain names in its CSV instructions ([rules](../reference/week-plan-csv.md))
#### Should do
- [ ] SOL-52: files for the assistant
- [ ] Owner: send a test report from the live site, from another email address
#### Nice to have
- [ ] Delete four merged branches on origin: `chore/agpl-licence`, `chore/owner-from-settings`,
  `ci/templates-copy-owner`, `fix/sync-no-default-owner` (check first that each is merged into `origin/staging`)
