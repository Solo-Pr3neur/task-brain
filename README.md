# task-brain

Beta. Hosted day planner for use across devices. This month is for living with the current app and finding problems. The items under Planned are in scope after that, target end of November 2026.

Vanilla HTML/CSS/JS on GitHub Pages. No build step. Open https://shijin.anastasov.eu/ on each device. Do not clone this repo to use the app, and do not put it on your GitHub account.

Your data lives in a **private GitHub repo you create**. The app reads and writes `data.json` there with a fine-grained PAT. The token stays in the browser on that device.

## What it does

- **Organize** — add tasks (one, or paste a list; **⋯** has several at once, week plan import and the review export) and sort them one card at a time. The card asks the main questions first (size, importance: Leverage / Neutral / Overhead, domain, project, day and time, who does it); length, blocking, parent task, note and subtasks, activity, batch and energy sit under **More details**. Answers that are already set, for example from an imported plan, show in green. The other tasks still to sort are cards below; a sorted task leaves this tab for Act and Plan. **Notes** holds loose thoughts written with **+** on any tab, with a project if you like; make one a task or add it to a task and it leaves the list. **Backlog** holds every parked task by domain: click one to edit it, or give it a day. Merge duplicate projects.
- **Import** — weekly plan from `.json`, `.csv`, or `.xlsx`. Bad rows are reported. Schema: `schema/plan.schema.json`.
- **Act** — a **Now** strip on top (what is on now, the next items, and whether you are in the work week or the rest, and when that switches), then the day calendar (click to edit, drag to move, resize the bottom edge, **⇥** beside the done box to defer a task to a day next week, +1 week / month / 3 months, a date, or the backlog; the weekly review lists deferred tasks apart from slipped ones), domain board (click a task to read its note and dates in place, with **Edit** inside; **+ N later** opens the tasks dated after this week), inbox. The strip refreshes every minute while the app is open (no push notifications). **Needs you** collects what waits on a decision: slipped tasks, backlog items due for review, and assistant work that finished or failed, each with its choices; click an item to read its note and dates in place. **Delegated** lists tasks handed to a person or to the assistant; the assistant can be switched between Claude and Local for the next run. **Waits on** (in the edit sheet) locks a task until another is done: 🔒 on the board, left out of next up. Checking off a bigger task (size Mid/Complex, in a project, or something waits on it) asks for the outcome (result + note) and follow-ups, which wait on it; small tasks stay one click. The weekly review shows outcomes and what each task unlocked.
- **Who does it** — each task is for me, someone else (with a name), or the assistant. For the assistant, the note is the brief: pick **Claude** or **Local** (Ollama) and whether it may see your open plan. Results show in **Delegated**: accept (done, result kept in the note), run again with feedback, or take back.
- **Errands** (on Act) — briefs the assistant runs on a schedule (weekly on chosen days, or monthly, at a time), each with its own results: mark seen, make a task from one, run now, pause.
- **Develop** — a diagnostic: what creates friction (slips, repeat deferrals, failed or partial outcomes, draining work, tasks that took longer: timed, or rated Shorter / As planned / Longer when checked off) plus a weekly reflection. You write hypotheses with the evidence, look at each through Capability / Opportunity / Motivation, and pick a response (change the setup, clarify, take on less, delegate, add recovery, ask for help, train, or keep an eye on it). A check date later asks whether it helped. Training (only for capability gaps, at most 3 at once) adds weekly Learn tasks within an hours-per-week budget per track and is sent to Dojo as `dojo/orders.json` in the data repo; Dojo's `dojo/progress.json` shows up next to it. Design: `docs/work/2026-12-12-develop-diagnostic.md`.
- **Plan** — year / month / week, seasons (click a month to switch it between the long and the short work week), protocol blocks (sprint, vacation, fast, restore, deep rest), hour stats. Week shows one period at a time: the work week (Mon–Fri long season, Mon–Thu short) or the rest between (Fri noon–Mon noon, or Thu noon–Mon noon). Click a day in Year or Month to open its period; Prev/Next alternate work and rest.
- **On a phone** the tabs sit at the bottom of the screen; Recurring and Year setup are left out there and edited on a computer.
- **First visit** — three questions: which parts of life you carry (your domains), when your work week stops, and what is on your mind (your first tasks). The year starts empty; **Try the example year** on Plan puts fasts, sprints, vacations and deep rest in, and the year setup takes them out again.
- **Domains** — a new plan starts with Work and Personal. Add one with **+** beside the domain chips on Act; rename and recolor them under **Recurring** on Plan.
- **Recurring** (Plan) — external events (set by others or imported from another calendar: fixed time, no tasks inside) and containers (your own time blocks that tasks go into), each with a domain and project. Repeats weekly (every N weeks, chosen days), monthly (day N, or the 2nd / last weekday), yearly, or once, with start and end dates, optionally only on work days. Domain colors are editable and tint the calendars and board. **Import .ics** (e.g. a Google Calendar export; re-importing updates instead of duplicating) and **Export .ics**.
- **Your data** (footer) — **Save a copy** downloads the whole plan as one file; **Load a copy** combines it with what is on this device or replaces it, with Undo.
- **Sync** — on open, the app pulls `data.json` from the private repo before it can push, so one device cannot overwrite the other with stale data.

