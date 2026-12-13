---
type: work
title: Develop as a diagnostic (design and slices)
updated: 2026-12-12
expires: 2027-03-31
---
# Develop as a diagnostic

Develop (phase id `skills`) used to be a utility × time-to-learn skill matrix that seeded Learn blocks and
+1/+7/+30 reviews. It asked the owner to guess what to learn and never checked whether it paid off.
It is now a **diagnostic**: it shows friction, lets the owner write hypotheses with evidence, reads each one
through the **COM-B lens**, and asks later whether the friction dropped. Training moves to **Dojo** (a
separate app, not built yet).

## Hard requirement (owner: "absolute truth")
Friction is not a personal shortcoming by default. "Client calls drain me" may be a skill gap, or too many
meetings, difficult clients, unclear authority or too little recovery. COM-B (Michie et al. 2011,
https://doi.org/10.1186/1748-5908-6-42) separates **Capability**, **Opportunity** (environment, resources)
and **Motivation**. It is a lens for thinking, not an algorithm for inferring needs from task logs:
Develop never picks the lens or the response. Training is one of eight responses and is never the default.

## Owner decisions (2026-11-27)
- Interview prep (DSA, system design) counts as **knowledge**.
- Training budget about **8 h/week**, split knowledge 50 / dev 30 / business 20 (4 / 2.4 / 1.6 h).
- The weekly reflection is a **Sunday calendar task** (10 min, 18:00, opt-in toggle in Develop).
- v1 shows **evidence only**: no automatic hypotheses.

## Signals (`js/develop-signals.js`, computed, never stored)
Grouped by project (else domain) × activity, last 4 weeks:
- **slip**: days in `missed`. **redefer**: a task deferred 2+ times (`deferred`); one deferral is prioritising.
- **failed / partial**: `outcome.result` (only asked on bigger tasks).
- **draining**: the `draining` flag, dated by `doneAt` or the task's day.
- **overrun**: the owner tapped **Longer** on the outcome sheet (`outcome.length`), or the timer shows
  > 1.25 × planned length (`trackedMs` ≥ 5 min). The owner's answer beats the timer. Hidden below 5 measured
  (timed or rated) tasks in a group; the coverage note says so.
- Not available yet: how long a task stayed blocked (no `lockedSince`). New tasks carry `createdAt` (v18), so
  "which areas create mess" can be counted once there is history.

## Data (data.json v17, v18 for the task fields)
- `developReflections` `{ id, week:'2026-W50', hard, draining, outOfDepth }`
- `developHypotheses` `{ id, text, originalText?, area:{projectId,domain,activity}, source:owner|reflection|signal|legacy-skill,
  lens:[capability|opportunity|motivation], lensNote, status:open|confirmed|rejected|retired, rejectReason, evidence:[…] }`
- `developResponses` `{ id, hypothesisId, type, text, who?, track?, weeklyMinutes?, sessions?, taskIds, success:{text, areaKey, baseline, checkAfter}, status:open|closed|dropped }`
  (track / weeklyMinutes / sessions only on `train`)
- `developChecks` `{ id, responseId, at, baseline, current, ownerVerdict:better|same|worse|unsure, note }`
- `developSettings` `{ weeklyMinutes:480, split, sundayReflection }` (settings: last writer wins)
- The four lists merge record by record (`js/merge.js`). "Edited" is history (`originalText`), not a status.
- v18 on tasks: `createdAt` (absent = before v18, unknown) and `outcome.length` shorter|planned|longer.

## Responses
| type | typical lens | what it does in Shijin |
|---|---|---|
| environment | opportunity | a task to change the setup or schedule |
| clarify | opportunity | a Communicate task "Clarify: …" |
| reduce | opportunity / motivation | a task "Drop or renegotiate: …" |
| delegate | opportunity | a hand-over task; with a name, open evidence tasks get it as delegate |
| recover | opportunity / motivation | plans the break after each open evidence task (`js/recovery.js`) |
| ask | capability / opportunity | a Communicate task "Ask: …" |
| train | capability | Learn blocks each week + a Dojo order (at most 3 open) |
| monitor | any | nothing but a check date |

The lens only orders the list; every type is always offered and "monitor" is always last.
Every response has a check date (default 4 weeks). At the check Develop shows the area's signal count then
and now, and the **owner** says better / same / worse / not sure.

## UI
Main column: checks due → this week's reflection (and the Sunday toggle) → hypotheses (evidence collapsed;
"What would help?" runs lens → response) → what you are trying. Side column (last on phones): what the data
shows (with timing coverage), Leverage this week, old skills list (each can become a hypothesis).
Phones: one column, edits in the bottom sheet, 44px controls, no sideways scroll.

