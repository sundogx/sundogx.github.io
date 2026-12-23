// The auction replay check (js/bots.js cxSeats, ROLL_CXPEN). 1. botCallOn(botCallCtx(...), evalMasks(hand)) (js/bidding.js)
// is botCall's call on random hands at every point of robot auctions, and reads only each suit's length and A K Q J T
// (evKey: the check's memo key). 2. Only robots' calls are read: not a person's seat, not at a friends-mode table, not in
// the page; and with the knob off nothing is. Run: node tests/cxcalltest.js [auctions=150] [boards=4]
const assert = require('node:assert/strict');
Object.assign(globalThis, require('../js/engine.js'));
const B = require('../js/bots.js'), Y = require('../js/bidding.js');
const N = +process.argv[2] || 150, M = +process.argv[3] || 4;
const masks = h => { const W = [0, 0, 0, 0]; for (const x of h) W['SHDC'.indexOf(x[0])] |= 1 << rankOf(x); return W; };
const bits = m => { let n = 0; for (; m; m &= m - 1) n++; return n; };
const auctionOf = (hs, dealer, vul) => { const a = []; while (!auctionOver(a)) { const s = auctionTurn(dealer, a); a.push({ call: B.botCall(hs[s], s, dealer, a, vul).call, by: s }); } return a; };
let n = 0;
for (let g = 0; g < N; g++) {
  const rand = seededRand('cxcall:' + g), hs = deal(rand), dealer = boardDealer(g + 1), vul = boardVul(g + 1), a = auctionOf(hs, dealer, vul), other = deal(rand);
  for (let i = 0; i < a.length; i++) {
    const p = a.slice(0, i), s = a[i].by, k = Y.botCallCtx(s, dealer, p, vul);
    for (const h of [hs[s], other.N, other.E, other.S, other.W]) {
      const W = masks(h), call = B.botCall(h, s, dealer, p, vul).call;
      assert.equal(Y.botCallOn(k, Y.evalMasks(W)), call, `${h.join(' ')} after ${p.map(x => x.call).join(' ')}`);
      const V = W.map(m => { let v = m & 0x1f00, c = bits(m) - bits(v); for (let r = 0; c > 0; r++, c--) v |= 1 << r; return v; }); // the lowest spots instead
      assert.equal(Y.evKey(V), Y.evKey(W)); assert.equal(Y.botCallOn(k, Y.evalMasks(V)), call, 'other spot cards, the same call'); n++;
    }
  }
}
const seen = (g, t0, pen) => {
  const hs = deal(seededRand('cxcall:' + g)), dealer = boardDealer(g + 1), vul = boardVul(g + 1), a = auctionOf(hs, dealer, vul), ct = finalContract(a); if (!ct) return [];
  const seats = {}; for (const s of SEATS) seats[s] = { kind: 'robot' };
  const t = { hands: hs, auction: a, contract: ct, vul, phase: 'play', play: { tricks: [] }, seats, ...t0(seats, ct) };
  globalThis.HX_SEEN = []; if (pen != null) globalThis.ROLL_CXPEN = pen;
  try { for (let i = 0; i < 40; i++) { const s = playTurn(t.play, ct); applyPlay(t.play, ct, s, B.botPlay(t, s)); } return globalThis.HX_SEEN.filter(x => x[2] === 'calls').map(x => x[1]); }
  finally { delete globalThis.HX_SEEN; delete globalThis.ROLL_CXPEN; }
};
let read = 0;
for (let g = 0; g < M; g++) {
  let who = null;
  read += seen(g, () => ({}), 1).length;
  assert.equal(seen(g, () => ({}), 0).length, 0, 'ROLL_CXPEN 0: no calls read');
  assert.ok(!seen(g, (seats, ct) => { who = nextSeat(ct.declarer); seats[who] = { kind: 'human', id: 'x' }; return {}; }, 1).includes(who), 'a person\'s calls: not read');
  assert.equal(seen(g, () => ({ private: true }), 1).length, 0, 'a friends-mode table: not read');
  assert.equal(seen(g, () => ({ local: true }), 1).length, 0, 'the page: not read');
}
assert.ok(read > 0, 'robots\' calls at a server table: read');
console.log(`cxcalltest: ${n} calls the same, ${read} seats' calls read on ${M} boards: ok`);