## Planned after this beta

- Voice session → transcript → validated week JSON in the private repo, plus a weekly prebrief.
- Inbox/email, Drive/Coda/Notion, search, classifiers, multi-user auth, Projects: KPI / OKR / budget.

Do not build these during the beta month unless the owner asks. Constraints: [AGENTS.md](AGENTS.md). Planning rules: [docs/reference/domain.md](docs/reference/domain.md).

## For a person

You need a GitHub account. You do not need this repository. Ask an agent that can use your machine and GitHub account to run the setup below, then open the site on your phone and your computer and connect the same private repo on each.

## For an agent setting this up

You are setting up a user. They already use https://shijin.anastasov.eu/. Do not clone `task-brain` onto their account. Do not start a local server.

1. `gh auth status`. If it fails, run `gh auth login` and let the user finish the browser login.
2. Create a private data repo on **their** account. Any name except `task-brain` (the app rewrites that name). `task-brain-data` is fine.
   `gh repo create task-brain-data --private --confirm`
3. Open https://github.com/settings/personal-access-tokens/new and have the user create a fine-grained PAT: only that repo, **Contents: Read and write**. They copy the token once. Do not commit it, and do not put it in this app repo.
4. On each device they will use, open https://shijin.anastasov.eu/. Triple-tap **Day Planner**. Set **their** owner, **their** data repo (`task-brain-data` if they kept that name), and the PAT. There is no default owner. **Connect & pull**.
5. Confirm the sync line leaves "Local only" and a pull or first push succeeds. An empty repo is normal: **Push save** creates `data.json`.

Same owner, same repo, a PAT for that repo, on every device.


## Sync and conflicts

Every record in `data.json` carries `updatedAt`, and deletions leave short-lived tombstones. If another device saved first, the app merges record by record (the newer edit wins) instead of overwriting. Edits made offline are merged on the next open.

## Assistant runner (desktop)

The app cannot run agents: it is a static page, and no keys go in the browser. A small runner on an always-on desktop does the work.

- Every 5 minutes a systemd user timer runs `scripts/agent_runner.mjs`. It refreshes a read-only clone of the data repo, runs due work (open tasks for the assistant, errands whose time has come), and writes `agent/results.json` through the GitHub API (`gh api`), the way the app writes `data.json`. It never pushes with git. The app reads that file and never writes it; the runner never edits `data.json`.
- **Claude** runs through the Claude Code CLI on the desktop, so it uses that machine's claude.ai login (your plan); task-brain never sees or stores it. Each run is locked down: no shell, no connectors (Gmail, Drive), file tools only inside its own run folder (`~/.local/share/task-brain-agent/runs/<id>`), plus web search. It drafts and researches; anything that would send, buy, or book comes back under "Needs your approval".
- **Local** runs on Ollama (`qwen2.5:7b` by default), with no tools: nothing leaves the machine.
- When the plan's usage limit is hit, or Ollama is down, the work stays queued and the panel says so; it retries on later ticks. Missed errand days (desktop off) are not caught up.
- The plan is shared only when you tick it: open tasks (name, domain, project, dates, first 300 characters of the note) and backlog names.

Set up, on the desktop, from the checkout the service should run from (needs `node`, `gh auth login`, and `claude` signed in):

```bash
TB_DATA_OWNER="$(gh api user --jq .login)" scripts/agent-runner/install.sh   # first install: your account owns the data repo
scripts/agent-runner/install.sh                 # update: keeps ~/.config/task-brain-agent/env (data repo, models, limits)
node scripts/agent_runner.mjs --dry-run         # what is due now
node scripts/agent_runner.mjs --status          # runner state and recent runs
journalctl --user -u task-brain-agent -f        # logs
scripts/agent-runner/install.sh --remove        # stop it
TB_DATA_OWNER="$(gh api user --jq .login)" scripts/agent-runner/install.sh --staging   # second timer for task-brain-data-staging (own settings and clone)
```

