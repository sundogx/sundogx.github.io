// End-to-end checks against a running server (npm run dev, or the deployed Worker).
//   BRIDGE_URL=http://localhost:8787 node tests/online.test.mjs
// Start the server with `npx wrangler dev --var TEST_TIME_SCALE:0.0167` (a minute lasts a second) to also check
// time limits and the host's job passing on while the host is away; without it those checks are skipped.
// Takes about four minutes (robots play at their usual pace).
// Each step waits for the table to reach the expected state (up to WAIT) instead of a fixed pause, so it also passes on a
// slow connection (round 32: 2.3 s round trips to the live server). Check that with a slow network in front of a local
// server: node tests/lib/lagproxy.mjs 8962 8787 1150 300  then  BRIDGE_URL=http://localhost:8962 node tests/online.test.mjs
// Checks that nothing happens wait SETTLE (scaled by the measured round trip).
const BASE = process.env.BRIDGE_URL || 'http://localhost:8787';
const WS = BASE.replace(/^http/, 'ws');
import { createRequire } from 'node:module';
const { playTurn, auctionTurn } = createRequire(import.meta.url)('../js/engine.js');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const sec = s => s.padEnd(20, 'x');
// ONLY=board,host,... runs just those parts (each opens a table or two: few tables on the live server)
const ONLY = (process.env.ONLY || '').split(',').filter(Boolean), part = n => !ONLY.length || ONLY.includes(n);
const order = ['N', 'E', 'S', 'W'];
let failed = 0;
const T0 = Date.now(), TIMES = !!process.env.TIMES; // TIMES=1: seconds since the start on each line
const check = (ok, what) => { console.log((ok ? 'ok   ' : 'FAIL ') + (TIMES ? `[${((Date.now() - T0) / 1000).toFixed(1)}s] ` : '') + what); if (!ok) failed++; };

