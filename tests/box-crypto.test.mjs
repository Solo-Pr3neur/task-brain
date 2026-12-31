import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCipheriv, createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import {
  supported, newCode, readCode, keysFromCode, boxIdFromToken, paddedSize, sealPlan, openPlan, markOf, compareMarks,
} from '../js/box-crypto.js';

// Expected values were worked out separately in Python (hmac, hashlib, cryptography), not by this module.
const CODE = '01234-56789-ABCDE-FGHJK-MNPQR-S3T5B';
const TOKEN = 'dfb6c1a69712e0e33b1b293b8419129837a688c25647aaa58215948cec46c548';
const BOX_ID = '55b61e50e2c2dda2ccfbecf2882f65e99acc06b0313d6eed0980190dae674cdf';
const KEY = 'fd5ea4fc413612a24b158a7141b1009bf68573634424f45b92f0c514d4d0e1ab';
const PACKED = '1f8b08000000000002ffab562a4a2d53b232d7512ac849cc53b2aa562a4b2d2acecc07320d2d75944a128bb38b95aca2ab95325394ac9412957494f212735381cc0bcb2f6cb8b053e145cf36a5dad8da5a001a82c05b48000000';
const FILE_SHA = '1b8135be669361c741d5bdbd26c2612620c4ec6e53d52e85091637a33ec814ac';
const PLAN = { version: 19, tasks: [{ id: 'a', name: 'Чай 茶' }] };

/** A file with chosen insides, made with Node's own cipher instead of the module. */
function fileWith(plain, version = 1) {
  const header = Buffer.from([0x53, 0x4a, 0x42, version]);
  const nonce = Buffer.from([...Array(12).keys()]);
  const c = createCipheriv('aes-256-gcm', Buffer.from(KEY, 'hex'), nonce);
  c.setAAD(header);
  return new Uint8Array(Buffer.concat([header, nonce, c.update(plain), c.final(), c.getAuthTag()]));
}
function fixedPlain(length = PACKED.length / 2) {
  const plain = Buffer.alloc(4096);
  plain.writeUInt32BE(length);
  Buffer.from(PACKED, 'hex').copy(plain, 4);
  return plain;
}
/** Any JSON, sealed with the fixed key without the module's own checks. */
function fileOf(value) {
  const packed = gzipSync(JSON.stringify(value));
  const plain = Buffer.alloc(4096);
  plain.writeUInt32BE(packed.length);
  packed.copy(plain, 4);
  return fileWith(plain);
}
/** Run with chosen "random" bytes 0, 1, 2 … */
async function withFixedRandom(run) {
  const real = crypto.getRandomValues;
  crypto.getRandomValues = a => { a.forEach((_, i) => { a[i] = i; }); return a; };
  try { return await run(); } finally { crypto.getRandomValues = real; }
}
const code = c => e => e.name === 'BoxError' && e.code === c;

test('a code gives the same id, token and key everywhere (fixed values)', async () => {
  const k = await keysFromCode(CODE);
  assert.equal(k.accessToken, TOKEN);
  assert.equal(k.boxId, BOX_ID);
  assert.equal(await boxIdFromToken(TOKEN), BOX_ID);
  assert.equal(k.key.extractable, false);
});

test('a file from outside the module opens (fixed values)', async () => {
  const file = fileWith(fixedPlain());
  assert.equal(createHash('sha256').update(file).digest('hex'), FILE_SHA);
  assert.deepEqual(await openPlan((await keysFromCode(CODE)).key, file), { rev: 7, plan: PLAN });
});

test('new codes are well formed and differ', async () => {
  const codes = await Promise.all(Array.from({ length: 200 }, newCode));
  assert.equal(new Set(codes).size, 200);
  for (const c of codes) {
    assert.match(c, /^([0-9A-HJKMNP-TV-Z]{5}-){5}[0-9A-HJKMNP-TV-Z]{5}$/);
    assert.equal(await readCode(c), c);
  }
});

test('typing a code: case, spaces, dashes and look-alikes are forgiven', async () => {
  assert.equal(await readCode(` ${CODE.toLowerCase().replaceAll('-', ' ')}\n`), CODE);
  assert.equal(await readCode(CODE.replaceAll('-', '–')), CODE);
  assert.equal(await readCode(CODE.replace('01', 'oL')), CODE);
  assert.equal(await readCode('\u200e' + CODE.replaceAll('-', '\u2212') + '\u200b\u00ad'), CODE);
});

