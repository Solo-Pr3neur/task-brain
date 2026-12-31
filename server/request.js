/** Reading a request. Apart from worker.js because Cloudflare allows only handlers and classes as its exports. */
export const MAX_BYTES = 2 * 1024 * 1024;

/** Same rule as boxIdFromToken in js/box-crypto.js. */
export async function boxIdFromToken(token) {
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('shijin-box-id/1|' + token));
  return Array.from(new Uint8Array(h), b => b.toString(16).padStart(2, '0')).join('');
}

/** One home connection owns a whole IPv6 /64, so those count as one address. */
export function addressKey(ip) {
  if (!ip || !ip.includes(':')) return ip || 'unknown';
  const start = ip.split('::')[0].split(':').filter(Boolean).slice(0, 4);
  while (start.length < 4) start.push('0');
  return start.map(p => p.toLowerCase().replace(/^0+(?=.)/, '')).join(':');
}

/** The body, or null as soon as it is over the limit; Content-Length alone can't be trusted. */
export async function readBody(request) {
  if (Number(request.headers.get('Content-Length')) > MAX_BYTES) return null;
  const parts = [];
  let size = 0;
  for await (const part of request.body || []) {
    size += part.length;
    if (size > MAX_BYTES) return null;
    parts.push(part);
  }
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const part of parts) { bytes.set(part, at); at += part.length; }
  return bytes;
}
