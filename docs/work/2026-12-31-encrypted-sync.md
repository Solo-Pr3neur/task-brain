---
type: work
title: "Encrypted sync: plan"
updated: 2026-12-31
expires: 2027-03-31
---

# Encrypted sync: plan

Goal: anyone can open the app and start, and have their plan on phone, computer and tablet, without an account
and without us being able to read it.

## Decided (owner, 31 Dec 2026)
- One encrypted box per person. The server stores a file it can't read and never sees the key.
- No account. A second device joins by QR code or by typing the recovery code.
- Whoever loses every device and the code loses the data. Three protections: the code is shown when a second
  device is added, any working device can show it again, and "Save a copy" downloads a backup at any time.
- Usage data only with consent, and never any text from the plan. Crash reports stay redacted.
- Server on Cloudflare until there are enough users to justify a server of our own (Hetzner). It does three things
  only, so moving it later stays easy.
- Not Dropbox: it needs an account there and may ask people to reconnect.
- Paid features wait until people ask for them. A cloud assistant gets the one task it is asked to do.

## How it fits the app
`js/merge.js` already merges two copies record by record on the device, and `js/sync.js` already does "read, merge,
write if nobody else wrote, else retry" against GitHub. The box needs the same two calls, so GitHub sync and box
sync can share that code and differ only in where the file is and whether it is encrypted.

- **Recovery code:** random, made on the device. The box id, the write permission and the encryption key are all
  derived from it, separately, so the server learns the first two and nothing about the third.
- **Server:** `GET box` returns the file and its version; `PUT box` replaces it only when the version still matches
  (otherwise the device merges again); `DELETE box` removes it. Size and rate limits, no request bodies in logs.
- **The server can still see:** that a box exists, its size, when it changes, and the IP address of a request.
  The privacy text has to say so.

## Slices
1. **Save a copy / Load a copy.** Done (#58): `js/copy.js`.
2. **Encryption and code,** as a separate module with fixed test values. Neon (Gemini 4) reviews it before
   anything uses it.
3. **Server,** run locally with tests: two devices writing at once, wrong code, too large, deleted box.
4. **Connect the app:** "Use on another device", QR code, recovery code, "Sync now", "Delete my data".
   GitHub sync keeps working next to it.
5. **Staging trial** with the owner's staging data on three devices for a week.
6. **Release,** with a privacy text.

## Design: server (slice 3)
Code: `server/worker.js`, one Cloudflare Worker and one SQLite Durable Object per box. Not online. The rules
are tested with stand-ins (`tests/box-server.test.mjs`, part of the normal tests) and again in Cloudflare's local
runtime (`cd server && npm install && npm test`, no account needed). Wrangler is a development tool in `server/` only
(owner, 31 Dec 2026).

Everything is on `/box`, with the access token as `Authorization: Bearer`. The server hashes the token to find the
box, so no id or token is ever in a URL.

| Call | Answer |
|---|---|
| `GET` | 200 with the file and its `Box-Version`, or 404 |
| `PUT` with `Box-Version: new` | 201, or 409 if the box exists |
| `PUT` with the version last read | 200 and the new version · 409 someone else saved, merge again · 404 the box is gone |
| `DELETE` | 204, also when there was nothing |

Others: 400 empty file · 401 no valid token · 403 another website · 413 too large · 428 no version · 429 too many
requests · 503 failure.
- **Versions are random,** so a deleted and re-made box never matches a version from before.
- **Stored per box:** the file, its version and the day it was last used. No token or address.
- **Unused boxes** are removed after 12 months (owner, 31 Dec 2026). Reading counts as use. The check runs every
  30 days, so removal comes 12 to 13 months after the last use. A device that still has the plan can put it back.
- **Limits:** 2 MB a file; per minute 300 requests per address, 120 per box and 5 new boxes per address. Cloudflare
  counts these per location and roughly, so they slow abuse down but aren't exact.
- **Logs:** Cloudflare's request logs are switched off; the code logs only the kind of error.
- **EU:** `BOX_JURISDICTION` must say `eu` online. Cloudflare's local runtime can't do that, so local runs say `none`;
  without the setting the server refuses everything. The EU path itself is therefore untested until the trial.
- **Deleted data:** Cloudflare can restore a box to any point in the past 30 days. Its docs don't say whether that
  also holds after a deletion, so the privacy text should say "gone from our server at once, from Cloudflare's
  backups within 30 days" unless Cloudflare confirms otherwise.
- **Free plan:** 5 GB in total, 100,000 requests a day. Past a daily limit, sync stops until midnight UTC; the app
  keeps working on the device.

## Open
- Whether Cloudflare's EU data location works on the free plan. Checked again on 31 Dec 2026: the docs name no plan
  either way, so only a trial or Cloudflare can tell. It must be settled before the first real box, because changing
  it later gives every box another address. Box ids are logged outside the EU for billing, whatever the setting.
- Whether the owner's own data moves to a box: the desktop assistant reads it from the GitHub repo today.
- QR code: drawing and reading one needs code we don't have; no new dependency without asking.
- Wrangler 4.175.0 brings `ws` 8.23.1, which has known crash bugs. It only runs on the developer's machine, never
  online. The fixed 8.23.4 is newer than our 14-day waiting time; update it from 1 Jan 2027.
- Data version: a box can be newer than the app on another device. GitHub sync already refuses to save over newer
  data (`refuseNewer` in `js/sync.js`); the box needs the same.
