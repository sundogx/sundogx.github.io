// (round 66) The opening lead read (js/bots.js ROLL_LPEN / ROLL_ELPEN: a layout whose hidden opening leader would not
// lead that card by the robots' convention costs misfit points) reads the card's details only when the leader is a robot
// seat (robotSeat); for a person (or any seat in the page or at a friends-mode table) it is ROLL_LHUM: 2 the robots'
// card, 1 bpLeadAny (any card a common method leads), 0 none. Default play at robot tables is unchanged.
// Run: node tests/leadhumtest.js [boards=6]
const assert = require('node:assert/strict');
Object.assign(globalThis, require('../js/engine.js'));
const B = require('../js/bots.js');
const { leadCardOf } = require('../js/leads.js');
const LHUM_DEFAULT = +(process.env.LHUM_DEFAULT ?? 1); // js/bots.js ROLL_LHUM

// 1. bpLeadAny(rank mask of the leader's cards in the suit, strain, card)
const M = s => { let m = 0; for (const ch of s) m |= 1 << RANKS.indexOf(ch); return m; };
const any = (h, strain, x) => B.bpLeadAny(M(h), strain, 'S' + x);
assert.ok(any('AK74', 'H', 'A') && any('AK74', 'H', 'K') && !any('AK74', 'H', '4'), 'against a suit from AK: A or K, no spot card');
assert.ok(any('A863', 'H', 'A') && !any('A863', 'H', '3') && !any('A863', 'H', '6'), 'against a suit: no underleading an ace');
assert.ok(any('A863', 'N', '3') && any('A863', 'N', '6'), 'against NT: 4th or 3rd best from A863');
assert.ok(any('KQ7', 'N', 'K') && !any('KQ7', 'N', '7') && !any('KQ7', 'N', 'Q'), 'from three headed by touching honours: the top');
assert.ok(any('KQ74', 'N', 'K') && any('KQ74', 'N', '4') && any('KQ74', 'N', '7'), 'KQxx against NT: K, 4th or 3rd best');
assert.ok(any('Q862', 'S', '2') && any('Q862', 'S', '6') && !any('Q862', 'S', 'Q') && !any('Q862', 'S', '8'), 'Q862: 4th or 3rd best, not the Q or 2nd best');
assert.ok(any('K9742', 'N', '2') && any('K9742', 'N', '4') && !any('K9742', 'N', 'K'), 'K9742: 4th or 5th best');
assert.ok(any('862', 'H', '8') && any('862', 'H', '6') && any('862', 'H', '2'), 'three small: top, middle or low');
assert.ok(any('K74', 'H', '4') && !any('K74', 'H', 'K') && !any('K74', 'H', '7'), 'K74: low');
assert.ok(any('KJT3', 'N', 'J') && any('KJT3', 'N', '3'), 'interior sequence: J or 4th best');
assert.ok(any('Q7', 'H', 'Q') && !any('Q7', 'H', '7') && any('7', 'H', '7'), 'doubleton: the top; singleton');
for (let m = 1; m < 8192; m += 37) for (const st of ['N', 'H']) { // every card the robots lead is one too
  const h = []; for (let q = 12; q >= 0; q--) if (m & (1 << q)) h.push('S' + RANKS[q]);
  assert.ok(B.bpLeadAny(m, st, leadCardOf(h, st)), 'leadCardOf ' + h.join('') + ' ' + st);
}

// 2. bpLeadHum(t, leader): 2 for a robot seat whatever ROLL_LHUM is; ROLL_LHUM for a person
const robots = () => ({ N: { kind: 'robot' }, E: { kind: 'robot' }, S: { kind: 'robot' }, W: { kind: 'robot' } });
const person = () => ({ ...robots(), W: { kind: 'human', id: 'x' } });
const withK = (v, f) => { const o = globalThis.ROLL_LHUM; globalThis.ROLL_LHUM = v; try { return f(); } finally { if (o === undefined) delete globalThis.ROLL_LHUM; else globalThis.ROLL_LHUM = o; } };
for (const v of [0, 1, 2]) withK(v, () => {
  assert.equal(B.bpLeadHum({}, 'W'), 2, 'a table without seats (tests): robots');
  assert.equal(B.bpLeadHum({ seats: robots() }, 'W'), 2, 'a robot leader at a server table');
  assert.equal(B.bpLeadHum({ seats: person() }, 'W'), v, 'a person');
  assert.equal(B.bpLeadHum({ seats: person(), subs: { W: true } }, 'W'), v, 'a robot standing in for an away player');
  assert.equal(B.bpLeadHum({ local: true, seats: robots() }, 'W'), v, 'the page (t.local)');
});
assert.equal(B.bpLeadHum({ seats: person() }, 'W'), LHUM_DEFAULT, 'the default for a person');

// 3. Whole boards (endgame search and rollouts on). Robots in all seats: the play is the same whatever ROLL_LHUM is.
// A person leads (here botLead's card; the rest played by botPlay): ROLL_LHUM 0 plays as the read off (ROLL_LPEN 0,
// ROLL_ELPEN 0).
function board(g, seats, knobs) {
  const rand = seededRand('leadhum:' + g), hs = deal(rand), dealer = boardDealer(g + 1), vul = boardVul(g + 1), auction = [];
  while (!auctionOver(auction)) { const s = auctionTurn(dealer, auction); const r = B.botCall(hs[s], s, dealer, auction, vul); auction.push({ call: r.call, by: s }); }
  const ct = finalContract(auction); if (!ct) return null;
  const t = { id: 'leadhum', private: false, hands: hs, auction, contract: ct, vul, phase: 'play', play: { tricks: [] }, seats: seats(ct) }, out = [];
  const sv = {}; for (const k in knobs) { sv[k] = globalThis[k]; globalThis[k] = knobs[k]; }
  try { for (let i = 0; i < 52; i++) { const s = playTurn(t.play, ct), x = B.botPlay(t, s); out.push(x); applyPlay(t.play, ct, s, x); } }
  finally { for (const k in knobs) { if (sv[k] === undefined) delete globalThis[k]; else globalThis[k] = sv[k]; } }
  return out.join('');
}
const N = +process.argv[2] || 6, hum = ct => ({ ...robots(), [nextSeat(ct.declarer)]: { kind: 'human', id: 'x' } });
let boards = 0, readDiff = 0;
for (let g = 0; g < N; g++) {
  const a = board(g, robots, { ROLL_LHUM: 0 }); if (a == null) continue;
  boards++;
  assert.equal(a, board(g, robots, { ROLL_LHUM: 2 }), 'robots only: ROLL_LHUM changes nothing, board ' + g);
  const h0 = board(g, hum, { ROLL_LHUM: 0 });
  assert.equal(h0, board(g, hum, { ROLL_LHUM: 2, ROLL_LPEN: 0, ROLL_ELPEN: 0 }), 'a person leads, ROLL_LHUM 0: as the read off, board ' + g);
  if (h0 !== board(g, hum, { ROLL_LHUM: 2 })) readDiff++;
}
console.log(`leadhumtest ok (${boards} boards; reading the person's lead as a robot's changed the play on ${readDiff})`);
