---
type: runbook
title: Assistant runner setup (draft)
updated: 2026-12-12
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

How it writes: the clone in `~/.local/share/task-brain-agent*/data-repo` only mirrors GitHub. Every tick resets it to the remote branch, so anything committed there by hand is dropped. Results go to `agent/results.json` through the Contents API with the `gh` login, so a git push guard on `main` doesn't affect it. If `gh auth status` fails, the runner can't write.

Check: `--status` shows the runner and recent runs. Rollback: `install.sh --remove`.
