// Seeded boards with robot auctions, as the harnesses deal them.
// engine.js already has the seeded generator (seededRand(str): sfc32 seeded by a string) and deal(rand); this adds the
// loop every harness repeats: board number -> dealer and vulnerability, hands, and the robots' auction.
//   const { robotBoard, robotAuction, handText } = require('./lib/deal.js');
//   const rand = seededRand('myharness-' + seed);
//   for (let g = 0; g < N; g++) { const b = robotBoard(rand, g + 1); ... b.hands, b.dealer, b.vul, b.auction, b.contract }
// Keep each harness's seed string unchanged when migrating it, or its numbers will no longer reproduce.
const E = require('../../js/engine.js');
let defaultBotCall = null;
const botCallOf = () => defaultBotCall || (defaultBotCall = require('../../js/bidding.js').botCall);
// The robots' auction on these hands. botCall(hand, seat, dealer, auction, vul) -> { call, alert? } (js/bidding.js's by
// default; pass another copy, e.g. a fixture, to compare versions). max: stop after that many calls (returns long: true).
// Alerts are kept only when present (as the harnesses store them, so JSON caches match).
function robotAuction(hands, dealer, vul, botCall = botCallOf(), max = 60) {
  const auction = [];
  while (!E.auctionOver(auction)) {
    if (auction.length >= max) { auction.long = true; break; }
    const s = E.auctionTurn(dealer, auction), r = botCall(hands[s], s, dealer, auction, vul);
    auction.push(r.alert ? { call: r.call, by: s, alert: r.alert } : { call: r.call, by: s });
  }
  return auction;
}
// Board n (dealer and vulnerability by the Law 2 rotation) dealt from rand, bid by the robots.
function robotBoard(rand, n, { botCall, max } = {}) {
  const dealer = E.boardDealer(n), vul = E.boardVul(n), hands = E.deal(rand);
  const auction = robotAuction(hands, dealer, vul, botCall, max);
  return { n, dealer, vul, hands, auction, contract: E.finalContract(auction) };
}
// "AKQ2.J4.T987.32" (spades first, '-' for a void), as bidwhy.js reads hands.
const handText = h => E.SUITS.map(s => h.filter(c => c[0] === s).map(c => c[1]).join('') || '-').join('.');
module.exports = { robotAuction, robotBoard, handText };
