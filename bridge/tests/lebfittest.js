// Slow Stayman over a natural 2D overcall of 1NT. Run with node tests/lebfittest.js.
const assert = require('node:assert/strict');
Object.assign(globalThis, require('../js/engine.js'));
globalThis.BID_DEBUG = true;
const { parsePBN } = require('../js/share.js');
const { robotAuction } = require('./lib/deal.js');
const { _describe } = require('../js/bidding.js');
const { leadLimits } = require('../js/leads.js');

const cases = [
  {
    name: 'Opener shows hearts, but neither partnership major fits',
    deal: 'AT43.J765.9.QT98 K76.KQT98.K7.A32 Q5.2.QJT86543.K5 J982.A43.A2.J764',
    dealer: 'W', vul: 'All',
    calls: 'P P 1N 2D 2N P 3C P 3D P 3H P 3S P 3N P P P',
  },
  {
    name: 'Opener shows spades and responder with hearts chooses 3NT',
    deal: '982.75432.T7.K52 KQ73.AT6.Q643.A7 A654.Q.KJ9852.Q6 JT.KJ98.A.JT9843',
    dealer: 'N', vul: 'NS',
    calls: 'P 1N 2D 2N P 3C P 3D P 3S P 3N P P P',
  },
  {
    name: 'Opener shows hearts first with both majors and then raises spades',
    deal: 'A872.K865.Q86.AK QJ53.A.JT7432.T4 KT96.QT.A95.Q632 4.J97432.K.J9875',
    dealer: 'W', vul: 'All',
    calls: 'P 1N 2D 2N P 3C P 3D P 3H P 3S P 4S P P P',
  },
  {
    name: 'Responder raises with a heart fit',
    deal: 'Q752.KT53.A2.QT6 AT84.Q97.T93.984 K63.AJ84.KJ.A752 J9.62.Q87654.KJ3',
    dealer: 'E', vul: 'NS',
    calls: 'P 1N 2D 2N P 3C P 3D P 3H P 4H P P P',
  },
];

for (const { name, deal, dealer, vul, calls } of cases) {
  const board = parsePBN(`[Deal "N:${deal}"]\n[Dealer "${dealer}"]\n[Vulnerable "${vul}"]`);
  const auction = robotAuction(board.hands, board.dealer, board.vul);
  assert.equal(auction.map(a => a.call).join(' '), calls, name);
}
for (const [suffix, expected] of [
  ['3H', /4\+ hearts, forcing one round/],
  ['3S', /4\+ spades, at most 3 hearts, forcing one round/],
  ['3S P 3N', /4\+ hearts.*at most 3 spades/],
  ['3H P 3S', /4\+ spades, at most 3 hearts, forcing one round/],
  ['3H P 3S P 4S', /Raise to game: .*4\+ spades/],
]) {
  const auction = ('1N 2D 2N P 3C P 3D P ' + suffix).split(' ').map((call, i) => ({ call, by: SEATS[i % 4] }));
  assert.match(_describe(auction, auction.length - 1, 'None'), expected);
}
const noSpadeFit = '1N 2D 2N P 3C P 3D P 3S P 3N P P P'.split(' ')
  .map((call, i) => ({ call, by: SEATS[i % 4] }));
const responder = leadLimits(noSpadeFit, 'S', 'None');
assert.equal(responder.lenMin.H, 4, 'opening-lead samples infer four hearts when responder declines spades');
assert.equal(responder.lenMax.S, 3, 'responder denies a spade fit');
console.log(`lebfittest: ${cases.length} auction regressions and matching explanations passed`);