test('typing errors are caught: every single wrong character and every swapped pair', async () => {
  const chars = CODE.replaceAll('-', '');
  for (let i = 0; i < chars.length; i++) {
    for (const wrong of '0123456789ABCDEFGHJKMNPQRSTVWXYZ') {
      if (wrong === chars[i]) continue;
      await assert.rejects(readCode(chars.slice(0, i) + wrong + chars.slice(i + 1)), code('bad-code'));
    }
    if (i && chars[i] !== chars[i - 1]) {
      await assert.rejects(readCode(chars.slice(0, i - 1) + chars[i] + chars[i - 1] + chars.slice(i + 1)), code('bad-code'));
    }
  }
  for (const bad of ['', null, undefined, chars.slice(1), chars + '0', chars.replace('A', 'U'), chars.replace('A', '!')]) {
    await assert.rejects(readCode(bad), code('bad-code'));
  }
});

test('an error never repeats what was typed', async () => {
  const long = CODE.replaceAll('-', '');
  for (const typed of ['SECRET-THING', '1' + long.slice(1), long.replace('A', '!')]) {
    await assert.rejects(readCode(typed), e => {
      const chars = typed.replaceAll('-', '');
      for (let i = 0; i + 4 <= chars.length; i++) assert.ok(!e.message.toUpperCase().includes(chars.slice(i, i + 4)));
      return e.code === 'bad-code';
    });
  }
});

test('every random byte is used, in the code and in the nonce', async () => {
  // Bytes 0-25 are the first 26 letters of the alphabet: exactly the fixed code.
  assert.equal(await withFixedRandom(newCode), CODE);
  const { key } = await keysFromCode(CODE);
  const file = await withFixedRandom(() => sealPlan(key, 7, PLAN));
  assert.deepEqual([...file.slice(4, 16)], [...Array(12).keys()]);
});

test('a browser that is too old is told so, and the code is not blamed', async () => {
  const { key } = await keysFromCode(CODE);
  const file = await sealPlan(key, 1, PLAN);
  assert.equal(supported(), true);
  for (const name of ['CompressionStream', 'DecompressionStream']) {
    const real = globalThis[name];
    globalThis[name] = undefined;
    try {
      assert.equal(supported(), false);
      for (const run of [newCode, () => readCode(CODE), () => sealPlan(key, 1, PLAN), () => openPlan(key, file)]) {
        await assert.rejects(run(), code('unsupported'));
      }
    } finally { globalThis[name] = real; }
  }
});

test('seal and open; the same plan never gives the same file', async () => {
  const { key } = await keysFromCode(await newCode());
  const a = await sealPlan(key, 42, PLAN);
  const b = await sealPlan(key, 42, PLAN);
  assert.deepEqual(await openPlan(key, a), { rev: 42, plan: PLAN });
  assert.notDeepEqual(a.slice(4, 16), b.slice(4, 16), 'nonce');
  assert.notDeepEqual(a.slice(16), b.slice(16));
});

test('nothing readable is left in the file', async () => {
  const { key } = await keysFromCode(CODE);
  const text = Buffer.from(await sealPlan(key, 1, PLAN)).toString('latin1');
  // gzip's first three bytes: two alone turn up by chance in random bytes about once in 50 runs.
  assert.ok(!text.includes('tasks') && !text.includes('\x1f\x8b\x08'));
});

test('another code does not open it', async () => {
  const file = await sealPlan((await keysFromCode(CODE)).key, 1, PLAN);
  await assert.rejects(openPlan((await keysFromCode(await newCode())).key, file), code('cannot-open'));
});

test('any changed byte is refused', async () => {
  const { key } = await keysFromCode(CODE);
  const file = await sealPlan(key, 1, PLAN);
  for (let i = 0; i < file.length; i++) {
    const bad = file.slice();
    bad[i] ^= 1;
    await assert.rejects(openPlan(key, bad), code(i < 3 ? 'not-a-box' : i === 3 ? 'newer-format' : 'cannot-open'));
  }
});

test('cut-off and extended files are refused', async () => {
  const { key } = await keysFromCode(CODE);
  const file = await sealPlan(key, 1, PLAN);
  for (const n of [0, 3]) await assert.rejects(openPlan(key, file.slice(0, n)), code('not-a-box'));
  for (const n of [4, 15, 16, 31, 32, 35, 36, file.length - 1]) {
    await assert.rejects(openPlan(key, file.slice(0, n)), code('cannot-open'));
  }
  await assert.rejects(openPlan(key, new Uint8Array([...file, 0])), code('cannot-open'));
});

