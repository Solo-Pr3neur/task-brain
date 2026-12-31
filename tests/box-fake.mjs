import assert from 'node:assert/strict';
import worker, { Box } from '../server/worker.js';

// Stand-ins for Cloudflare's storage and limiters, so the rules run in Node. They don't prove how the real
// runtime orders two requests; server/runtime.test.mjs does.
export const ORIGIN = 'http://localhost:8000';
export const A = 'a'.repeat(64);

export function server(limits = {}) {
  const objects = new Map();
  const asked = [];
  const namespace = {
    idFromName: name => name,
    get: id => {
      if (!objects.has(id)) {
        const data = new Map();
        const storage = {
          kv: { get: k => structuredClone(data.get(k)), put: (k, v) => { data.set(k, structuredClone(v)); } },
          deleteAll: async () => { data.clear(); object.alarmAt = null; },
          setAlarm: async at => { object.alarmAt = at; },
        };
        const object = { data, alarmAt: null, box: new Box({ storage }) };
        objects.set(id, object);
      }
      return { fetch: (url, init) => objects.get(id).box.fetch(new Request(url, init)) };
    },
  };
  const limiter = name => {
    const used = new Map();
    return { limit: async ({ key }) => {
      asked.push([name, key]);
      used.set(key, (used.get(key) || 0) + 1);
      return { success: used.get(key) <= (limits[name] ?? Infinity) };
    } };
  };
  const env = {
    ALLOWED_ORIGINS: `https://example.test, ${ORIGIN}`,
    BOX_JURISDICTION: 'eu',
    BOXES: { jurisdiction: where => { assert.equal(where, 'eu'); return namespace; } },
    LIMIT_ADDRESS: limiter('address'), LIMIT_BOX: limiter('box'), LIMIT_NEW: limiter('new'),
  };
  const call = (method, { token = A, version, body, headers = {}, path = '/box' } = {}) => worker.fetch(new Request('https://server.test' + path, {
    method, body, duplex: body instanceof ReadableStream ? 'half' : undefined,
    headers: { Origin: ORIGIN, 'CF-Connecting-IP': '192.0.2.1', ...(token && { Authorization: `Bearer ${token}` }), ...(version && { 'Box-Version': version }), ...headers },
  }), env);
  return { call, env, objects, asked };
}
