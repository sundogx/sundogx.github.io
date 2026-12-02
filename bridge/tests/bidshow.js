// Prints robot auctions with all four hands, for reading the bidding by eye.
// Usage: node tests/bidshow.js [deals=10] [seed=1] [filter regexp on the auction, e.g. "^1S P 1N"]
Object.assign(globalThis, require('../js/engine.js'));
globalThis.BID_DEBUG = true;
const B = require('../js/bidding.js');
const { robotBoard, handText: show } = require('./lib/deal.js');
const n = +process.argv[2] || 10, seed = process.argv[3] || '1', re = process.argv[4] ? new RegExp(process.argv[4]) : null;
const rand = seededRand('bidshow-' + seed);
let shownN = 0;
for (let g = 0; g < 20000 && shownN < n; g++) {
  const { n: bn, dealer, vul, hands, auction } = robotBoard(rand, g + 1, { botCall: B.botCall });
  // the auction from the dealer, with passes before the opening dropped
  const text = auction.map(a => a.call).join(' ');
  if (re && !re.test(text)) continue;
  shownN++;
  console.log(`Board ${bn}, dealer ${dealer}, vul ${vul}`);
  SEATS.forEach(s => console.log(`  ${s} ${show(hands[s]).padEnd(22)} ${hcp(hands[s])}`));
  console.log('  ' + auction.map(a => `${a.by}:${a.call}${a.alert ? ` (${a.alert})` : ''}`).join(' '));
  const ct = finalContract(auction); console.log('  => ' + contractText(ct) + '\n');
}
