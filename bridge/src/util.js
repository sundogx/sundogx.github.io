// Small helpers shared by the HTTP router, the tables and the lobby: JSON answers and bodies, names, ids from
// secrets, Durable Object stubs, random hex and the address group used by the rate limits.

export const json = (obj, status = 200) => new Response(JSON.stringify(obj), {
  status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
});
// The JSON body of a request, read only up to max bytes (a body sent without a length could otherwise be huge):
// the parsed value, or null for too large or not JSON.
export async function readJson(req, max = 4000) {
  if (Number(req.headers.get('content-length')) > max) return null;
  if (!req.body) return null;
  const reader = req.body.getReader(), parts = [];
  let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    n += value.byteLength;
    if (n <= max) parts.push(value); // past max the rest is read and dropped (answering before the body is in upsets some clients)
  }
  if (n > max) return null;
  const buf = new Uint8Array(n); let o = 0;
  for (const p of parts) { buf.set(p, o); o += p.byteLength; }
  try { return JSON.parse(new TextDecoder().decode(buf)); } catch (e) { return null; }
}
export const cleanName = v => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, 20);

export async function idFromSecret(secret) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(secret)));
  return 'u' + [...new Uint8Array(buf)].slice(0, 8).map(b => b.toString(16).padStart(2, '0')).join('');
}
export const tableStub = (env, code) => env.TABLE.get(env.TABLE.idFromName(code));
export const lobbyStub = env => env.LOBBY.get(env.LOBBY.idFromName('lobby'));
// n random bytes as hex
export const hex = n => [...crypto.getRandomValues(new Uint8Array(n))].map(b => b.toString(16).padStart(2, '0')).join('');

// Rate limits count an IPv6 address by its /64 network (one user often holds a whole /64); IPv4 and 'local' as they are.
export function ipGroup(ip) {
  ip = String(ip || '');
  if (!ip.includes(':') || ip === '::1') return ip;
  const v4 = ip.match(/:(\d+\.\d+\.\d+\.\d+)$/); if (v4) return v4[1]; // IPv4-mapped
  const [head, tail] = ip.split('::');
  const a = head ? head.split(':') : [], b = tail ? tail.split(':') : [];
  const parts = tail === undefined ? a : [...a, ...Array(Math.max(0, 8 - a.length - b.length)).fill('0'), ...b];
  return parts.slice(0, 4).map(x => (parseInt(x, 16) || 0).toString(16)).join(':');
}
