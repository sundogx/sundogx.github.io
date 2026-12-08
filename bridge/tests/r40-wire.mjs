// (round 40 srv40) Size of the table's state messages, as sent and on the wire. Plays one board at a private table
// (strangers mode) with three robots, the script playing South, and prints the JSON bytes of each state message and
// the bytes after permessage-deflate with context takeover (what browsers and Cloudflare negotiate; checked on the
// live Worker: "Sec-WebSocket-Extensions: permessage-deflate; client_max_window_bits=15").
//   BRIDGE_URL=http://localhost:8787 node tests/r40-wire.mjs
// Round 40: 59 messages, JSON avg 1.9 KB (max 3.0 KB), on the wire avg ~73 B (max ~210 B): repeated fields cost
// almost nothing, so a diff protocol would not pay.
import { createRequire } from 'node:module';
import zlib from 'node:zlib';
const { playTurn } = createRequire(import.meta.url)('../js/engine.js');
const BASE = process.env.BRIDGE_URL || 'http://localhost:8787', WS = BASE.replace(/^http/, 'ws');
const sec = s => s.padEnd(20, 'x'), sleep = ms => new Promise(r => setTimeout(r, ms)), ORDER = ['N', 'E', 'S', 'W'];
const res = await fetch(BASE + '/api/tables', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ secret: sec('wire'), name: 'Wire', tableName: 'wire', priv: true }) });
const { code } = await res.json();
const ws = new WebSocket(`${WS}/api/table/${code}/ws`), msgs = [];
let st = null;
ws.onmessage = e => { if (e.data === 'pong') return; const m = JSON.parse(e.data); if (m.type === 'state') { msgs.push(e.data); st = m.t; } };
await new Promise(r => { ws.onopen = r; });
const act = (n, ...a) => ws.send(JSON.stringify({ type: 'act', name: n, args: a }));
ws.send(JSON.stringify({ type: 'hello', secret: sec('wire'), name: 'Wire' })); await sleep(300);
act('settings', { friends: false }); for (const s of ['N', 'E', 'W']) act('robot', s); act('sit', 'S'); await sleep(300);
act('next');
for (let g = 0; g < 8000 && !(st && st.board === 1 && st.phase === 'done'); g++) {
  await sleep(25);
  if (!st || !st.board) continue;
  if (st.phase === 'auction') { if (ORDER[(ORDER.indexOf(st.dealer) + st.auction.length) % 4] === 'S') { act('call', 'P'); await sleep(150); } continue; }
  if (st.phase !== 'play') continue;
  if (st.claim) { act('respond', 'S', true); await sleep(150); continue; }
  const seat = playTurn(st.play, st.contract), d = st.contract.declarer, dummy = ORDER[(ORDER.indexOf(d) + 2) % 4];
  if ((seat === dummy ? d : seat) !== 'S') continue;
  const ps = new Set(st.play.tricks.flatMap(t => t.cards.map(c => c.card)));
  let h = st.hands[seat].filter(x => !x.startsWith('?') && !ps.has(x));
  const last = st.play.tricks[st.play.tricks.length - 1];
  if (last && last.cards.length < 4) { const f = h.filter(x => x[0] === last.cards[0].card[0]); if (f.length) h = f; }
  act('card', seat, h[0]); await sleep(150);
}
ws.close();
const d = zlib.createDeflateRaw({ windowBits: 15 }), wire = [];
for (const m of msgs) {
  const parts = []; const on = c => parts.push(c); d.on('data', on);
  d.write(m); await new Promise(r => d.flush(zlib.constants.Z_SYNC_FLUSH, r)); d.off('data', on);
  wire.push(parts.reduce((a, c) => a + c.length, 0));
}
const raw = msgs.map(m => m.length), sum = a => a.reduce((x, y) => x + y, 0);
console.log(`board ${st && st.board} ${st && st.phase}: ${msgs.length} state messages, JSON avg ${Math.round(sum(raw) / raw.length)} B (max ${Math.max(...raw)}), wire avg ${Math.round(sum(wire) / wire.length)} B (max ${Math.max(...wire.slice(1))}, first ${wire[0]})`);
process.exit(0);
