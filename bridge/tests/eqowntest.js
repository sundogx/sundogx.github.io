// The equal-card check (js/bots.js bpEqChecks, ROLL_EQPEN), the replay check (bpHxDecs, ROLL_HXPEN) and the switch-lead
// check (bpSwLx, ROLL_SWPEN, off by default) read a seat's earlier cards only when a robot played them by the robots'
// own play (bpOwnPlay, robotSeat): not at a friends-mode table (a player's browser works out the robots' cards there by
// double-dummy sampling, js/net.js 'think'), not in the page (t.local), not a person's seat, not a robot standing in for
// an away player (t.subs). Default play on a server table is unchanged. Run: node tests/eqowntest.js [boards=10]
const assert = require('node:assert/strict');
Object.assign(globalThis, require('../js/engine.js'));
const B = require('../js/bots.js');

// 1. bpEqChecks on one position. 3NT by South; trick 1: W S2, N S3, E SQ, S SK. East won over dummy's S3 with the Q
// while the SJ was unseen, so a robot East holds no SJ (it would have won with the lower card): one check, from
// declarer's view (hidden E and W).
const H = s => s.split(' ');
const hands = {
  N: H('S3 S5 S6 H2 H3 H4 H5 D2 D3 D4 D5 C2 C3'),
  E: H('SQ S7 H6 H7 H8 H9 D6 D7 D8 D9 C4 C5 C6'),
  S: H('SA SK S4 HA HK HQ HJ DA DK DQ CA CK CQ'),
  W: H('S2 SJ ST S9 S8 HT DJ DT CJ CT C9 C8 C7'),
};
const c = { level: 3, strain: 'N', declarer: 'S' }, play = { tricks: [] };
for (const [s, x] of [['W', 'S2'], ['N', 'S3'], ['E', 'SQ'], ['S', 'SK']]) { assert.equal(playTurn(play, c), s); applyPlay(play, c, s, x); }
const hidden = ['E', 'W'], pool = [...remainingHand(hands, play, 'E'), ...remainingHand(hands, play, 'W')].sort();
const robots = () => ({ N: { kind: 'robot' }, E: { kind: 'robot' }, S: { kind: 'robot' }, W: { kind: 'robot' } });
const eq = t => B.bpEqChecks(play, hidden, pool, 'S', c, t);
const read = t => { const r = eq(t); return !!r && r.some(x => x.j === 0); };
assert.equal(typeof B.bpEqChecks, 'function', 'js/bots.js exports bpEqChecks');
assert.ok(read({}), 'a table without seats (tests): all robots, read');
assert.ok(read({ seats: robots() }), 'a public server table of robots: read');
assert.ok(read({ private: true, friends: false, seats: robots() }), 'a private table in strangers mode (robots play on the server): read');
assert.ok(!read({ private: true, seats: robots() }), 'a private table (friends mode by default): not read');
assert.ok(!read({ private: true, friends: true, seats: robots() }), 'a friends-mode table: not read');
assert.ok(!read({ local: true, seats: robots() }), 'the page (t.local): not read');
assert.ok(!read({ local: true }), 'the page\'s table handed to the solver worker (js/analysis.js robotDDCardStd: no seats): not read');
assert.ok(!read({ seats: { ...robots(), E: { kind: 'human', id: 'x' } } }), 'a person\'s seat: not read');
assert.ok(!read({ seats: { ...robots(), E: { kind: 'human', id: 'x' } }, subs: { E: true } }), 'a robot standing in for an away player: not read');
// a person may have played the seat's earlier cards this board: an empty seat (its player just left), or a robot put in
// during the board (js/table.js robotIn notes the board in since); the next board it is read again
assert.ok(!read({ board: 3, seats: { ...robots(), E: null } }), 'an empty seat: not read');
assert.ok(!read({ board: 3, seats: { ...robots(), E: { kind: 'robot', since: 3 } } }), 'a robot put in during this board: not read');
assert.ok(read({ board: 4, seats: { ...robots(), E: { kind: 'robot', since: 3 } } }), 'the board after: read');
assert.equal(B.bpOwnPlay({ seats: robots() }), true);
assert.equal(B.bpOwnPlay({ private: true, seats: robots() }), false);
assert.equal(B.bpOwnPlay({ local: true }), false);

// 2. Whole boards (robots on all four seats, endgame search and rollouts on): at a friends-mode table the play is the
// same with the equal-card and switch-lead checks on (ROLL_EQPEN 3, ROLL_SWPEN 3) as off, and the replay check (ROLL_HXPEN 1) reads no seat
// (HX_SEEN stays empty); at a public table both checks are in use (sanity: these boards exercise them).
function board(g, t0, knobs) {
  const rand = seededRand('eqown:' + g), hs = deal(rand), dealer = boardDealer(g + 1), vul = boardVul(g + 1), auction = [];
  while (!auctionOver(auction)) { const s = auctionTurn(dealer, auction); const r = B.botCall(hs[s], s, dealer, auction, vul); auction.push({ call: r.call, by: s }); }
  const ct = finalContract(auction); if (!ct) return null;
  const t = { ...t0, hands: hs, auction, contract: ct, vul, phase: 'play', play: { tricks: [] }, seats: robots() }, out = [];
  const sv = {}; for (const k in knobs) { sv[k] = globalThis[k]; globalThis[k] = knobs[k]; }
  try { for (let i = 0; i < 52; i++) { const s = playTurn(t.play, ct), x = B.botPlay(t, s); out.push(x); applyPlay(t.play, ct, s, x); } }
  finally { for (const k in knobs) { if (sv[k] === undefined) delete globalThis[k]; else globalThis[k] = sv[k]; } }
  return out.join('');
}
const N = +process.argv[2] || 10;
let pubDiff = 0, friendsDiff = 0, hxPub = 0, hxFriends = 0, boards = 0;
for (let g = 0; g < N; g++) {
  const fr = { id: 'eqown', private: true, friends: true }, pub = { id: 'eqown', private: false };
  const a = board(g, pub, { ROLL_EQPEN: 3, ROLL_CXPEN: 0 }); // (the auction replay check off: with it these few boards play the same either way)
  if (a == null) continue;
  boards++;
  if (a !== board(g, pub, { ROLL_EQPEN: 0, ROLL_CXPEN: 0 })) pubDiff++;
  if (board(g, fr, { ROLL_EQPEN: 3, ROLL_SWPEN: 3 }) !== board(g, fr, { ROLL_EQPEN: 0 })) friendsDiff++;
  globalThis.HX_SEEN = []; board(g, pub, { ROLL_HXPEN: 1 }); hxPub += globalThis.HX_SEEN.length;
  globalThis.HX_SEEN = []; board(g, fr, { ROLL_HXPEN: 1 }); hxFriends += globalThis.HX_SEEN.length;
  delete globalThis.HX_SEEN;
}
console.log(`eqowntest: ${boards} boards; play changed by the equal-card check: public ${pubDiff}, friends mode ${friendsDiff} (with the switch-lead check too); replay check reads: public ${hxPub}, friends mode ${hxFriends}`);
assert.equal(friendsDiff, 0, 'friends mode: the equal-card and switch-lead checks change no card');
assert.equal(hxFriends, 0, 'friends mode: the replay check reads no seat');
assert.ok(pubDiff > 0 && hxPub > 0, 'public table: both checks are in use on these boards');
console.log('eqowntest: ok');
