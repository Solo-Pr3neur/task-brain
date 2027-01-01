---
type: work
title: "Encrypted sync: plan"
updated: 2027-01-01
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

## Design: code, keys and file (slice 2)
Code: `js/box-crypto.js`. WebCrypto only, no DOM or network. Nothing in the app imports it yet.

**The code.** 26 random characters plus 4 check characters, written as six groups of five:
`01234-56789-ABCDE-FGHJK-MNPQR-S3T5B`.
- The 26 characters hold 130 random bits, too many to guess, so no slow password hashing is needed.
- The alphabet is Crockford base32: no I, L, O or U. Lower case, spaces and dashes don't matter, and O, I and L
  are read as 0, 1 and 1.
- The check is 20 bits of a hash. It misses about one typing error in a million, and a missed one opens an empty
  box, never somebody else's.

**Three values from one code** (HKDF-SHA-256, salt `shijin-box/1`):

| Value | Made from | Who sees it |
|---|---|---|
| Access token, 256 bits | the code, label `access` | device and server, in a header |
| Box id, 256 bits | a hash of the access token | device and server |
| Encryption key, AES-256 | the code, label `encrypt` | the device only |

The server works out the box id from the token it is sent. So it has no permission to store, an id seen in a log
opens nothing, and nobody can claim a box without its token. Knowing the token doesn't help to find the key or the
code. One token allows reading, replacing and deleting: every device of one person can do the same things.

**The file.** `SJB` · format version (1 byte) · nonce (12 bytes) · AES-256-GCM output with its 16-byte tag.
Inside: length (4 bytes) · gzip of `{ rev, plan }` · zeros.
- **Authenticated:** everything. The first 4 bytes as additional data, the rest by GCM itself. The box id isn't
  needed there, because every box has its own key.
- **Nonce:** 12 new random bytes in every `sealPlan` call; callers can't pass one in. A retry must seal again, or
  resend exactly the same bytes. At a save every two seconds for ten years, the chance of one repeat is about
  1 in 6 million million.
- **Size:** padded to eight steps per doubling, at least 4 KiB. That adds at most 1/8 above 32 KiB and hides
  small edits. The server still sees roughly how big a plan is.
- **Version:** another format version gives its own error ("reload to update"). A new format also gets new labels
  for its keys. The plan's own `version` is inside; the `refuseNewer` rule must be applied after opening.
- A wrong code and a damaged file give the same error; GCM can't tell them apart. A file that opens but holds no
  plan, and a browser that is too old, have errors of their own, so nobody doubts a good code.
- **Browsers:** Safari and iOS from 16.4, Firefox from 113. The app asks `supported()` before it makes or shows a code.

**What the server can still do**

| It can | Can the app tell? |
|---|---|
| See the size step, times, IP addresses, and which requests belong to one box | No. The privacy text says so |
| Refuse service, or lose or delete the box | Yes, on a device that has synced before. A joining device can't tell it from another code |
| Hand back an old copy | Yes, on a device that has seen a newer one. A joining device can't tell |
| Hold back updates, so everything looks unchanged | No. The app can only show when the last change arrived |
| Show two devices different histories | Partly: only when a device gets a lower number, or the same number with other contents |
| Change or make up contents | Yes, the file doesn't open. By changing the version byte it can cause "may need an update" |

Someone with the access token (not the code) could download the encrypted file, put an old one back, overwrite it or
delete it, but not read or write a plan. The token can't be changed without a new code.

Each file holds a save number, `rev`: one higher than the highest this device has seen. A device remembers the number
and a hash of the newest file it has fully taken in or saved (`markOf`, `compareMarks`).

**Rules for connecting the app (slice 4)**
- **Always merge what arrives,** also without unsaved edits and also after `newer`. A higher number doesn't prove that
  the file contains this device's last save: after a restored backup, or with a dishonest server, replacing would
  lose edits silently. (`ghPull` replaces in that case; box sync must not.)
- After `old` or `split`: merge, save with a number above the highest one seen, and tell the user.
- Merging forgets deletions after 90 days. A device that was away longer stops and asks: use the other plan (its own is
  kept as an undo copy), or combine, which may bring deleted tasks back.
- **The remembered number never goes down.** It changes only after a confirmed save, or after a received plan is
  merged and stored. After a lost answer, fetch again; finding one's own file as `newer` is harmless.
- A box that exists but doesn't open is never treated as empty: saving stops. For `cannot-open` and `bad-contents` the
  user can choose "replace it with the plan on this device".
