/**
 * Box server: keeps one encrypted file per person and can't read it.
 * GET / PUT / DELETE on /box, with the access token in the Authorization header. The box id is worked out
 * from the token, so there is no permission to store and no id in a URL. Never log a request.
 * Rules and limits: docs/work/2026-12-31-encrypted-sync.md.
 */
import { addressKey, boxIdFromToken, readBody } from './request.js';

const VERSION_HEADER = 'Box-Version';
const NEW_BOX = 'new';

const answer = (status, body = null, headers = {}) => new Response(body, { status, headers });

async function within(limiter, key) {
  return (await limiter.limit({ key })).success;
}

/** Where boxes live must be said outright: a forgotten setting must not put them outside the EU unnoticed. */
function boxesIn(env) {
  if (env.BOX_JURISDICTION === 'none') return env.BOXES;
  if (env.BOX_JURISDICTION !== 'eu') throw new Error('BOX_JURISDICTION is not set');
  return env.BOXES.jurisdiction('eu');
}

async function handle(request, env) {
  if (new URL(request.url).pathname !== '/box') return answer(404);
  if (!['GET', 'PUT', 'DELETE'].includes(request.method)) return answer(405, null, { Allow: 'GET, PUT, DELETE, OPTIONS' });

  const address = addressKey(request.headers.get('CF-Connecting-IP'));
  if (!await within(env.LIMIT_ADDRESS, address)) return answer(429, null, { 'Retry-After': '60' });

  const token = /^Bearer ([0-9a-f]{64})$/.exec(request.headers.get('Authorization') || '')?.[1];
  if (!token) return answer(401);
  const id = await boxIdFromToken(token);
  if (!await within(env.LIMIT_BOX, id)) return answer(429, null, { 'Retry-After': '60' });

  const headers = {};
  let body;
  if (request.method === 'PUT') {
    const version = request.headers.get(VERSION_HEADER);
    if (!version) return answer(428);
    if (version === NEW_BOX && !await within(env.LIMIT_NEW, address)) return answer(429, null, { 'Retry-After': '60' });
    body = await readBody(request);
    if (!body) return answer(413);
    if (!body.length) return answer(400);
    headers[VERSION_HEADER] = version;
  }
  const boxes = boxesIn(env);
  return boxes.get(boxes.idFromName(id)).fetch('https://box/', { method: request.method, headers, body });
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin');
    // Keeps other websites out. It doesn't stop programs, which can send any origin: the token does that.
    if (!origin || !env.ALLOWED_ORIGINS.split(',').map(o => o.trim()).includes(origin)) return answer(403);
    const cors = {
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Expose-Headers': `${VERSION_HEADER}, Retry-After`,
      Vary: 'Origin',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    };
    if (request.method === 'OPTIONS') {
      return answer(204, null, {
        ...cors,
        'Access-Control-Allow-Methods': 'GET, PUT, DELETE',
        'Access-Control-Allow-Headers': `Authorization, Content-Type, ${VERSION_HEADER}`,
        'Access-Control-Max-Age': '86400',
      });
    }
    let res;
    try {
      res = await handle(request, env);
    } catch (e) {
      // Only the kind of error: its message could hold parts of the request.
      console.error('box request failed', e instanceof Error ? e.name : 'unknown');
      res = answer(503, null, { 'Retry-After': '60' });
    }
    const out = new Response(res.body, res);
    Object.entries(cors).forEach(([k, v]) => out.headers.set(k, v));
    return out;
  },
};

const DAY = 86400000;
const KEEP_DAYS = 366;
const CHECK_DAYS = 30;

/** One box. Holds the file with its version, and the day it was last used: no token, no address. */
export class Box {
  constructor(ctx) {
    this.storage = ctx.storage;
  }

  /** Note the day of use, at most one write a day, and plan the next check. */
  async used() {
    const today = Math.floor(Date.now() / DAY);
    if (this.storage.kv.get('usedDay') === today) return;
    this.storage.kv.put('usedDay', today);
    await this.storage.setAlarm(Date.now() + CHECK_DAYS * DAY);
  }

  /** Cloudflare calls this at the planned time: a box nobody used for a year is removed. */
  async alarm() {
    const usedDay = this.storage.kv.get('usedDay');
    if (usedDay === undefined) return;
    if (Math.floor(Date.now() / DAY) - usedDay >= KEEP_DAYS) await this.storage.deleteAll();
    else await this.storage.setAlarm(Date.now() + CHECK_DAYS * DAY);
  }

  async fetch(request) {
    if (request.method === 'DELETE') {
      await this.storage.deleteAll();
      return answer(204);
    }
    if (request.method === 'GET') {
      const box = this.storage.kv.get('box');
      if (!box) return answer(404);
      await this.used();
      return answer(200, box.bytes, { 'Content-Type': 'application/octet-stream', [VERSION_HEADER]: box.version });
    }
    const expected = request.headers.get(VERSION_HEADER);
    const bytes = new Uint8Array(await request.arrayBuffer());
    // From here to the write there is no await, so two devices can't both pass the check.
    const current = this.storage.kv.get('box');
    if (!current && expected !== NEW_BOX) return answer(404);
    if (current && expected !== current.version) return answer(409);
    // Random, not counted: a box that is deleted and made again must never match an old version.
    const version = crypto.randomUUID();
    this.storage.kv.put('box', { version, bytes });
    await this.used();
    return answer(current ? 200 : 201, null, { [VERSION_HEADER]: version });
  }
}
