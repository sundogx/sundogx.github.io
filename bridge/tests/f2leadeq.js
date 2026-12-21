// f2: botLeadWith(hand, botLeadCtx(...)) = botLead(hand, ...) on random robot auctions and random leader hands
Object.assign(globalThis, require('../js/engine.js'));
const B = require('../js/bots.js'), L = require('../js/leads.js'); globalThis.shown = B.shown;
let n = 0, bad = 0;
for (let g = 0; g < 3000; g++) {
  const rand = seededRand('f2leq:' + g), hands = deal(rand), dealer = boardDealer(g + 1), vul = boardVul(g + 1), auction = [];
  while (!auctionOver(auction)) { const s = auctionTurn(dealer, auction); const r = B.botCall(hands[s], s, dealer, auction, vul); auction.push(r.alert ? { call: r.call, by: s, alert: r.alert } : { call: r.call, by: s }); }
  const ct = finalContract(auction); if (!ct) continue;
  const seat = nextSeat(ct.declarer), A = L.botLeadCtx(auction, ct, seat, vul);
  for (let k = 0; k < 5; k++) {
    const h = k ? sortHand(deal(seededRand('f2leqh:' + g + ':' + k)).N) : hands[seat];
    const a = L.botLead(h, auction, ct, seat, vul), b = L.botLeadWith(h, A, auction, ct, seat); n++;
    if (a !== b) { bad++; if (bad < 5) console.log('diff', g, a, b); }
    if (!k) { const t = { hands, auction, contract: ct, vul, play: { tricks: [] } }; globalThis.BOT_OFF = ['end']; const c = B.botPlay(t, seat); globalThis.BOT_OFF = undefined; if (c !== a) { bad++; console.log('botPlay diff', g, c, a); } }
  }
}
console.log('checked', n, 'differ', bad);
