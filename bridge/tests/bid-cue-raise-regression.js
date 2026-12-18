// Run with node tests/bid-cue-raise-regression.js.
const assert = require('node:assert/strict');
const { SEATS, auctionOver, auctionTurn, finalContract, isLegalCall } = require('../js/engine.js');
const { botCall, _describe, _metas } = require('../js/bidding.js');

const dealer = 'S', vul = 'Both';
const hands = {
  N: 'S9 S6 S5 H8 H3 DQ DJ DT D8 D7 D4 CK C6',
  E: 'SA SK SQ S8 S2 H6 H5 H2 DA D9 D6 D3 C4',
  S: 'S7 HA HQ H9 H4 DK CJ CT C9 C7 C5 C3 C2',
  W: 'SJ ST S4 S3 HK HJ HT H7 D5 D2 CA CQ C8',
};

// From cue-shortness-dev-a, board 15335. East has 13 HCP and a singleton club.
const auction = [];
while (!auctionOver(auction)) {
  assert.ok(auction.length < 60);
  const by = auctionTurn(dealer, auction);
  const result = botCall(hands[by].split(' '), by, dealer, auction, vul);
  assert.ok(isLegalCall(dealer, auction, result.call));
  auction.push({ by, ...result });
}
assert.equal(auction.map(a => a.call).join(' '), '1C P 1D 1S P 2C P 4S P P P');
assert.deepEqual(finalContract(auction), { level: 4, strain: 'S', doubled: 0, declarer: 'E' });

const plain = auction.map(({ by, call }) => ({ by, call }));
const cue = _metas(plain, vul)[5];
assert.equal(cue.lo, 8);
assert.equal(cue.f, 1);
assert.equal(cue.agree, 'S');
assert.deepEqual(cue.mn, { S: 3 });
assert.equal(_describe(plain, 5, vul), 'Cue bid: 3+ spades, limit raise or better (10+ points counting shortness)');
assert.equal(_describe(plain, 7, vul), 'To play: 15-21 points');

// The same high cards without the singleton still sign off.
const flat = 'SA SK SQ S8 S2 H6 H5 H2 DA D9 D6 C4 C3'.split(' ');
assert.equal(botCall(flat, 'E', dealer, plain.slice(0, 7), vul).call, '2S');

// Opener and an overcaller after a three-level cue still use their existing thresholds.
const fromNorth = spec => spec.split(' ').map((call, i) => ({ call, by: SEATS[i % SEATS.length] }));
const opener = 'S4 HA HQ H9 H8 H6 DK DT D8 D4 CK CT C3'.split(' ');
assert.equal(botCall(opener, 'N', 'N', fromNorth('1H 1S 2S P'), 'NS').call, '3H');

const overcaller = 'SA SJ S3 HK H9 H8 H7 H5 DK DQ D8 D5 C8'.split(' ');
assert.equal(botCall(overcaller, 'E', 'N', fromNorth('1C 1H 2S 3C P'), 'None').call, '3H');

console.log('bid-cue-raise-regression: acceptance, sign-offs and call meanings passed');