const post = (body) => fetch(BASE + '/api/tables', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
// the round trip to the server (the best of three), which scales every wait below
let RTT = Infinity;
for (let i = 0; i < 3; i++) { const t0 = Date.now(); await (await fetch(BASE + '/api/tables')).arrayBuffer(); RTT = Math.min(RTT, Date.now() - t0); }
const WAIT = Math.max(5000, 4 * RTT + 3000);         // longest wait for something that should happen
const SETTLE = Math.max(400, Math.round(1.5 * RTT) + 300); // wait to see that something does not happen
const REPLY = Math.max(600, 2 * RTT + 600);           // wait for the answer to a move in a loop (then it is sent again)
console.log(`round trip ${RTT} ms (waits up to ${WAIT} ms, settles ${SETTLE} ms)`);
// cond() true within ms (a cond that throws, e.g. on a state not there yet, counts as false)
const until = async (cond, ms = WAIT, step = 50) => {
  const end = Date.now() + ms, ok = () => { try { return !!cond(); } catch { return false; } };
  for (;;) { if (ok()) return true; if (Date.now() >= end) return false; await sleep(step); }
};

async function client(code, name) {
  const c = { name, errs: [], st: null, chat: [], hist: [], thinks: [], ws: new WebSocket(`${WS}/api/table/${code}/ws`) };
  c.ws.onmessage = e => {
    if (e.data === 'pong') return;
    const m = JSON.parse(e.data);
    if (m.type === 'state') { c.st = m; c.chat = (m.chatFull ? [] : c.chat).concat(m.chat || []); if (m.hist) c.hist = c.hist.slice(0, m.histFrom).concat(m.hist); }
    else if (m.type === 'error') c.errs.push(m.msg);
    else if (m.type === 'think') c.thinks.push(m); // friends mode: the server asks this browser for a robot's card (left unanswered here)
    else if (m.type === 'notfound') c.notfound = m;
  };
  // (a connection the server turns away, e.g. 429 for too many from one address, never opens: say so rather than hang)
  const opened = await new Promise(r => { c.ws.onopen = () => r(true); c.ws.onerror = () => r(false); setTimeout(() => r(false), 2 * WAIT); });
  if (!opened) throw new Error(`${name} could not connect to table ${code}`);
  c.ws.send(JSON.stringify({ type: 'hello', secret: sec(name.toLowerCase()), name }));
  // ping like the page (js/net.js), more often: a server started with TEST_STALE_MS counts a silent connection as gone
  c.ping = setInterval(() => { if (c.ws.readyState === 1) c.ws.send('ping'); }, 400); c.ping.unref();
  c.ws.addEventListener('close', () => clearInterval(c.ping));
  c.act = (n, ...args) => c.ws.send(JSON.stringify({ type: 'act', name: n, args }));
  c.t = () => c.st && c.st.t;
  // a move whose answer (new state or an error) is waited for; true if one came
  c.actWait = (n, ...args) => { const v = c.st, e = c.errs.length; c.act(n, ...args); return until(() => c.st !== v || c.errs.length !== e, REPLY); };
  // an error back within SETTLE (or nothing); for checks that a move is refused
  c.refused = async (n, ...args) => { const e = c.errs.length; c.act(n, ...args); await until(() => c.errs.length > e, SETTLE); };
  // the hello is answered with the table (or notfound): moves sent before that are dropped
  await until(() => c.st || c.notfound);
  return c;
}

// --- input validation
check((await post(null)).status === 400, 'null body is rejected with 400, not a crash');
check((await post({ secret: 'short', name: 'x' })).status === 400, 'short secret is rejected');

// --- a full four-player board
if (part('board')) {
const seats = ['S', 'W', 'N', 'E'], names = ['Alice', 'Bob', 'Cara', 'Dan'];
const { code } = await (await post({ secret: sec('alice'), name: 'Alice', tableName: 'test', priv: true })).json();
const cl = [];
for (const n of names) cl.push(await client(code, n));
const by = Object.fromEntries(seats.map((s, i) => [s, cl[i]]));
const T = () => cl[0].t();
for (let i = 1; i < 4; i++) { cl[i].act('sit', seats[i]); await until(() => T().seats[seats[i]].name === names[i]); }
await until(() => cl.every(c => c.t().hands && seats.every((s, i) => c.t().seats[s].name === names[i]))); // everyone has the deal
let leaks = 0;
cl.forEach((c, i) => { for (const s of order) if (s !== seats[i] && (c.t().hands[s] || []).some(x => !x.startsWith('?'))) leaks++; });
check(leaks === 0, 'nobody sees another player\'s hand during the auction');

// seat hopping: a seated player may not move to another seat mid-board
const bobSeat = seats[1];
await cl[1].refused('sit', 'N');
check(T().seats[bobSeat].name === 'Bob' && T().seats.N.name === 'Cara', 'a seated player cannot hop seats during a board');
cl[1].act('standUp'); await until(() => !(T().seats[bobSeat] && T().seats[bobSeat].name === 'Bob') && !(cl[1].t().seats[bobSeat] && cl[1].t().seats[bobSeat].name === 'Bob'));
await cl[1].refused('sit', 'E');
check(!(T().seats.E && T().seats.E.name === 'Bob'), 'a player who stood up mid-board cannot take a different seat');
cl[1].act('sit', bobSeat); await until(() => T().seats[bobSeat].name === 'Bob');
check(T().seats[bobSeat] && T().seats[bobSeat].name === 'Bob', '... but can return to their own seat');

// prototype names are not actions
await until(() => cl[3].t().version === T().version);
const v0 = T().version;
cl[3].act('constructor'); cl[3].act('toString'); await sleep(SETTLE);
check(T().version === v0, 'inherited property names are not treated as actions');

// bid and play it out
let turn = T().dealer;
const callWait = async (seat, call, ...args) => { const n = T().auction.length; by[seat].act('call', call, ...args); await until(() => T().auction.length > n); };
const openingBidder = turn, openingPartner = order[(order.indexOf(turn) + 2) % 4];
await callWait(turn, '1C', 'Three or more clubs');
await until(() => cl.every(c => c.t()?.auction.length >= 1));
check(cl.every(c => c.t().auction[0].robot === false), 'the opening call records that a human made it');
check(by[openingPartner].t().auction[0].alert === undefined &&
  seats.filter(s => s !== openingBidder && s !== openingPartner).every(s => by[s].t().auction[0].alert === 'Three or more clubs'),
  'the live alert goes to opponents and stays out of the bidding partner’s snapshot');
for (let k = 0; k < 3; k++) { turn = order[(order.indexOf(turn) + 1) % 4]; await callWait(turn, 'P'); }
await until(() => cl.every(c => c.t().phase === 'play'));
check(T().phase === 'play', 'auction ends and play begins');
const d = T().contract.declarer, dummy = order[(order.indexOf(d) + 2) % 4];
const ctrl = s => s === dummy ? d : s;
const cnt = () => ((T().play || {}).tricks || []).reduce((n, t) => n + t.cards.length, 0);
const played = () => new Set(((T().play || {}).tricks || []).flatMap(t => t.cards.map(c => c.card)));
const waitCnt = (n, ms) => until(() => cnt() > n, ms);
// Play it out. The shared rules engine says whose turn it is, so every card is one round trip.
// (the shared rules engine: js/engine.js, imported at the top)

// the opening leader may not take the lead back after seeing dummy without the opponents' agreement
{
  const leader = order[(order.indexOf(d) + 1) % 4], lc = by[leader];
  lc.act('card', leader, lc.t().hands[leader][0]);
  if (await waitCnt(0, WAIT)) {
    await until(() => cl.every(c => c.t().version === T().version)); // everyone has seen dummy
    lc.act('undo'); await until(() => T().undoReq);
    check(cnt() === 1 && T().undoReq && T().undoReq.by === leader, 'undoing the opening lead after dummy is seen becomes a request to the opponents');
    await until(() => by[d].t().undoReq);
    by[d].act('undoReply', false); await until(() => !T().undoReq);
    check(cnt() === 1 && !T().undoReq, '... and the lead stands when they decline');
  } else check(false, 'opening lead was played');
}
for (let guard = 0; guard < 80 && T().phase === 'play' && cnt() < 52; guard++) {
  const n = cnt(), seat = playTurn(T().play, T().contract), who = ctrl(seat);
  const tr = T().play.tricks, last = tr[tr.length - 1];
  const ps = played();
  let h = by[who].t().hands[seat].filter(x => !x.startsWith('?') && !ps.has(x));
  if (last && last.cards.length < 4) { const f = h.filter(x => x[0] === last.cards[0].card[0]); if (f.length) h = f; }
  by[who].act('card', seat, h[0]);
  if (!(await waitCnt(n, WAIT))) break;
}
await until(() => cnt() === 52 && T().phase === 'done');
check(cnt() === 52 && T().phase === 'done', 'all 52 cards played and the board finishes (played ' + cnt() + ', phase ' + T().phase + ')');
cl[0].act('close'); await until(() => cl[0].notfound, SETTLE); // (tidy: the table closes)
cl.forEach(c => c.ws.close());
}

// --- friends mode is only for private tables
if (part('friendspub')) {
  const { code: pc } = await (await post({ secret: sec('alice'), name: 'Alice', tableName: 'public', priv: false })).json();
  const a = await client(pc, 'Alice');
  a.act('settings', { friends: true }); await until(() => a.errs.some(e => /private/.test(e)));
  check(a.t().friends !== true && a.errs.some(e => /private/.test(e)), 'the host cannot turn on friends mode at a public table');
  a.ws.close();
}

// Bid (passing for the humans) until the robots reach a contract; the humans in `hum` are seat -> client.
// Each move waits for the table to move on (sent again after REPLY if it hasn't).
async function toPlay(hum, host) {
  const end = Date.now() + 120000 + 60 * RTT;
  while (Date.now() < end) {
    const t = host.t();
    if (t.phase === 'play') return true;
    if (t.phase === 'done') { host.act('next'); await until(() => host.t().board !== t.board, REPLY); continue; }
    if (t.phase === 'auction') { const s = auctionTurn(t.dealer, t.auction); if (hum[s]) { hum[s].act('call', 'P'); await until(() => host.t().board !== t.board || host.t().auction.length !== t.auction.length, REPLY); continue; } }
    await sleep(100);
  }
  return false;
}
// robots in these seats, as the host
async function robots(host, list) { for (const s of list) { host.act('robot', s); await until(() => host.t().seats[s] && host.t().seats[s].kind === 'robot'); } }
async function sitWait(c, s) { c.act('sit', s); await until(() => c.t().seats[s] && c.t().seats[s].name === c.name); }

// --- friends mode: only the browser that was asked may answer for a robot
if (part('friends')) {
  const { code: fc } = await (await post({ secret: sec('alice'), name: 'Alice', tableName: 'friends', priv: true })).json();
  const a = await client(fc, 'Alice'), b = await client(fc, 'Bob');
  await robots(a, ['N', 'E', 'W']);
  const inPlay = await toPlay({ S: a }, a);
  // wait for a think about a robot's card (Alice plays her own cards meanwhile)
  let th = null;
  for (const end = Date.now() + 30000 + 30 * RTT; !th && Date.now() < end && a.t().phase === 'play';) {
    if (a.thinks.length) { th = a.thinks[0]; break; }
    const t = a.t(), seat = playTurn(t.play, t.contract), dummy = order[(order.indexOf(t.contract.declarer) + 2) % 4];
    const ctrlr = seat === dummy ? t.contract.declarer : seat;
    if (ctrlr === 'S') {
      const tr = t.play.tricks, last = tr[tr.length - 1], ps = new Set(tr.flatMap(x => x.cards.map(c => c.card)));
      let h = t.hands[seat].filter(x => !x.startsWith('?') && !ps.has(x));
      if (last && last.cards.length < 4) { const f = h.filter(x => x[0] === last.cards[0].card[0]); if (f.length) h = f; }
      const n = t.play.tricks.reduce((k, x) => k + x.cards.length, 0); a.act('card', seat, h[0]);
      await until(() => a.thinks.length || a.t().play.tricks.reduce((k, x) => k + x.cards.length, 0) !== n, REPLY + 2000);
    } else await sleep(100);
  }
  if (inPlay && th) {
    await until(() => b.t().version === a.t().version); // Bob's view of the same position
    const v = th.view, hand = v.known[v.seat], tr = v.tricks[v.tricks.length - 1];
    let legal = hand; if (tr && tr.cards.length && tr.cards.length < 4) { const f = hand.filter(x => x[0] === tr.cards[0].card[0]); if (f.length) legal = f; }
    const accepted = legal.includes(th.prefer) ? th.prefer : legal[0];
    const rejected = legal.find(x => x !== accepted);
    const t = b.t(), publicKey = `${t.id}:${t.board}:${t.play.tricks.map(x => x.cards.map(c => c.card).join('')).join('|')}`;
    check(th.key !== publicKey, 'the think request carries a key nobody else knows');
    const n = t.play.tricks.reduce((k, x) => k + x.cards.length, 0);
    b.ws.send(JSON.stringify({ type: 'thought', key: publicKey, card: rejected }));
    b.ws.send(JSON.stringify({ type: 'thought', key: th.key, card: rejected })); // even with the key, Bob wasn't asked
    // Check against a known reply from the delegated browser. The server's timeout fallback can pick either card.
    await sleep(Math.max(100, RTT));
    a.ws.send(JSON.stringify({ type: 'thought', key: th.key, card: accepted }));
    await until(() => b.t().play.tricks.reduce((k, x) => k + x.cards.length, 0) !== n, WAIT + 5000);
    const flat = b.t().play.tricks.flatMap(x => x.cards);
    check(!!rejected && flat.length > n && flat[n].card === accepted, `only the delegated browser chooses the robot's card (played ${flat[n]?.card}, delegated ${accepted})`);
  } else check(false, 'friends table reached a robot decision (in play ' + inPlay + ', think ' + !!th + ')');
  a.ws.close(); b.ws.close();
}

// --- team match: onlookers never see hands
if (part('match')) {
const m = await (await post({ secret: sec('alice'), name: 'Alice', tableName: 'match', priv: true, match: true })).json();
const spec = await client(m.code, 'Spectator');
check(spec.t() && spec.t().kibSee === false && spec.t().seed === undefined, 'team match rooms hide hands from onlookers and never send the seed');

// ... nor a board this room has finished before the other room has played it
{
  const closedCode = spec.t().match.otherCode;
  const play1 = async (code, n1, n2, host) => { // two humans N-S, robots E-W; a human claims nothing so the board ends at once
    const x = host || await client(code, n1), y = await client(code, n2);
    await sitWait(x, 'S'); await sitWait(y, 'N');
    await robots(x, ['E', 'W']);
    const hum = { S: x, N: y };
    if (!(await toPlay(hum, x))) return [x, y];
    const t = x.t(), dummy = order[(order.indexOf(t.contract.declarer) + 2) % 4];
    const claimer = ['S', 'N'].find(s => s !== dummy);
    hum[claimer].act('claim', 0); await until(() => x.t().phase === 'done' && y.t().phase === 'done');
    return [x, y];
  };
  const alice = await client(m.code, 'Alice');
  const [oa, ob] = await play1(m.code, 'Alice', 'Bob', alice);
  check(oa.t().phase === 'done', 'open room finished board 1');
  await until(() => spec.t().version === oa.t().version); await sleep(SETTLE);
  const sv = spec.t();
  check(sv.masked && !sv.contract && sv.auction.length === 0 && Object.values(sv.hands).flat().every(x => x.startsWith('?')), 'an onlooker doesn\'t see the finished board before the other room has played it');
  check(!spec.chat.some(x => /^Board 1:/.test(x.text)) && oa.chat.some(x => /^Board 1:/.test(x.text)), '... nor its result line (the players get it)');
  const [ca, cb] = await play1(closedCode, 'Cara', 'Dan');
  check(ca.t().phase === 'done', 'closed room finished board 1');
  await until(() => !spec.t().masked && spec.chat.some(x => /^Board 1:/.test(x.text))); await sleep(SETTLE);
  check(!spec.t().masked && spec.chat.filter(x => /^Board 1:/.test(x.text)).length === 1, 'once both rooms have played it, the onlooker sees the board and gets the result line once');
  check(oa.chat.filter(x => /^Board 1:/.test(x.text)).length === 1, '... and the players still have it only once');
  for (const c of [oa, ob, ca, cb]) c.ws.close();
}
spec.ws.close();
}

// Play one move for whichever of the humans in `hum` (seat -> client) is to act: pass in the auction, the first legal card in play.
// Returns true if a move was sent. The same move at the same position is not sent again within REPLY (its answer
// can take a while), so a slow connection doesn't get a flood of moves the table has already had.
let lastMove = { key: '', at: 0 };
function humanMove(hum) {
  const c0 = Object.values(hum)[0], t = c0.t();
  const key = [c0.name, t.board, t.phase, t.auction.length, t.play && t.play.tricks.reduce((n, x) => n + x.cards.length, 0), JSON.stringify(t.claim || null), !!t.undoReq].join(':');
  if (key === lastMove.key && Date.now() - lastMove.at < REPLY) return false;
  const sent = humanMove1(hum, t);
  if (sent) lastMove = { key, at: Date.now() };
  return sent;
}
function humanMove1(hum, t) {
  if (t.phase === 'auction') { const s = auctionTurn(t.dealer, t.auction); if (hum[s]) { hum[s].act('call', 'P'); return true; } return false; }
  if (t.claim) { const s = t.claim.need.find(x => hum[x] && !t.claim.acc[x]); if (s) { hum[s].act('respond', true); return true; } return false; } // a robot's claim: accept it
  if (t.phase !== 'play' || t.undoReq) return false;
  const seat = playTurn(t.play, t.contract), dummy = order[(order.indexOf(t.contract.declarer) + 2) % 4];
  const who = hum[seat === dummy ? t.contract.declarer : seat];
  if (!who) return false;
  const v = who.t(), tr = v.play.tricks, last = tr[tr.length - 1], ps = new Set(tr.flatMap(x => x.cards.map(c => c.card)));
  let h = v.hands[seat].filter(x => !x.startsWith('?') && !ps.has(x));
  if (last && last.cards.length < 4) { const f = h.filter(x => x[0] === last.cards[0].card[0]); if (f.length) h = f; }
  who.act('card', seat, h[0]); return true;
}
// 'next' once per finished board (sent again after REPLY)
let lastNext = { key: '', at: 0 };
function nextOnce(c) { const t = c.t(), key = c.name + ':' + t.id + ':' + t.board; if (key === lastNext.key && Date.now() - lastNext.at < REPLY) return; lastNext = { key, at: Date.now() }; c.act('next'); }
// Two humans N-S (S hosts), robots E-W; bid to a contract and concede it, so the board ends at once.
async function quickBoard(a, b) {
  const hum = { S: a, N: b };
  if (!(await toPlay(hum, a))) return false;
  const t = a.t(), dummy = order[(order.indexOf(t.contract.declarer) + 2) % 4];
  hum[['S', 'N'].find(s => s !== dummy)].act('claim', 0);
  return until(() => a.t().phase === 'done' && b.t().phase === 'done');
}

// --- host: hand over, and passing on when the host has left
if (part('host')) {
  const { code: hc } = await (await post({ secret: sec('alice'), name: 'Alice', tableName: 'host', priv: true })).json();
  const a = await client(hc, 'Alice'), b = await client(hc, 'Bob');
  await sitWait(b, 'N');
  await b.refused('makeHost', 'S');
  check(a.t().host === a.t().createdBy, 'only the host can hand over the host\'s job');
  a.act('makeHost', 'N'); await until(() => a.t().host !== a.t().createdBy && a.chat.some(x => /Bob is now the host/.test(x.text)) && b.t().host !== b.t().createdBy);
  check(a.t().host !== a.t().createdBy && a.chat.some(x => /Bob is now the host/.test(x.text)), 'the host can hand the job to a seated player');
  b.act('makeHost', 'S'); await until(() => a.t().host === a.t().createdBy);
  check(a.t().host === a.t().createdBy, '... and back');
  // the host stands up while alone, leaves, and someone else sits down: they become the host
  b.act('standUp'); await until(() => !a.t().seats.N);
  a.act('standUp'); await until(() => !a.t().seats.S && !b.t().seats.S);
  await sleep(SETTLE);
  check(a.t().host === a.t().createdBy, 'a host who stands up with nobody seated stays the host');
  a.ws.close(); await sleep(SETTLE); // (the close reaches the server half a round trip later)
  b.act('sit', 'E'); await until(() => b.t().seats.E && b.chat.some(x => /Bob is now the host, as the host isn.t at the table/.test(x.text)));
  check(b.t().seats.E && b.t().host !== b.t().createdBy && b.chat.some(x => /Bob is now the host, as the host isn.t at the table/.test(x.text)), 'a host who left the table hands the job to the next player who sits down');
  b.act('close'); await until(() => b.notfound, SETTLE);
  b.ws.close();
}

// --- lobby: public tables show who is there and the settings that matter for joining
if (part('lobby')) {
  const { code: lc } = await (await post({ secret: sec('lena'), name: 'Lena', tableName: 'lobby test', priv: false })).json();
  const a = await client(lc, 'Lena');
  a.act('settings', { locked: true }); await until(() => a.t().locked === true);
  let row; // the lobby list is cached for 3 seconds
  for (const end = Date.now() + 4000 + 2 * RTT; Date.now() < end;) { row = (await (await fetch(BASE + '/api/tables')).json()).tables.find(x => x.code === lc); if (row && row.locked) break; await sleep(500); }
  check(row && row.people === 1 && row.locked === true && row.boardLimit === 0 && row.seats.S && row.seats.S.name === 'Lena', 'the lobby lists people at the table, locked seats and the time limit');
  // --- closing a table
  const k = await client(lc, 'Kim');
  k.act('close'); await until(() => k.notfound || k.errs.some(e => /Only the host/.test(e)));
  check(!k.notfound && k.errs.some(e => /Only the host/.test(e)), 'only the host can close the table');
  a.act('close'); await until(() => a.notfound && k.notfound);
  check(a.notfound && a.notfound.closed && k.notfound, 'the host closes the table and everyone at it is told');
  let gone = false;
  for (const end = Date.now() + 6000 + 2 * RTT; !gone && Date.now() < end;) { await sleep(500); gone = !(await (await fetch(BASE + '/api/tables')).json()).tables.some(x => x.code === lc); }
  const z = await client(lc, 'Zoe');
  check(gone && z.notfound && !z.notfound.closed, '... it leaves the lobby and its code no longer opens a table');
  z.ws.close();
}

// --- closing a team match closes both rooms
if (part('match2')) {
  const mm = await (await post({ secret: sec('alice'), name: 'Alice', tableName: 'match2', priv: true, match: true })).json();
  const a = await client(mm.code, 'Alice');
  const c = await client(a.t().match.otherCode, 'Cara');
  a.act('close'); await until(() => a.notfound && c.notfound);
  check(a.notfound && c.notfound, 'closing one room of a team match closes the other room too');
}

// --- play a deal again (host only), not in a team match
if (part('replay')) {
  const { code: rc } = await (await post({ secret: sec('alice'), name: 'Alice', tableName: 'replay', priv: false })).json();
  const a = await client(rc, 'Alice'), b = await client(rc, 'Bob');
  await sitWait(b, 'N');
  await robots(a, ['E', 'W']);
  check(await quickBoard(a, b), 'a board finished');
  const h1 = a.hist[0], bd = a.t().board; // board 1 (if it was passed out, toPlay has moved on to the next one)
  b.act('next', { replay: 1 }); await until(() => b.errs.some(e => /Only the host/.test(e)) || a.t().phase !== 'done');
  check(a.t().phase === 'done' && b.errs.some(e => /Only the host/.test(e)), 'only the host can deal a board again');
  a.act('next', { replay: 1 }); await until(() => a.t().board === bd + 1);
  const t2 = a.t();
  check(t2.board === bd + 1 && t2.replayOf === 1 && t2.dealer === h1.dealer && t2.vul === h1.vul && JSON.stringify(t2.hands.S.slice().sort()) === JSON.stringify(h1.hands.S.slice().sort()), 'the host deals board 1 again (same cards, dealer and vulnerability)');
  check(Object.entries(t2.hands).every(([s, h]) => s === 'S' || h.every(x => x.startsWith('?'))), '... and the other hands stay hidden as usual');
  check(await quickBoard(a, b) && a.hist.some(h => h.board === bd + 1 && h.replayOf === 1), '... and its record says which board it repeats');
  a.ws.close(); b.ws.close();
}
if (part('match3')) {
  const mm = await (await post({ secret: sec('alice'), name: 'Alice', tableName: 'match3', priv: true, match: true })).json();
  const a = await client(mm.code, 'Alice'), b = await client(mm.code, 'Bob');
  await sitWait(b, 'N');
  await robots(a, ['E', 'W']);
  await quickBoard(a, b);
  const bd = a.t().board; // (a passed-out board moves on to the next one)
  a.act('next', { replay: 1 }); await until(() => a.errs.some(e => /fixed deals/.test(e)) || a.t().board !== bd);
  check(a.t().board === bd && a.errs.some(e => /fixed deals/.test(e)), 'a team match never deals a board again (' + a.t().phase + ' ' + a.t().board + ' ' + a.errs.join('; ') + ')');
  a.act('close'); await until(() => a.notfound, SETTLE);
  a.ws.close(); b.ws.close();
}

// --- a robot's claim when a person is its dummy: the person answers it themself
// (only a board where North, a robot, declares opposite the human South shows this; up to about 90 seconds of boards)
if (part('dummyclaim')) {
  const { code: dc } = await (await post({ secret: sec('dora'), name: 'Dora', tableName: 'dummy claim', priv: false })).json();
  const a = await client(dc, 'Dora');
  await robots(a, ['N', 'E', 'W']);
  let seen = null; const t0 = Date.now();
  while (!seen && Date.now() - t0 < 90000 + 40 * RTT) {
    const t = a.t();
    if (t.claim) {
      if (t.contract.declarer === 'N' && t.claim.by === 'N' && t.claim.need.includes('S')) { seen = t.claim; break; }
      if (t.claim.need.includes('S') && !t.claim.acc.S) await a.actWait('respond', true); else await sleep(300);
      continue;
    }
    if (t.phase === 'done') { await a.actWait('next'); continue; }
    // not the board we want: South concedes as a defender
    if (t.phase === 'play' && (t.contract.declarer === 'E' || t.contract.declarer === 'W')) { await a.actWait('claim', 0); continue; }
    if (t.phase === 'auction' && auctionTurn(t.dealer, t.auction) === 'S') {
      // raise North's suit opening once, so North declares more often; otherwise pass
      const last = [...t.auction].reverse().find(x => /^[1-7]/.test(x.call)), mine = t.auction.some(x => x.by === 'S' && x.call !== 'P');
      const raise = last && last.by === 'N' && !mine && !/NT$/.test(last.call) && +last.call[0] < 4 ? (+last.call[0] + 1) + last.call.slice(1) : 'P';
      await a.actWait('call', raise); continue;
    }
    if (humanMove({ S: a })) await until(() => a.t() !== t, REPLY); else await sleep(100);
  }
  if (seen) {
    await sleep(SETTLE);
    const t = a.t();
    check(t.claim && !t.claim.acc.S && t.phase === 'play', 'a robot declarer\'s claim waits for its human dummy\'s answer');
    a.act('respond', false); await until(() => !a.t().claim && a.chat.some(x => /South rejected the claim/.test(x.text)));
    check(!a.t().claim && a.chat.some(x => /South rejected the claim/.test(x.text)), '... who can reject it');
  } else console.log('skip  a robot declarer\'s claim with a human dummy (no such board came up in time)');
  a.ws.close();
}

// --- friends mode: a robot standing in for an away player never sends that person's cards to another browser
if (part('subs')) {
  const { code: sc } = await (await post({ secret: sec('alice'), name: 'Alice', tableName: 'subs', priv: true })).json();
  const a = await client(sc, 'Alice'); let b = await client(sc, 'Bob');
  await sitWait(b, 'N');
  await robots(a, ['E', 'W']);
  b.ws.close(); await until(() => a.t().away && a.t().away.N);
  check(a.t().away && a.t().away.N, 'a player whose connection closes is marked away');
  a.act('sub', 'N'); await until(() => a.t().subs && a.t().subs.N && a.chat.some(x => /A robot is playing for North/.test(x.text)));
  check(a.t().subs && a.t().subs.N && a.chat.some(x => /A robot is playing for North/.test(x.text)), 'their partner can let a robot play for them at once');
  const nCards = () => a.t().play.tricks.flatMap(x => x.cards).filter(c => c.seat === 'N').length;
  await until(() => (a.t().phase === 'play' && nCards() >= 3) || a.t().phase === 'done' || (humanMove({ S: a }) && false), 60000 + 30 * RTT, 300);
  check(a.t().phase === 'done' || nCards() >= 3, 'the stand-in bids and plays for North');
  check(!a.thinks.some(x => x.view.seat === 'N'), 'no think request carries the away player\'s cards (' + a.thinks.length + ' think requests)');
  b = await client(sc, 'Bob'); await until(() => !a.t().subs.N && !a.t().away.N && a.chat.some(x => /Bob is back/.test(x.text)));
  check(!a.t().subs.N && !a.t().away.N && a.chat.some(x => /Bob is back/.test(x.text)), 'when they come back they take over from the robot');
  a.ws.close(); b.ws.close();
}


// --- friends mode: a browser that doesn't answer think requests (asleep) stops being asked on every card
if (part('sleepy')) {
  const { code: fc } = await (await post({ secret: sec('alice'), name: 'Alice', tableName: 'sleepy', priv: true })).json();
  const a = await client(fc, 'Alice');
  await robots(a, ['N', 'E', 'W']);
  const robotCardsOf = h => h.contract ? h.tricks.flatMap(x => x.cards).filter(c => !(c.seat === 'S' || (c.seat === 'N' && h.contract.declarer === 'S'))).length : 0;
  const robotCards = () => { const t = a.t(); return t.phase === 'play' ? t.play.tricks.flatMap(x => x.cards).filter(c => !(c.seat === 'S' || (c.seat === 'N' && t.contract.declarer === 'S'))).length : 0; };
  let n = 0; const counted = new Set(); // robot cards played (over the boards it takes)
  await until(() => {
    if (a.t().phase === 'done') { const h = a.hist[a.hist.length - 1]; if (h && !counted.has(h.board)) { counted.add(h.board); n += robotCardsOf(h); } nextOnce(a); return false; }
    return n + robotCards() >= 16 || (humanMove({ S: a }) && false);
  }, 120000 + 60 * RTT, 300);
  n += a.t().phase === 'play' ? robotCards() : 0;
  check(n >= 8 && a.thinks.length <= 2 + Math.ceil(n / 8) + 1, `a browser that let two think requests run out is rarely asked again (${a.thinks.length} requests for ${n} robot cards)`);
  a.act('close'); await until(() => a.notfound, SETTLE); a.ws.close();
}

// --- time limit, and the host's job passing on while the host is away. These need the server started with a short
// minute: npx wrangler dev --var TEST_TIME_SCALE:0.0167 (a minute is a second); otherwise they are skipped.
if (part('clock')) {
  const { code: tc } = await (await post({ secret: sec('alice'), name: 'Alice', tableName: 'clock', priv: false })).json();
  const a = await client(tc, 'Alice'), b = await client(tc, 'Bob');
  await sitWait(b, 'N');
  await robots(a, ['E', 'W']);
  a.act('settings', { boardLimit: 5 }); await until(() => a.t().boardLimit === 5 && a.chat.some(x => /Time limit set to 5 minutes/.test(x.text)));
  check(a.t().boardLimit === 5 && a.chat.some(x => /Time limit set to 5 minutes/.test(x.text)), 'the host sets a time limit');
  const fast = await until(() => a.t().timeUp, 9000 + 2 * RTT);
  if (fast) {
    check(a.chat.some(x => /Time's up/.test(x.text)), 'when the time is up everyone is told');
    a.errs.length = 0; a.act('call', 'P'); a.act('claim', 0); await until(() => a.errs.some(e => /Time's up/.test(e)));
    check(a.errs.some(e => /Time's up/.test(e)), '... and the players can no longer bid, play or claim');
    check(await until(() => a.t().phase === 'done', 120000), 'the robots finish the board, for the people too');
    // host away: Alice's connection closes; after two (scaled) minutes the next action hands the job to Bob
    a.act('next'); await until(() => a.t().phase !== 'done');
    a.ws.close(); await sleep(2600 + SETTLE);
    b.act('chat', 'still there?'); await until(() => b.t().host !== b.t().createdBy && b.chat.some(x => /Bob is now the host, as the host is away/.test(x.text)));
    check(b.t().host !== b.t().createdBy && b.chat.some(x => /Bob is now the host, as the host is away/.test(x.text)), 'a host who is away hands the job to a seated player who is here');
  } else { console.log('skip  time limit and host away (start the server with --var TEST_TIME_SCALE:0.0167 to check them)'); a.ws.close(); }
  b.ws.close();
}

console.log(failed ? `\n${failed} check(s) FAILED` : '\nall checks passed');
process.exit(failed ? 1 : 0);