## Training (slice 2)
- The owner picks a track (knowledge / dev / business), minutes a week (starts at what is left of that
  track's budget, 30–120) and sessions a week (default 2).
- Each week (on app start, and when the training opens) it gets that many **Learn** tasks on the days still
  ahead, work days first, one per day, **no start time**: the owner places them. Ending the training removes
  its unfinished future blocks; done ones stay.
- Budget card (side column): per track, minutes planned by open trainings and minutes done this week against
  weekly budget × split. Over budget is allowed and shown in red; editing the budget lives there too.

## Shijin ↔ Dojo contract (files in the private data repo)
Same pattern as `agent/results.json`: one writer per file, the other side only reads.
- `dojo/orders.json`, written by Shijin (`js/dojo.js`), **only open `train` responses**:
  `{ version:1, exportedAt, budget, orders:[{ id, hypothesis, lensNote, gap, track, weeklyMinutes, sessions, success:{text}, openedAt, blocks:[{ taskId, date, start, duration, done }] }] }`.
  Written after a successful `data.json` save, only when it differs from what this device last wrote
  (409/422 → fresh sha, once). Never created while there has never been an order.
- `dojo/progress.json`, written by Dojo: `{ version:1, updatedAt, orders:{ <id>:{ sessions:[{ date, minutes, taskId?, note }], status? } } }`
- Schemas: `schema/dojo-orders.schema.json`, `schema/dojo-progress.schema.json`.
- Shijin reads `progress.json` on start and when Develop renders (at most once a minute), shows
  "Dojo: n sessions, m min" on each training, and keeps the last copy in localStorage (not in data.json).
- Spaced review belongs to Dojo: once `progress.json` exists, finishing a Learn task linked to an order adds
  no +1/+7/+30 reviews. Other learning keeps them.

## Migration
- `skills` stay and still merge. Adding a skill no longer seeds a Learn block; existing "Learn every week"
  skills keep their Monday block until removed. Review tasks stay until slice 3.
- A skill becomes a hypothesis only on request (`source: legacy-skill`, lens empty).

## First real test: job prep (Dec 2026 to ~Mar 2027)
"Apply: X" / "Interview: X" tasks with an outcome; hypotheses mostly from the reflection. For example:
froze on a graph problem → capability → ask (mock interview) or train; prep slips behind client work →
opportunity → environment (fixed prep blocks) or reduce; dread writing cover letters → motivation → reduce
(fewer, targeted applications) or monitor.

## How we would know the design is wrong (check at 4 and 8 weeks)
- The Sunday reflection is skipped 2 of the first 4 weeks → wrong cadence or place.
- More than 70% of responses are `train` → the lens step is rubber-stamped or the copy steers to training.
- The lens is mostly left empty → the step is too abstract; rewrite as concrete questions.
- Training blocks done < 50% over 3 weeks → budget too high or orders not really wanted.
- Checks mostly "not sure" → success should be judged from the reflection, not counts.
- Signals never start a hypothesis → invest in capture, not inference.

## Slices
1. Done (#37): signals, reflection + Sunday task, hypotheses, lens → response (all but train), checks,
   data v17 with merge, plus the "Mobile fixes" commit (data v16).
2. Done: train responses, Learn blocks, budget meter, `dojo/orders.json` export and schemas.
3. Done: read `dojo/progress.json`; stop Shijin reviews for order-linked learning.
4. Done: Shorter / As planned / Longer on the outcome sheet feeds "took longer"; `createdAt` on new tasks (v18).
Next: Dojo itself (separate app) reads orders.json and writes progress.json. Then the 4- and 8-week checks above.