- Only "start syncing" creates a box. A device that has synced before and finds no box asks what to do, so a deleted
  box doesn't come back by itself.
- "Delete my data" ends the code. Syncing again makes a new one.
- **Lost device:** make a new code and box, delete the old box, and join every other device again. One device can't be
  removed on its own, and the plan already on the lost one stays readable there.
- The code stays on the device so it can be shown again. Anyone who can use the unlocked device can read it, and so
  can any script in the page. SheetJS, from `cdn.sheetjs.com`, is locked to one exact file (`integrity` in `index.html`):
  after an update of it, the hash has to change too.
- The page itself comes from our host: whoever controls that could serve code that reads plans. Encryption protects
  against the sync server, not against a changed app. The privacy text must not promise more.
- Staging and the published site use separate servers and storage, so a real code can't reach a real box from staging.
- QR code: plain text or a URL fragment, never a URL path or query, which would be sent to the host.
- `refuseNewer` applies after opening, as for GitHub.

**Review:** Claude Opus, 31 Dec 2026: sound, with fixes, all made here or written as rules above. Gemini 4 Neon,
1 Jan 2027, also over `js/box-sync.js` and the server: no finding in the encryption; four faults in the sync rounds (an
answer carried out twice after a failed save, an old-copy warning nobody saw, a damaged box without a way out, rounds
that went on after switching off), all fixed, each with a test.

## Design: in the app (slice 4)
`js/box-sync.js` does the syncing, `js/box-ui.js` the part of the data panel. `SERVERS` in `js/box-sync.js`
lists the addresses that have a server: `localhost` and the staging site. The published site has none.
- **When it syncs:** at start, 3 seconds after an edit, when the app is opened again or left with something unsent, when
  the network is back, and every 5 minutes while it is open. After a failure, again after a minute.
- **Sends only when something differs** (`samePlan` in `js/merge.js`), so devices don't keep answering each other.
- **Joining:** a device with tasks or notes asks "combine" or "use the other plan" (with Undo); an empty one just takes it.
- **A new box** is made only by "Start on this device" (`tb-box-new` marks a start that isn't confirmed yet).
- **Next to GitHub:** both can be on. What one brings in, the other sends on.
- **Without the QR code** in the first version (owner, 31 Dec 2026): the code is typed or pasted.

To try it on one computer: `cd server && npm run dev`, then `python3 -m http.server 8000` in the repo, and open
`http://localhost:8000` in two browsers. Only `localhost`, not `127.0.0.1`.

## Slices
1. **Save a copy / Load a copy.** Done (#58): `js/copy.js`.
2. **Encryption and code,** as a separate module with fixed test values. Neon (Gemini 4) reviews it before
   anything uses it.
3. **Server,** run locally with tests: two devices writing at once, wrong code, too large, deleted box.
4. **Connect the app.** Done, on `localhost` and the staging site: "Use on another device", recovery code, "Sync now", "Delete my data".
   GitHub sync keeps working next to it.
5. **Staging trial** on three devices for a week: [steps](2026-12-31-box-staging.md). `server/deploy.mjs` puts the server online.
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
- **EU:** `BOX_JURISDICTION` must say `eu` online, from the first real box on: changing it later gives every box another
  address. Cloudflare's local runtime can't do that, so local runs say `none`; without the setting the server refuses
  everything. Box ids are logged outside the EU for billing, whatever the setting.
- **Trial on Cloudflare,** 31 Dec 2026, on the owner's account: going online, making, reading and deleting a box, two
  saves at once and another token all worked with boxes in the EU, on the free plan. The trial server was removed.
- **Login for Wrangler:** `account:read user:read workers_scripts:write` is enough to go online. `wrangler delete` removes the
  server with it too, but then ends with an error, because it also looks for containers and KV data.
- **Deleted data:** Cloudflare can restore a box to any point in the past 30 days. Its docs don't say whether that
  also holds after a deletion, so the privacy text should say "gone from our server at once, from Cloudflare's
  backups within 30 days" unless Cloudflare confirms otherwise.
- **Free plan:** 5 GB in total, 100,000 requests a day. Past a daily limit, sync stops until midnight UTC; the app
  keeps working on the device.

## Open
- Whether the owner's own data moves to a box: the desktop assistant reads it from the GitHub repo today.
- QR code: after the first version. Drawing and reading one needs code we don't have; ask before adding any.
- Wrangler 4.175.0 brings `ws` 8.23.1, which has known crash bugs. It only runs on the developer's machine, never
  online. The fixed 8.23.4 is newer than our 14-day waiting time; update it from 1 Jan 2027.
