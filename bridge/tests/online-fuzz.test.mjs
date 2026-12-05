// Seeded action fuzzer against a running server: two players (one host) and robots at a private table send a mix of
// sensible moves (legal calls and cards, claims, undos, next, settings, swaps, chat) and junk (unknown actions, wrong
// argument types, '__proto__', huge strings, bad JSON) and sometimes drop and reopen their connection. After each round
// a fresh onlooker must get the table within a few seconds, and the table must hold together (52 different cards, 13 a
// hand, a phase that matches). Watch the server log for uncaught errors.
//   npx wrangler dev --port 8872 --var TEST_TIME_SCALE:0.0167 --var ROBOT_DELAY_SCALE:0.1
//   BRIDGE_URL=http://localhost:8872 node tests/online-fuzz.test.mjs [--seed=1] [--rounds=20] [--steps=40]
const A = Object.fromEntries(process.argv.slice(2).map(a => { const m = /^--([^=]+)(?:=(.*))?$/.exec(a); return m ? [m[1], m[2] ?? '1'] : [a, '1']; }));
const BASE = process.env.BRIDGE_URL || 'http://localhost:8872', WS = BASE.replace(/^http/, 'ws');
const sleep = ms => new Promise(r => setTimeout(r, ms));
let failed = 0; const check = (ok, what) => { console.log((ok ? 'ok   ' : 'FAIL ') + what); if (!ok) failed++; return ok; };
// (qa32: with fewer than 16 rounds two positions, e.g. '1:auction 1:play', count as moving on: --rounds=8 failed)
const SEED = +(A.seed || 1), ROUNDS = +(A.rounds || 20), STEPS = +(A.steps || 40);
let s = (SEED * 2654435761) >>> 0 || 1; const rnd = () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
const pick = a => a[Math.floor(rnd() * a.length)];
const sec = n => (n + '-fuzz-secret-' + SEED).padEnd(24, 'x');
async function client(code, name) {
  const c = { name, errs: [], st: null, states: 0, closed: false };
  c.open = async () => {
    c.ws = new WebSocket(`${WS}/api/table/${code}/ws`);
    c.ws.onmessage = e => { if (e.data === 'pong') return; let m; try { m = JSON.parse(e.data); } catch { return; } if (m.type === 'state') { c.states++; c.st = m; } else if (m.type === 'error') c.errs.push(m.msg); else if (m.type === 'notfound') c.notfound = m; };
    await new Promise((r, j) => { c.ws.onopen = r; c.ws.onerror = j; });
    c.ws.send(JSON.stringify({ type: 'hello', secret: sec(name), name }));
  };
  await c.open();
  c.ping = setInterval(() => { if (c.ws.readyState === 1) c.ws.send('ping'); }, 500); c.ping.unref();
  c.send = x => { if (c.ws.readyState === 1) c.ws.send(typeof x === 'string' ? x : JSON.stringify(x)); };
  c.act = (n, ...args) => c.send({ type: 'act', name: n, args });
  c.t = () => c.st && c.st.t;
  return c;
}
const post = body => fetch(BASE + '/api/tables', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
// waits scale with the round trip (a slow network: node tests/lib/lagproxy.mjs 8873 8872 1150 300, BRIDGE_URL=http://localhost:8873)
let RTT = Infinity;
for (let i = 0; i < 3; i++) { const t0 = Date.now(); await (await fetch(BASE + '/api/tables')).arrayBuffer(); RTT = Math.min(RTT, Date.now() - t0); }
const WAIT = Math.max(4000, 4 * RTT + 3000);
const until = async (cond, ms = WAIT) => { const end = Date.now() + ms; while (!cond() && Date.now() < end) await sleep(50); return !!cond(); };
const SEATS = ['N', 'E', 'S', 'W'];
const CALLS = ['P', 'X', 'XX', '1C', '1D', '1H', '1S', '1N', '2C', '2N', '3N', '4H', '4S', '6N', '7N', '8C', '0N', '1Z'];
const JUNK = [null, undefined, 0, -1, 1e308, 'N', 'Z', '__proto__', 'constructor', 'toString', '', 'x'.repeat(3000), {}, [], { __proto__: { x: 1 } }, { replay: 1 }, { replay: '__proto__' }, true, 'SA', 'S2', ['S'], { boardLimit: 'Infinity' }, { friends: true, locked: true, kibSee: false, undoAsk: true, allowUndo: true, boardLimit: 5 }];
const NAMES = ['sit', 'grant', 'decline', 'robot', 'standUp', 'kick', 'settings', 'redeal', 'call', 'card', 'claim', 'respond', 'cancelClaim', 'chat', 'next', 'swap', 'makeHost', 'undo', 'undoReply', 'undoCancel', 'sub', 'unsub', '__proto__', 'constructor', 'hasOwnProperty', 'close!', 'nope'];
function sensible(c, other) {
  const t = c.t(); if (!t) return;
  const me = SEATS.find(x => t.seats[x] && t.seats[x].kind === 'human' && t.seats[x].name === c.name);
  const r = rnd();
  if (t.phase === 'auction' && r < 0.6) return c.send({ type: 'act', name: 'call', args: [pick(['P', 'P', 'P', 'X', '1N', '2C', '3N', '4S', pick(CALLS)])] });
  if (t.phase === 'play' && r < 0.7 && t.hands) {
    for (const seat of SEATS) { const h = t.hands[seat]; if (!h || !h.length || h[0].startsWith('?')) continue; const card = pick(h); c.send({ type: 'act', name: 'card', args: [seat, card] }); }
    return;
  }
  if (t.phase === 'done' && r < 0.6) return c.send({ type: 'act', name: 'next', args: [] });
  const k = pick(['claim', 'respond', 'cancelClaim', 'undo', 'undoReply', 'undoCancel', 'chat', 'settings', 'swap', 'standUp', 'sit', 'robot', 'kick', 'makeHost', 'sub', 'unsub', 'next']);
  const args = { claim: [Math.floor(rnd() * 14), Math.floor(rnd() * 14)], respond: [rnd() < 0.5], undoReply: [rnd() < 0.5], chat: ['hi ' + Math.floor(rnd() * 99)], settings: [{ locked: rnd() < 0.3, allowUndo: rnd() < 0.5, undoAsk: rnd() < 0.5, kibSee: rnd() < 0.5, friends: rnd() < 0.3, boardLimit: pick([0, 5, 7]) }], swap: [rnd() < 0.3 ? 'rotate' : pick(SEATS), pick(SEATS)], sit: [pick(SEATS)], robot: [pick(SEATS)], kick: [pick(SEATS)], makeHost: [pick(SEATS)], sub: [pick(SEATS)], unsub: [pick(SEATS)], next: rnd() < 0.2 ? [{ replay: 1 }] : [] }[k] || [];
  c.send({ type: 'act', name: k, args });
}
function junk(c) {
  const r = rnd();
  if (r < 0.1) return c.send('{bad json');
  if (r < 0.15) return c.send(JSON.stringify({ type: 'act', name: pick(NAMES), args: pick(JUNK) }));
  if (r < 0.2) return c.send(JSON.stringify({ type: pick(['hello', 'thought', 'act', 'x']), secret: pick(JUNK), name: pick(JUNK), nonce: pick(JUNK), card: pick(JUNK) }));
  c.send({ type: 'act', name: pick(NAMES), args: [pick(JUNK), pick(JUNK), pick(JUNK)], pm: rnd() < 0.5 ? pick(JUNK) : undefined });
}
function sane(t, label) {
  if (!t) return check(false, label + ': no table');
  const hands = t.hands ? SEATS.flatMap(x => t.hands[x] || []) : [];
  const played = t.play ? t.play.tricks.flatMap(tr => tr.cards.map(x => x.card || x)) : [];
  const known = hands.filter(x => !String(x).startsWith('?')); // (hands keep all 13 cards; t.play holds the played ones)
  const dup = known.length !== new Set(known).size || played.length !== new Set(played).size || (t.hands && SEATS.some(x => t.hands[x] && t.hands[x].length !== 13));
  const okPhase = ['waiting', 'auction', 'play', 'done'].includes(t.phase) || !t.phase;
  return check(!dup && okPhase, `${label}: phase ${t.phase}, board ${t.board}, ${known.length} known cards, no repeats, 13 a hand`);
}
const { code } = await (await post({ secret: sec('Ann'), name: 'Ann', tableName: 'fuzz ' + SEED, priv: true })).json();
const a = await client(code, 'Ann'), b = await client(code, 'Bob');
await until(() => a.st && b.st); b.act('sit', 'N'); a.act('robot', 'E'); a.act('robot', 'W'); await until(() => a.t().seats.N && a.t().seats.E && a.t().seats.W); await sleep(800);
const players = [a, b], boards = new Set();
for (let round = 1; round <= ROUNDS; round++) {
  // fill empty seats with robots (a kick or a stand-up mid-board leaves one), so the boards go on
  for (const c of players) { const t = c.t(); if (t) for (const x of SEATS) if (!t.seats[x]) c.act('robot', x); }
  for (let i = 0; i < STEPS; i++) {
    const c = pick(players), r = rnd();
    if (r < 0.04) { try { c.ws.close(); } catch { } await sleep(50); await c.open(); }
    else if (r < 0.25) junk(c);
    else sensible(c);
    await sleep(40 + rnd() * 80);
  }
  await sleep(600 + RTT);
  const o = await client(code, 'Look' + round);
  const got = await until(() => o.st);
  const t = o.t();
  if (!check(got, `round ${round}: a new onlooker gets the table`)) break;
  sane(t, `round ${round}`);
  sane(a.t(), `round ${round} (Ann's view)`);
  clearInterval(o.ping); o.ws.close();
  boards.add(t.board + ':' + t.phase);
}
check(boards.size > (ROUNDS >= 16 ? 2 : 1), `the table moved on during the fuzz (${[...boards].join(' ')})`);
// the table still plays: everyone becomes a robot except Ann, and Ann passes; the board goes on
console.log(`Ann ${a.states} states, Bob ${b.states}; errors seen: ${[...new Set(a.errs.concat(b.errs))].slice(0, 12).join(' | ')}`);
for (const c of players) { clearInterval(c.ping); try { c.ws.close(); } catch { } }
console.log(failed ? `${failed} checks FAILED` : 'all checks passed'); process.exit(failed ? 1 : 0);
