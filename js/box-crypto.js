/**
 * Encrypted box: the recovery code, the keys made from it, and the sealed file.
 * No DOM, no network, no storage. Design and limits: docs/work/2026-12-31-encrypted-sync.md.
 */
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'; // Crockford base32: no I, L, O, U
const SECRET_CHARS = 26; // 130 random bits
const CHECK_CHARS = 4; // 20 bits, only against typing errors
const MAGIC = [0x53, 0x4a, 0x42]; // "SJB"
const FORMAT = 1;
const HEADER_BYTES = 4;
const NONCE_BYTES = 12;
const TAG_BYTES = 16;
const LENGTH_BYTES = 4;
const MIN_STEP = 4096;

const utf8 = s => new TextEncoder().encode(s);

/** `code` is for the app to act on; the message is for logs and never holds the code or the plan. */
export class BoxError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'BoxError';
    this.code = code; // 'bad-code' | 'not-a-box' | 'newer-format' | 'cannot-open' | 'bad-input'
  }
}

async function sha256(bytes) {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
}
function hex(bytes) {
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
}

/* ---------- recovery code ---------- */

async function checkChars(secret) {
  const h = await sha256(utf8('shijin-code/1|' + secret));
  const bits = (h[0] << 12) | (h[1] << 4) | (h[2] >> 4);
  return [15, 10, 5, 0].map(shift => ALPHABET[(bits >> shift) & 31]).join('');
}

function group(chars) {
  return chars.match(/.{5}/g).join('-');
}

/** A new code: 30 characters in six groups of five. */
export async function newCode() {
  const secret = Array.from(crypto.getRandomValues(new Uint8Array(SECRET_CHARS)), b => ALPHABET[b & 31]).join('');
  return group(secret + await checkChars(secret));
}

/** What someone typed → the code as we write it. Forgives case, spaces, dashes, and O/0, I/L/1. */
export async function readCode(typed) {
  const chars = String(typed ?? '').toUpperCase().replace(/[\s\p{Pd}]/gu, '').replace(/O/g, '0').replace(/[IL]/g, '1');
  if (chars.length !== SECRET_CHARS + CHECK_CHARS) throw new BoxError('bad-code', 'The code has the wrong length.');
  if ([...chars].some(c => !ALPHABET.includes(c))) throw new BoxError('bad-code', 'The code has a character that is never used.');
  if (await checkChars(chars.slice(0, SECRET_CHARS)) !== chars.slice(SECRET_CHARS)) {
    throw new BoxError('bad-code', 'The code has a typing error.');
  }
  return group(chars);
}

/* ---------- keys ---------- */

/**
 * The code → { boxId, accessToken, key }.
 * accessToken goes to the server, which works out boxId from it. `key` never leaves the device.
 */
export async function keysFromCode(typed) {
  const secret = (await readCode(typed)).replace(/-/g, '').slice(0, SECRET_CHARS);
  const base = await crypto.subtle.importKey('raw', utf8(secret), 'HKDF', false, ['deriveBits', 'deriveKey']);
  const hkdf = info => ({ name: 'HKDF', hash: 'SHA-256', salt: utf8('shijin-box/1'), info: utf8(info) });
  const accessToken = hex(new Uint8Array(await crypto.subtle.deriveBits(hkdf('access'), base, 256)));
  const key = await crypto.subtle.deriveKey(hkdf('encrypt'), base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  return { boxId: await boxIdFromToken(accessToken), accessToken, key };
}

/** The server does the same: whoever has the token has the box, and the id alone opens nothing. */
export async function boxIdFromToken(accessToken) {
  return hex(await sha256(utf8('shijin-box-id/1|' + accessToken)));
}

/* ---------- sealed file ---------- */

async function pipe(bytes, transform) {
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(transform)).arrayBuffer());
}

/** Round up to one of eight steps per doubling (at least 4 KiB): small edits don't show, at most 1/8 extra. */
export function paddedSize(n) {
  const step = Math.max(MIN_STEP, 2 ** (Math.floor(Math.log2(Math.max(n, 1))) - 3));
  return Math.ceil(n / step) * step;
}

const isRev = n => Number.isSafeInteger(n) && n > 0;
const isPlan = p => !!p && typeof p === 'object' && !Array.isArray(p);

/** Plan and its save number → bytes for the server. Every call draws a new nonce. */
export async function sealPlan(key, rev, plan) {
  if (!isRev(rev) || !isPlan(plan)) throw new BoxError('bad-input', 'Nothing valid to seal.');
  const packed = await pipe(utf8(JSON.stringify({ rev, plan })), new CompressionStream('gzip'));
  const plain = new Uint8Array(paddedSize(LENGTH_BYTES + packed.length));
  new DataView(plain.buffer).setUint32(0, packed.length);
  plain.set(packed, LENGTH_BYTES);

  const header = Uint8Array.of(...MAGIC, FORMAT);
  const nonce = crypto.getRandomValues(new Uint8Array(NONCE_BYTES));
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce, additionalData: header }, key, plain));
  const file = new Uint8Array(HEADER_BYTES + NONCE_BYTES + cipher.length);
  file.set(header);
  file.set(nonce, HEADER_BYTES);
  file.set(cipher, HEADER_BYTES + NONCE_BYTES);
  return file;
}

/** Bytes from the server → { rev, plan }. Throws a BoxError; never returns part of a plan. */
export async function openPlan(key, file) {
  if (!(file instanceof Uint8Array) || file.length < HEADER_BYTES || MAGIC.some((b, i) => file[i] !== b)) {
    throw new BoxError('not-a-box', 'This is not a sealed Shijin file.');
  }
  if (file[3] !== FORMAT) throw new BoxError('newer-format', `Unknown file format ${file[3]}.`);
  const cannotOpen = () => new BoxError('cannot-open', 'Wrong code, or the file was changed or cut off.');
  if (file.length < HEADER_BYTES + NONCE_BYTES + TAG_BYTES + LENGTH_BYTES) throw cannotOpen();
  try {
    const plain = new Uint8Array(await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: file.slice(HEADER_BYTES, HEADER_BYTES + NONCE_BYTES), additionalData: file.slice(0, HEADER_BYTES) },
      key, file.slice(HEADER_BYTES + NONCE_BYTES),
    ));
    const length = new DataView(plain.buffer).getUint32(0);
    if (length > plain.length - LENGTH_BYTES) throw cannotOpen();
    const text = await pipe(plain.slice(LENGTH_BYTES, LENGTH_BYTES + length), new DecompressionStream('gzip'));
    const { rev, plan } = JSON.parse(new TextDecoder().decode(text));
    if (!isRev(rev) || !isPlan(plan)) throw cannotOpen();
    return { rev, plan };
  } catch (e) {
    throw cannotOpen();
  }
}

/* ---------- old copies ---------- */

/** What a device remembers about the last file it read or wrote: { rev, print }. */
export async function markOf(file, rev) {
  return { rev, print: hex(await sha256(file)) };
}

/**
 * Compare what the server returned with what this device remembers.
 * 'first' nothing to compare with · 'same' · 'newer' · 'old' an earlier copy came back ·
 * 'split' the same save number with other contents. After 'old' or 'split': merge, never replace.
 */
export function compareMarks(remembered, received) {
  if (!remembered) return 'first';
  if (received.rev > remembered.rev) return 'newer';
  if (received.rev < remembered.rev) return 'old';
  return received.print === remembered.print ? 'same' : 'split';
}