Staging and production each get their own runner, so assistant work tried on staging runs against the staging data. Both use the same Claude plan, so staging tests count towards its limits.

## Weekly loop (outside the browser)

Replace `2026-W42` below with the ISO week you are planning (an example, not the current week).

1. Before the session: `node scripts/extract_week.mjs --prebrief-only --data data.json --week 2026-W42` writes `prebrief-2026-W42.md` (last week's done vs. planned, slipped tasks, hours by domain, % Leverage, backlog items due).
2. After the session: `node scripts/extract_week.mjs transcript.txt --data data.json --week 2026-W42` writes a validated `week-2026-W42.json`. Import it on **Organize**.
3. **Import accuracy** on Organize counts tasks corrected or deleted by hand after each import. v2 is done at 0 for three weeks in a row.

The **Extract week plan** GitHub Action does the same in the cloud, but only for the repository's owner: it uses `task-brain-data` under the account named by the `DATA_REPO_OWNER` secret (read `transcripts/week-<week>.txt` and `data.json`, commit results to `weeks/`) and needs the `DATA_REPO_OWNER`, `DATA_REPO_TOKEN` and `ANTHROPIC_API_KEY` secrets on this repo. It does not work against a different data repository; anyone else should run the script locally as above.

Model: `ANTHROPIC_API_KEY` (default `claude-opus-5-5`), or a local model with `LLM_PROVIDER=ollama LLM_MODEL=qwen2.5:7b`. Compare models with `node scripts/eval_extract.mjs --cases <dir>` (a case is `transcript.txt` + a hand-corrected `expected.json`; keep real cases in the private repo).

## Testing changes before they go live

The live app (GitHub Pages) only changes when a PR merges to `main`. To try changes first:

- **On any device:** open the staging preview, https://task-brain-pi.vercel.app (the `staging` branch, kept at the newest unmerged work). Vercel previews ask for a Vercel login once per browser.
- **Your data in a preview:** the app picks its data repo from the address. The published site (`shijin.anastasov.eu`) syncs the real `task-brain-data`; staging, Vercel previews and localhost sync `task-brain-data-staging`, and refuse the real repo even if you type it. Test imports and new data versions there; nothing reaches the real data. Your token needs access to both repos.
- **Start a test round clean:** `node scripts/reset_staging.mjs --prod <owner>/task-brain-data --staging <owner>/task-brain-data-staging` shows what it would change; add `--apply` to copy `data.json` from production into staging and empty `agent/results.json` there (your `gh` login; it never writes the production repo). Then **pull on each staging device before editing**: unsaved local edits would merge the old records back.
- **Weekly extraction:** it runs on your computer, not in the app. `LLM_PROVIDER=ollama node scripts/extract_week.mjs transcript.txt --week 2026-W42 --out out/` (or with `ANTHROPIC_API_KEY`) writes `out/week-2026-W42.json`; import it on **Organize** and check the import report and **Import accuracy**. `--prebrief-only --data data.json` writes the prebrief without a model. The GitHub Action can only be started once its workflow is on `main`.

## Bug reports (pr-goblin)

**Report a problem** in the footer writes an email with the view, app version, site, browser, viewport and the last few error messages filled in (tokens, repo names, query strings and email addresses are removed), copies the same text, or opens a public GitHub issue. Nothing from your plan is added, and nothing is sent until you send it.

`.github/workflows/goblin.yml` runs [pr-goblin](https://github.com/Solo-Pr3neur/pr-goblin) every 15 minutes once it is on `main`: for each open `goblin` issue opened by the owner it runs Claude Code and opens a PR into `staging`. It never merges. It is off until the repo variable `GOBLIN_ENABLED` is `true`, and needs a GitHub App (`GOBLIN_APP_ID` / `GOBLIN_APP_PRIVATE_KEY`) plus a Claude credential, listed at the top of that file. `tests.yml` runs the tests on every push and PR to `staging` and `main`.

## Development

No build step and no dependencies. Serve the folder with any static server. Tests use Node's built-in runner:

```
node --test tests/*.test.mjs
```

## Licence

[AGPL-3.0](LICENSE), version 3 only. Copyright (c) 2026 Dimitar Anastasov. Third-party files are listed in [NOTICE](NOTICE).

If you host a modified copy for others, the licence requires you to offer them its source: point the **Source** link at the foot of the app to your own code.
