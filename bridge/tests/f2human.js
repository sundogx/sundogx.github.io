// f2: the replay check reads only robot seats: one side (or one defender) marked human, every seat bpHx reads is a robot
Object.assign(globalThis, require('../js/engine.js'));
const B = require('../js/bots.js');
globalThis.ROLL_HXPEN = 1; globalThis.HX_SEEN = [];
let bad = 0, n = 0;
for (let g = 0; g < 24; g++) {
  const rand = seededRand('f2hum:' + g), hands = deal(rand), dealer = boardDealer(g + 1), vul = boardVul(g + 1), auction = [];
  while (!auctionOver(auction)) { const s = auctionTurn(dealer, auction); const r = B.botCall(hands[s], s, dealer, auction, vul); auction.push({ call: r.call, by: s }); }
  const ct = finalContract(auction); if (!ct) continue;
  const mode = g % 3; // 0: declarer human, 1: both defenders human, 2: declarer's left-hand opponent human
  const human = s => mode === 0 ? s === ct.declarer : mode === 1 ? !sameSide(s, ct.declarer) : s === nextSeat(ct.declarer);
  const t = { hands, auction, contract: ct, vul, play: { tricks: [] }, seats: {} };
  for (const s of SEATS) t.seats[s] = { kind: human(s) ? 'human' : 'robot' };
  for (let i = 0; i < 52; i++) { const s = playTurn(t.play, ct); globalThis.BOT_EXP = ['end']; applyPlay(t.play, ct, s, B.botPlay(t, s)); }
}
let calls = 0; // (seats whose calls are read, the auction replay check: [viewer, seat, 'calls', kind])
for (const [v, d, k, kc] of globalThis.HX_SEEN) { if (k === 'calls') calls++; else n++; if ((k === 'calls' ? kc : k) !== 'robot') bad++; }
console.log('replayed decisions', n, 'and seats\' calls', calls, 'of human seats', bad);
