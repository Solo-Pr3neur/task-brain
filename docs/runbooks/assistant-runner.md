---
type: runbook
title: Assistant runner setup (draft)
updated: 2026-12-09
---

# Assistant runner setup (draft)

From the README. Run on the always-on desktop, from the checkout the service should run from. Needs `node`, `gh auth login`, and `claude` signed in.

```bash
scripts/agent-runner/install.sh                 # timer + ~/.config/task-brain-agent/env
node scripts/agent_runner.mjs --dry-run         # what is due now
node scripts/agent_runner.mjs --status          # runner state and recent runs
journalctl --user -u task-brain-agent -f        # logs
scripts/agent-runner/install.sh --remove        # stop it
scripts/agent-runner/install.sh --staging       # second timer for task-brain-data-staging
```

Check: `--status` shows the runner and recent runs. Rollback: `install.sh --remove`.
