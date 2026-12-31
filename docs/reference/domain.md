---
type: reference
title: Planning model (business rules)
updated: 2026-12-23
---

# Planning model

The rules the app's data follows. Moved from the v2 agent brief (2026-10-03), which was built and then retired.
Enums and field shapes: `schema/plan.schema.json`. CSV input: [week-plan-csv.md](week-plan-csv.md).

## Domains and projects
- Domains are the user's own list (`customDomains` in the data, since version 20). A new user starts with `Work` and
  `Personal`. `Personal` always exists, because work without a domain lands there; it can be renamed.
- A first visit asks three questions (`js/start.js`): domains, the work week, first tasks. The first two are this
  device's defaults, not edits, so an existing plan that is connected later wins.
- Tasks point at a domain's `id`, so renaming changes only the label. The old name stays as an alias for imports.
- A record naming a domain the list doesn't have brings that domain back; it is never moved to another one.
- An import adds the domains it names that aren't in the list yet, and says so in its report.
- Two domains with one name become one (`mergeSameNameDomains`). Renaming a domain to another's name offers to merge them.
- No real domain, client or project names in the code. The one exception is the table in `js/upgrade.js`, needed to
  read data from before version 20.
- A project belongs to one domain. A project name is never a domain, but an import that writes one in the domain
  column finds the project's domain.
- Each project has four activity rows: **Research/Plan · Communicate · Act · Learn**. A task's `activity` is one of
  `research`, `communicate`, `act`, `learn`.

## Importance (LNO)
- `lno` is `L` (Leverage: 10x return, give it your best energy), `N` (Neutral: do it well enough), `O` (Overhead:
  minimize, batch, delegate first) or unset. It replaced the old long-term yes/no (`lt: true` → `L`, `false` → `N`).
- The dashboard shows the share of this week's scheduled minutes spent on `L`.

## Skills (Learn row)
- A skill has `utility` and `timeToLearn`, each high or low. Its quadrant is derived:
  high utility + low time = `now`; high + high = `schedule`; low + low = `opportunistic`; low + high = `decide`.
- `schedule` skills get a weekly Learn block. After a learn session, review tasks follow at +1, +7 and +30 days
  (spaced repetition), unless Dojo keeps the progress for that skill.

## Someday items
- Every `someday` item has a `reviewAt` date; a weekly list shows the ones that are due.
- Decide each due item in this order:
  1. Can someone else do it? Delegate it (Communicate row).
  2. Is there a concrete next action now? Turn it into a task.
  3. Would anything bad happen if it is never done? If not, delete it.
  4. Otherwise push `reviewAt` forward.
- An item pushed at 3 reviews in a row is flagged as a delete candidate.

## When v2 counts as done
Three weekly cycles in a row with no manual fixes to imported data. Tracked in Linear SOL-15.
