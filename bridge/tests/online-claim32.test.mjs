// Round 32 (claim32): a claim the robots can't settle in one search is worked out over several alarms
// (src/table-room.js claimThink) and then answered: a true claim is accepted, a false one turned down.
//   npx wrangler dev --port 8951 --var ROBOT_DELAY_SCALE:0.1   then   BRIDGE_URL=http://localhost:8951 node tests/online-claim32.test.mjs
// Two people N-S, robots E-W, an onlooker who sees all four hands (the host allows it). At each trick start with 8-11
// tricks left the test works out (js/bots.js, the server's code) whether a claim of the double-dummy count (true) or
// one more (false) is one the first search of CLAIM_NODES can't settle; the first such true and false claims are made.
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
Object.assign(globalThis, require('../js/engine.js'));
const B = require('../js/bots.js');
const BASE = process.env.BRIDGE_URL || 'http://localhost:8787';
const WS = BASE.replace(/^http/, 'ws');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const sec = s => s.padEnd(20, 'x');
let failed = 0;
const check = (ok, what) => { console.log((ok ? 'ok   ' : 'FAIL ') + what); if (!ok) failed++; };
const post = body => fetch(BASE + '/api/tables', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
async function client(code, name) {
  const c = { name, st: null, seen: [], ws: new WebSocket(`${WS}/api/table/${code}/ws`) };
  c.ws.onmessage = e => { if (e.data === 'pong') return; const m = JSON.parse(e.data); if (m.type === 'state') { c.st = m; if (m.t && m.t.claim) c.seen.push(m.t.claim); } };
  await new Promise(r => c.ws.onopen = r);
  c.ws.send(JSON.stringify({ type: 'hello', secret: sec(name.toLowerCase()), name }));
  c.ping = setInterval(() => { if (c.ws.readyState === 1) c.ws.send('ping'); }, 400); c.ping.unref();
  c.act = (n, ...args) => c.ws.send(JSON.stringify({ type: 'act', name: n, args }));
  c.t = () => c.st && c.st.t;
  return c;
}
const until = async (cond, ms, step = 50) => { for (let i = 0; i < ms / step; i++) { if (cond()) return true; await sleep(step); } return !!cond(); };
const order = ['N', 'E', 'S', 'W'];

const { code } = await (await post({ secret: sec('alice'), name: 'Alice', tableName: 'claim32', priv: false })).json();
const a = await client(code, 'Alice'), b = await client(code, 'Bob'), o = await client(code, 'Olga'); await sleep(400);
a.act('sit', 'S'); await sleep(200); b.act('sit', 'N'); await sleep(200);
a.act('robot', 'E'); await sleep(150); a.act('robot', 'W'); await sleep(150);
a.act('settings', { kibSee: true }); await sleep(400); // the onlooker sees all hands (a public table, so no friends mode)
const hum = { S: a, N: b };
const done = { true: false, false: false };
let boards = 0;
const cnt = t => t.play.tricks.reduce((n, x) => n + x.cards.length, 0);
const stopAt = Date.now() + (+process.env.CLAIM32_SECONDS || 420) * 1000;
while (Date.now() < stopAt && !(done.true && done.false)) {
  const t = a.t();
  if (!t) { await sleep(50); continue; }
  if (t.phase === 'done') { boards++; if (process.env.VERBOSE) console.log('board', t.board, 'done'); a.act('next'); await until(() => a.t().phase !== 'done', 3000); continue; }
  if (t.phase === 'auction') { const s = auctionTurn(t.dealer, t.auction); if (hum[s]) { const v = t.version; hum[s].act('call', 'P'); await until(() => a.t().version !== v, 2000); } else await sleep(50); continue; }
  if (t.claim) { const s = t.claim.need.find(x => hum[x] && !t.claim.acc[x]); if (s) hum[s].act('respond', true); await sleep(100); continue; } // a robot's claim: accept it
  if (t.phase !== 'play') { await sleep(50); continue; }
  const dummy = order[(order.indexOf(t.contract.declarer) + 2) % 4], claimer = ['S', 'N'].find(s => s !== dummy);
  const seat = playTurn(t.play, t.contract), who = hum[seat === dummy ? t.contract.declarer : seat];
  const n0 = cnt(t), left = 13 - completedTricks(t.play).length;
  if (n0 % 4 === 0 && left >= 8 && left <= 11) { // a trick start: is there a hard claim here? (the onlooker sees all hands)
    await until(() => o.t() && cnt(o.t()) === n0, 2000);
    const ot = o.t(), full = { hands: ot.hands, play: ot.play, contract: ot.contract };
    if (Object.values(ot.hands).flat().every(x => !x.startsWith('?'))) {
      const dv = B.claimSolver(B.claimPos(full), SEATS.indexOf(claimer) & 1, 3e6).value(); // (null: too slow to work out here; skip)
      if (dv === null) { /* fall through to play a card */ } else
      for (const [kind, n] of [['true', dv], ['false', dv + 1]]) {
        if (done[kind] || n < 1 || n > left) continue;
        if (B.claimHolds(full, claimer, n, 20000) !== null) continue; // the first search settles it: not this test
        const settles = B.claimHolds(full, claimer, n, 20000 * B.CLAIM_STEPS) !== null;
        if (kind === 'true' && !settles) continue; // too hard for the steps too: the conservative count decides
        a.seen = []; b.seen = [];
        hum[claimer].act('claim', n, left);
        const ok = await until(() => { const x = a.t(); return x.phase === 'done' || (!x.claim && a.seen.length); }, 10000);
        const thought = a.seen.some(c => c.think);
        const accepted = a.t().phase === 'done';
        check(ok && thought, `${kind} claim of ${n} with ${left} left (DD ${dv}) was worked out over several alarms (think seen: ${thought})`);
        check(accepted === (kind === 'true'), `... and ${kind === 'true' ? 'accepted' : 'turned down'}`);
        done[kind] = true;
        break;
      }
      if (a.t().phase !== 'play' || a.t().claim || cnt(a.t()) !== n0) continue;
    }
  }
  if (!who) { await sleep(50); continue; }
  const v = who.t(), tr = v.play.tricks, last = tr[tr.length - 1], ps = new Set(tr.flatMap(x => x.cards.map(c => c.card)));
  let h = v.hands[seat].filter(x => !x.startsWith('?') && !ps.has(x));
  if (last && last.cards.length < 4) { const f = h.filter(x => x[0] === last.cards[0].card[0]); if (f.length) h = f; }
  who.act('card', seat, h[0]);
  await until(() => cnt(a.t()) > n0 || a.t().phase !== 'play', 3000);
}
check(done.true && done.false, `found a hard true claim and a hard false claim to make (${boards} boards)`);
for (const c of [a, b, o]) c.ws.close();
console.log(failed ? `${failed} FAILED` : 'online-claim32: all passed');
process.exit(failed ? 1 : 0);