test('an unknown format version is named as such, and the version is authenticated', async () => {
  const { key } = await keysFromCode(CODE);
  await assert.rejects(openPlan(key, fileWith(fixedPlain(), 2)), code('newer-format'));
  const relabelled = fileWith(fixedPlain(), 2);
  relabelled[3] = 1;
  await assert.rejects(openPlan(key, relabelled), code('cannot-open'));
});

test('a file that opens but holds no plan is refused, and the code is not blamed', async () => {
  const { key } = await keysFromCode(CODE);
  for (const length of [0, 10, 5000, 0xffffffff]) {
    await assert.rejects(openPlan(key, fileWith(fixedPlain(length))), code('bad-contents'));
  }
  await assert.rejects(openPlan(key, fileWith(Buffer.alloc(2))), code('bad-contents'));
  assert.equal((await openPlan(key, fileOf({ rev: 1, plan: {} }))).rev, 1);
  for (const inside of [{ rev: 0, plan: {} }, { rev: '1', plan: {} }, { plan: {} }, { rev: 1 }, { rev: 1, plan: [] }, { rev: 1, plan: null }, null, 3]) {
    await assert.rejects(openPlan(key, fileOf(inside)), code('bad-contents'));
  }
});

test('only a plan with a real save number can be sealed', async () => {
  const { key } = await keysFromCode(CODE);
  for (const rev of [0, -1, 1.5, NaN, undefined, '1', 2 ** 53]) await assert.rejects(sealPlan(key, rev, PLAN), code('bad-input'));
  for (const plan of [null, undefined, [], 'x']) await assert.rejects(sealPlan(key, 1, plan), code('bad-input'));
  const loop = {};
  loop.self = loop;
  await assert.rejects(sealPlan(key, 1, loop), code('bad-input'));
  await assert.rejects(openPlan(key, (await sealPlan(key, 1, PLAN)).buffer), code('bad-input'));
});

test('a large plan survives and shrinks', async () => {
  const { key } = await keysFromCode(CODE);
  const plan = { version: 19, tasks: Array.from({ length: 20000 }, (_, i) => ({ id: 't' + i, name: `Made-up task ${i} ✓`, note: 'x'.repeat(i % 300) })) };
  const size = JSON.stringify(plan).length;
  assert.ok(size > 3e6);
  const file = await sealPlan(key, 1, plan);
  assert.ok(file.length < size / 4);
  assert.deepEqual((await openPlan(key, file)).plan, plan);
});

test('sizes come in steps: at most an eighth extra once past the smallest steps', async () => {
  assert.equal(paddedSize(1), 4096);
  assert.equal(paddedSize(4096), 4096);
  assert.equal(paddedSize(4097), 8192);
  for (let n = 32768; n < 5e6; n = Math.ceil(n * 1.013)) {
    const p = paddedSize(n);
    assert.ok(p >= n && p <= n * 1.125, `${n} -> ${p}`);
  }
  const { key } = await keysFromCode(CODE);
  // crypto gives at most 64 KiB a call; four of them land where the steps are 16 or 32 KiB.
  const noise = Array.from({ length: 4 }, () => Buffer.from(crypto.getRandomValues(new Uint8Array(50000))).toString('hex')).join('');
  const big = await sealPlan(key, 1, { noise });
  const inside = big.length - 4 - 12 - 16;
  assert.ok(inside > 200000 && inside % 16384 === 0, String(inside));
  const one = await sealPlan(key, 1, PLAN);
  const two = await sealPlan(key, 2, { ...PLAN, tasks: [...PLAN.tasks, { id: 'b', name: 'Second' }] });
  assert.equal(one.length, two.length);
});

test('an old copy, or two histories with the same number, is noticed', async () => {
  const { key } = await keysFromCode(CODE);
  const mark = async rev => markOf(await sealPlan(key, rev, PLAN), rev);
  const five = await mark(5);
  assert.equal(compareMarks(null, five), 'first');
  assert.equal(compareMarks(five, five), 'same');
  assert.equal(compareMarks(five, await mark(6)), 'newer');
  assert.equal(compareMarks(five, await mark(4)), 'old');
  assert.equal(compareMarks(five, await mark(5)), 'split');
});
