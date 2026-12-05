// A slow network in front of a local server: a TCP proxy that holds every chunk back `ms` each way (plus up to
// `jitter` ms more, order kept), so HTTP requests and WebSockets (the page, its assets, /api/...) all take about
// 2 x ms per round trip, like play from a distant or poor connection.
//   node tests/lib/lagproxy.mjs <listenPort> <target port or http://host:port> <ms each way> [jitter ms] [handshake round trips]
//   e.g. npx wrangler dev --port 8961   then   node tests/lib/lagproxy.mjs 8962 8961 1150 300
//        BRIDGE_URL=http://localhost:8962 node tests/online.test.mjs      (about 2.3 s round trips, as seen live)
//   import { lagProxy } from './lib/lagproxy.mjs'; const p = await lagProxy({ target: 8961, ms: 1000 }); ... p.close();
// p.ms and p.jitter can be changed while it runs (new chunks use the new values); p.drop() cuts every open connection.
import net from 'node:net';
import { fileURLToPath } from 'node:url';

// handshake: extra round trips before a new connection carries anything (TCP and TLS on a real network: about 2 for
// https/wss; the local hop has neither)
export async function lagProxy({ port = 0, target, ms = 1000, jitter = 0, handshake = 0, host = '127.0.0.1' } = {}) {
  const t = typeof target === 'number' || /^\d+$/.test(String(target)) ? { host: 'localhost', port: +target } : (() => { const u = new URL(target); return { host: u.hostname, port: +u.port || 80 }; })();
  const socks = new Set();
  const p = { ms, jitter, port: 0, close: null };
  // pipe a -> b, each chunk delivered no earlier than its arrival + delay, and never before the chunk before it
  const pipe = (a, b, extra = 0) => {
    // one queue and one timer per direction (separate timers for chunks due at about the same time can fire out of order)
    let last = extra ? Date.now() + extra : 0, timer = null; const q = [];
    const drain = () => {
      timer = null;
      while (q.length && q[0].due <= Date.now()) { const x = q.shift(); if (b.destroyed) continue; if (x.end) b.end(); else b.write(x.d); }
      if (q.length) timer = setTimeout(drain, Math.max(0, q[0].due - Date.now()));
    };
    const push = x => { x.due = last = Math.max(Date.now() + p.ms + Math.random() * p.jitter, last); q.push(x); if (!timer) timer = setTimeout(drain, Math.max(0, x.due - Date.now())); };
    a.on('data', d => push({ d }));
    a.on('end', () => push({ end: true }));
  };
  const server = net.createServer({ allowHalfOpen: true }, c => {
    const s = net.connect({ port: t.port, host: t.host, allowHalfOpen: true });
    socks.add(c); socks.add(s);
    const kill = () => { c.destroy(); s.destroy(); socks.delete(c); socks.delete(s); };
    c.on('error', kill); s.on('error', kill); c.on('close', () => setTimeout(kill, 2 * (p.ms + p.jitter) + 100)); s.on('close', () => setTimeout(kill, 2 * (p.ms + p.jitter) + 100));
    pipe(c, s, handshake * 2 * p.ms); pipe(s, c);
  });
  await new Promise(r => server.listen(port, host, r));
  p.port = server.address().port;
  p.url = `http://localhost:${p.port}`;
  p.drop = () => { for (const x of socks) x.destroy(); socks.clear(); }; // the network drops every open connection (each end sees it close)
  p.close = () => { p.drop(); server.close(); };
  return p;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [port, target, ms = '1000', jitter = '0', handshake = '0'] = process.argv.slice(2);
  if (!port || !target) { console.error('usage: node tests/lib/lagproxy.mjs <listenPort> <target port or url> <ms each way> [jitter ms] [handshake round trips]'); process.exit(2); }
  const p = await lagProxy({ port: +port, target, ms: +ms, jitter: +jitter, handshake: +handshake });
  console.log(`lag proxy on ${p.url} -> ${target}, ${ms} ms each way (+0-${jitter} ms)`);
}
