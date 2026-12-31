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

## Open
- Whether Cloudflare's EU data location works on the free plan; its docs don't say. Check before going online.
- Whether the owner's own data moves to a box: the desktop assistant reads it from the GitHub repo today.
- QR code: drawing and reading one needs code we don't have; no new dependency without asking.
- Boxes nobody opens any more: how long they are kept.
- Data version: a box can be newer than the app on another device. GitHub sync already refuses to save over newer
  data (`refuseNewer` in `js/sync.js`); the box needs the same.
