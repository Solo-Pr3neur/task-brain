---
type: work
title: "Encrypted sync: staging server and test week"
updated: 2027-01-01
expires: 2027-01-31
---

# Encrypted sync: staging server and test week

Ordered by dependency: 1 → 2 → 3. State: 31 Dec 2026, branch `feature/box-staging` on top of `staging` at 316a9c2.
`[L]` is the laptop this repo's worktree is on. You can stop after any step; the published site is not touched.

### 1. Put the staging server online                                    [operator]
**Why it matters:** the staging site needs a server of its own before it can sync between devices.
**Depends on:** nothing · **Effort:** ~5 min · **Deadline:** before step 2
**If not done:** the staging site would offer sync but not reach a server · **Outcome:** `server staging: READY`
**How:** the first command opens the browser and asks you to allow Wrangler. The script then puts the server online as
`shijin-box-staging`, checks it with one made-up box and removes that box. The last command logs out. No card is needed.

```sh
# [L] log in, put the staging server online, log out whatever the result
cd ~/.t3/worktrees/task-brain/feature-encrypted-sync--a4c5212491162074/server
[ -x node_modules/.bin/wrangler ] || npm ci
npx --no-install wrangler login --scopes account:read user:read workers_scripts:write
node deploy.mjs staging; npx --no-install wrangler logout
```

Expected: a RESULT block ending in `server staging: READY`, then `Successfully logged out.`

| If you see | Do this |
|---|---|
| `Not logged in to Cloudflare` | Run the block again and finish the login in the browser. Nothing was changed |
| `server staging: NOT READY` | Don't do step 2. Check once more, without a login: `node deploy.mjs staging --check` in the same folder. Paste both RESULT blocks; nobody uses the server yet, so it can stay |
| A question whether to overwrite changes | Answer no and tell me: somebody changed the server elsewhere |

Rollback, only while nobody uses it, because it deletes every box: Cloudflare dashboard → **Workers & Pages** →
`shijin-box-staging` → **Settings** → **Delete**.
Tested on fixture: the script against Cloudflare's local runtime (works, refused, EU fails, not logged in). The same
login and the same way of going online worked in the trial of 31 Dec. Not tested on host.

First run, 31 Dec 2026: online, but the first call to the storage failed (503) and the later ones reached it. The script now
waits for the storage, says how often it was refused, and tries three boxes instead of one.
Second run, with `--check`: all three rounds ok, the storage answered at once: **READY**.

**Report back:** paste only the RESULT block.

### 2. Merge the pull request                                    [operator]
**Why it matters:** it tells the staging site where its server is.
**Depends on:** 1 says READY · **Effort:** ~1 min · **Deadline:** none
**If not done:** staging shows no encrypted sync · **Outcome:** "Your plan on other devices" on the staging site
**How:** merge the PR "Encrypted sync: staging server" into `staging` on GitHub. After a few minutes open
`https://task-brain-pi.vercel.app`, log in to Vercel if asked, and choose **Your data** at the bottom of the page.
Expected: the first heading is **Your plan on other devices**. If not, reload once.
**State, 1 Jan 2027:** done; the address serves `staging` with #70 and #71. It was deployed by hand: Vercel has made no
deployment from a push since 9 Dec 2026, so until that is repaired every change on `staging` needs a manual deployment.
To undo: revert the PR on GitHub.

### 3. Use it for a week on three devices                                    [operator]
**Why it matters:** real phones, Safari and bad connections are what the tests here can't show.
**Depends on:** 2 · **Effort:** ~10 min to start, then normal use · **Deadline:** one week after the start
**If not done:** no release · **Outcome:** a short list of what went wrong, or nothing
**How:** made-up tasks or your staging data; not your real plan before the release.
- **Phone and tablet:** choose **Disconnect** under "Sync through GitHub". Otherwise GitHub would carry the changes too and
  hide a fault. **Computer:** leave GitHub connected; that tests both together.
- **Computer:** Your data → **Start on this device** → **Copy code**. Save the code in your password manager.
- **Phone and tablet:** Your data → **I have a code** → type or paste it. If asked, choose **Combine**.
- Expected: all three show the same tasks, and "Synced" with the time.

**Already tried by an agent,** 1 Jan 2027, with three Chromium windows (computer, phone and tablet size) against a local
server: the whole table below works. Left for real devices: Safari on iPhone and iPad, what a phone does to an app in the
background, real mobile networks, pasting from a password manager.

Try each of these once during the week:

| Try | Expected |
|---|---|
| Type the code by hand once instead of pasting | Works, also in small letters without dashes |
| Edit on the phone in flight mode, then switch it off | "Not synced yet", then the edit arrives on the others |
| Edit two different tasks on two devices at the same time | Both edits stay |
| Delete a task, tick one off | The same on all devices, and it stays that way |
| Edit on the phone and close the app at once | The edit is on the computer after you open the phone app again, at the latest |
| Last day: **Delete the online copy** on one device | It asks first; the others say the online copy is gone; every device keeps its plan |

**Report back:** what differed, on which device and browser, and about when. Never paste the code.
To undo: **Stop syncing here** on each device; the plan stays on it.

## After the week
| Task | Who | Waits for |
|---|---|---|
| Fix what the week shows | agent | step 3 |
| Neon's review of the encryption | done, 1 Jan 2027: encryption sound, faults in the sync rounds fixed | |
| Privacy text (`privacy.html`) | written; your OK is merging its PR | |
| Test with 10 users (Linear SOL-55) | owner | step 3 |
| Server for the published site (Linear SOL-56) | operator, steps from the agent | SOL-55 |
| Move your own data to a box, or stay on GitHub (the desktop assistant reads it there) | decision | the week |
