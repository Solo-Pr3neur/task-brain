---
type: work
title: Develop as a diagnostic (design and slices)
updated: 2026-12-12
expires: 2027-02-28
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
- **overrun**: timed (`trackedMs` ≥ 5 min) and > 1.25 × planned length. Hidden below 5 timed tasks in a
  group; the coverage note says so.
- Not available yet: how long a task stayed blocked (no `lockedSince`), which areas create mess (no
  `createdAt`). Cheap later captures: a shorter / as planned / longer tap on the outcome sheet; `createdAt`.

## Data (data.json v17)
- `developReflections` `{ id, week:'2026-W50', hard, draining, outOfDepth }`
- `developHypotheses` `{ id, text, originalText?, area:{projectId,domain,activity}, source:owner|reflection|signal|legacy-skill,
  lens:[capability|opportunity|motivation], lensNote, status:open|confirmed|rejected|retired, rejectReason, evidence:[…] }`
- `developResponses` `{ id, hypothesisId, type, text, who?, track?, weeklyMinutes?, taskIds, success:{text, areaKey, baseline, checkAfter}, status:open|closed|dropped }`
- `developChecks` `{ id, responseId, at, baseline, current, ownerVerdict:better|same|worse|unsure, note }`
- `developSettings` `{ weeklyMinutes:480, split, sundayReflection }` (settings: last writer wins)
- The four lists merge record by record (`js/merge.js`). "Edited" is history (`originalText`), not a status.

## Responses
| type | typical lens | what it does in Shijin |
|---|---|---|
| environment | opportunity | a task to change the setup or schedule |
| clarify | opportunity | a Communicate task "Clarify: …" |
| reduce | opportunity / motivation | a task "Drop or renegotiate: …" |
| delegate | opportunity | a hand-over task; with a name, open evidence tasks get it as delegate |
| recover | opportunity / motivation | plans the break after each open evidence task (`js/recovery.js`) |
| ask | capability / opportunity | a Communicate task "Ask: …" |
| train | capability | Dojo order + Learn blocks (**slice 2**; at most 3 open) |
| monitor | any | nothing but a check date |

The lens only orders the list; every type is always offered and "monitor" is always last.
Every response has a check date (default 4 weeks). At the check Develop shows the area's signal count then
and now, and the **owner** says better / same / worse / not sure.

## UI
Main column: checks due → this week's reflection (and the Sunday toggle) → hypotheses (evidence collapsed;
"What would help?" runs lens → response) → what you are trying. Side column (last on phones): what the data
shows (with timing coverage), Leverage this week, old skills list (each can become a hypothesis).
Phones: one column, edits in the bottom sheet, 44px controls, no sideways scroll.

## Shijin ↔ Dojo contract (slice 2/3; files in the private data repo)
Same pattern as `agent/results.json`: one writer per file, the other side only reads.
- `dojo/orders.json`, written by Shijin, **only `train` responses**:
  `{ version:1, exportedAt, budget, orders:[{ id, hypothesis, lensNote, gap, track, weeklyMinutes, success:{text}, openedAt, blocks:[{ taskId, date, start, duration, done }] }] }`
- `dojo/progress.json`, written by Dojo: `{ version:1, updatedAt, orders:{ <id>:{ sessions:[{ date, minutes, taskId?, note }], status? } } }`
- Schemas next to `schema/plan.schema.json`. Spaced review belongs to Dojo; Shijin stops creating
  +1/+7/+30 reviews for order-linked learn tasks once `progress.json` exists.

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
1. **This PR**: signals, reflection + Sunday task, hypotheses, lens → response (all but train), checks,
   data v17 with merge. Includes the unmerged "Mobile fixes" commit (data v16), which v17 builds on.
2. Train responses, Learn blocks, budget meter, `dojo/orders.json` export and schemas.
3. Read `dojo/progress.json`; stop Shijin reviews for order-linked learning.
4. Duration tap on the outcome sheet; `createdAt` on new tasks.
