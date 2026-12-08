// Two-over-one: a three-card preference for opener's second major can leave a 4–3 fit.
// Run with node tests/bid-partner-regression.js.
const assert = require('node:assert/strict');
const { auctionOver, auctionTurn, finalContract, isLegalCall, suitLengths } = require('../js/engine.js');
const { botCall, shown, _metas } = require('../js/bidding.js');

const cases = [
  {
    name: 'four spades opposite three',
    dealer: 'W',
    vul: 'EW',
    hands: {
      N: 'SA SJ S5 S2 HT H6 H2 D7 D6 D3 CK CQ C4',
      E: 'SK SQ S6 HA HK HQ H9 DT CT C8 C7 C6 C3',
      S: 'ST S9 HJ H8 H7 H4 H3 DK D9 D2 CJ C5 C2',
      W: 'S8 S7 S4 S3 H5 DA DQ DJ D8 D5 D4 CA C9',
    },
    preference: '3S',
    calls: '1D P 2C P 2S P 3S P 4S P P P',
    contract: { level: 4, strain: 'S', doubled: 0, declarer: 'W' },
  },
  {
    name: 'four hearts opposite three',
    dealer: 'W',
    vul: 'Both',
    hands: {
      N: 'S9 S8 S4 S3 H8 H7 H6 H5 DQ D3 C5 C4 C2',
      E: 'SA S6 HJ HT H9 D9 D2 CA CK CQ C9 C8 C6',
      S: 'SJ S5 S2 HK HQ DJ DT D6 D5 D4 CT C7 C3',
      W: 'SK SQ ST S7 HA H4 H3 H2 DA DK D8 D7 CJ',
    },
    preference: '3H',
    calls: '1D P 2C P 2H P 3H P 4H P P P',
    contract: { level: 4, strain: 'H', doubled: 0, declarer: 'W' },
  },
  {
    name: 'five hearts opposite three still allows a slam try',
    dealer: 'N',
    vul: 'Both',
    hands: {
      N: 'SQ S8 S7 S3 HK HT H7 D8 D7 D3 CT C6 C5',
      E: 'SK SJ S6 S5 S4 HA HJ H8 H6 H4 CK CQ C4',
      S: 'ST S9 S2 H9 H3 DQ DJ D9 D2 CJ C9 C7 C3',
      W: 'SA HQ H5 H2 DA DK DT D6 D5 D4 CA C8 C2',
    },
    preference: '3H',
    calls: 'P 1S P 2D P 2H P 3H P 4N P 5D P 6H P P P',
    contract: { level: 6, strain: 'H', doubled: 0, declarer: 'E' },
  },
];

for (const { name, dealer, vul, hands, preference, calls, contract } of cases) {
  const cards = Object.fromEntries(Object.entries(hands).map(([seat, hand]) => [seat, hand.split(' ')]));
  const auction = [];
  while (!auctionOver(auction)) {
    assert.ok(auction.length < 60, `${name} auction must end`);
    const by = auctionTurn(dealer, auction);
    const result = botCall(cards[by], by, dealer, auction, vul);
    assert.ok(isLegalCall(dealer, auction, result.call), `${name} must bid legally`);
    auction.push({ by, ...result });
  }
  assert.equal(auction.map(({ call }) => call).join(' '), calls, name);
  assert.deepEqual(finalContract(auction), contract, name);

  // Read back the calls as entered by a player, with no robot alerts.
  const plain = auction.map(({ by, call }) => ({ by, call }));
  const raiseAt = plain.findIndex(({ call }) => call === preference);
  const responder = plain[raiseAt].by;
  const strain = preference[1];
  const meaning = _metas(plain.slice(0, raiseAt + 1), vul)[raiseAt];
  assert.equal(suitLengths(cards[responder])[strain], 3, name);
  assert.equal(shown(plain.slice(0, raiseAt + 1), responder, vul).len[strain], 3, name);
  assert.equal(meaning.agree, null, name);
  assert.equal(meaning.f, 2, name);
  if (contract.level === 4) {
    const gameAt = raiseAt + 2;
    assert.equal(_metas(plain.slice(0, gameAt + 1), vul)[gameAt].agree, null, name);
    assert.equal(shown(plain, contract.declarer, vul).len[strain], 4, name);
  }
}

console.log(`bid-partner-regression: ${cases.length} deals passed`);
