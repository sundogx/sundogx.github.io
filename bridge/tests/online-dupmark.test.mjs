// A move sent again after a reconnect (js/net.js RESEND) carries pm, the progress mark it was made at
// (src/table-rules.js progressMark); the server ignores a card, call or next whose mark is not the table's.
// So a first copy that arrives late, after the copy sent again was applied, is not applied as the next move
// (a duplicate pass). Moves without pm (older pages) work as before.
//   BRIDGE_URL=http://localhost:8787 node tests/online-dupmark.test.mjs   (about 10 s; any TEST_ knobs)
const BASE = process.env.BRIDGE_URL || 'http://localhost:8787';
const WS = BASE.replace(/^http/, 'ws');
const sleep = ms => new Promise(r => setTimeout(r, ms));
let failed = 0;
const check = (ok, what) => { console.log((ok ? 'ok   ' : 'FAIL ') + what); if (!ok) failed++; };
const ORDER = ['N', 'E', 'S', 'W'];
const turn = t => t.phase === 'auction' ? ORDER[(ORDER.indexOf(t.dealer) + t.auction.length) % 4] : null;
const mark = t => t.board + ':' + t.auction.length + ':' + t.play.tricks.reduce((n, tr) => n + tr.cards.length, 0);
const BIDS = ['C', 'D', 'H', 'S', 'N'].flatMap((s, i) => [1, 2, 3, 4, 5, 6, 7].map(l => l + s)).sort((a, b) => a[0] - b[0] || 'CDHSN'.indexOf(a[1]) - 'CDHSN'.indexOf(b[1]));
const higher = t => { const last = [...t.auction].reverse().find(a => /^\d/.test(a.call)); return BIDS[last ? BIDS.indexOf(last.call) + 1 : 0]; };
async function client(code, name, secret) {
  const c = { st: null, ws: new WebSocket(`${WS}/api/table/${code}/ws`) };
  c.ws.onmessage = e => { if (e.data !== 'pong') { const m = JSON.parse(e.data); if (m.type === 'state') c.st = m.t; } };
  await new Promise((r, j) => { c.ws.onopen = r; c.ws.onerror = j; });
  c.ws.send(JSON.stringify({ type: 'hello', secret: secret || (name + '-dupmark-secret-').padEnd(24, 'x') + Math.random(), name }));
  c.ping = setInterval(() => c.ws.readyState === 1 && c.ws.send('ping'), 400);
  c.send = o => c.ws.send(JSON.stringify({ type: 'act', ...o }));
  c.until = async (f, ms = 40000) => { for (let i = 0; i < ms / 50; i++) { if (c.st && f(c.st)) return true; await sleep(50); } return false; };
  return c;
}
const HOST = 'dupmark-host-secret-' + Math.random();
const r = await fetch(BASE + '/api/tables', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ secret: HOST, name: 'South', tableName: 'dupmark' }) });
const { code } = await r.json();
const s = await client(code, 'South', HOST), n = await client(code, 'North'), w = await client(code, 'West');
await sleep(500);
s.send({ name: 'sit', args: ['S'] }); await sleep(300);
n.send({ name: 'sit', args: ['N'] }); await sleep(300);
s.send({ name: 'robot', args: ['E'] }); await sleep(300);
w.send({ name: 'sit', args: ['W'] });
// (round 30: West was a robot, and its pass after North's opening 1C and South's pass ended the auction about one run
// in six: board 1's dealer is North. West now bids too, so the auction always comes back to South.)
// North and West bid whenever it is their turn (so the auction never ends with passes); wait for South's turn
const bids = (c, seat) => { const t = c.st; if (t && turn(t) === seat && c.at !== t.auction.length) { c.at = t.auction.length; c.send({ name: 'call', args: [higher(t)] }); } };
const sTurn = () => s.until(t => { bids(n, 'N'); bids(w, 'W'); return turn(t) === 'S'; });
check(await sTurn(), 'South to call'); if (!s.st || turn(s.st) !== 'S') console.log(JSON.stringify(s.st && { seats: s.st.seats, phase: s.st.phase, auction: s.st.auction, dealer: s.st.dealer }));
const pm = mark(s.st), len0 = s.st.auction.length;
s.send({ name: 'call', args: ['P'], pm }); // the copy sent again
check(await s.until(t => t.auction.length > len0), 'a pass with the right mark is applied');
check(await sTurn(), 'South to call again');
const len1 = s.st.auction.length;
s.send({ name: 'call', args: ['P'], pm }); // the first copy, arriving late
await sleep(1500);
check(s.st.auction.length === len1 && turn(s.st) === 'S', 'the late copy with the old mark is ignored (South still to call)');
s.send({ name: 'call', args: ['P'] }); // a page without pm
check(await s.until(t => t.auction.length > len1), 'a call without a mark (older page) is applied');
check(s.st.auction.filter(a => a.by === 'S').length === 2, 'South has exactly two calls');
for (const c of [s, n, w]) { clearInterval(c.ping); c.ws.close(); }
console.log(failed ? `${failed} FAILED` : 'all passed');
process.exit(failed ? 1 : 0);
