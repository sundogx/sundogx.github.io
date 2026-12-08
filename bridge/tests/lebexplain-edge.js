// Run with node tests/lebexplain-edge.js.
const assert = require('node:assert/strict');
Object.assign(globalThis, require('../js/engine.js'));
const { parsePBN } = require('../js/share.js');
const { botCall, shown, _describe, _metas } = require('../js/bidding.js');
globalThis.shown = shown;
const { ddAuctionLimits, ddSeatPen } = require('../js/ddplay.js');

const slowStayman = 'K8.K54.J76.AKQ43 J65.A87.KQT984.2 A942.QT63.A3.876 QT73.J92.52.JT95';
const cases = [
  {
    name: 'Responder can sign off in a five-card suit after relaying with a different long suit',
    deal: 'AJ3.AK863.Q8.JT8 KQT9542.J.JT.A73 -.QT974.K97543.Q4 876.52.A62.K9652',
    calls: '1N 2S 2N P 3C P 3H P P P',
    descriptions: { 6: 'To play: 0-7 points, 5+ hearts' },
    sampledSignoff: true,
  },
  {
    name: 'Opener can bid 3NT on responder’s diamond stopper after a double',
    deal: slowStayman,
    calls: '1N 2D 2N P 3C P 3D X 3N',
    scripted: [7],
    stoppers: { 6: ['D'], 8: [] },
    descriptions: {
      6: 'Stayman: 4 cards in an unbid major, game values, diamonds stopper',
      8: 'To play: 15+ points, partner showed a diamond stopper',
    },
  },
  {
    name: 'Without the double, the 3NT reply denies a four-card major',
    deal: slowStayman,
    calls: '1N 2D 2N P 3C P 3D P 3N',
    descriptions: { 8: 'To play: 15-17 points, no 4-card major' },
  },
  {
    name: 'A slow higher-suit response with merged meanings does not promise an invitation',
    deal: 'K8.K54.J76.AKQ43 J65.AQ7.KQT984.2 A94.JT863.A3.876 QT732.92.52.JT95',
    calls: '1N 2D 2N P 3C P 3H P P',
    scripted: [2],
    descriptions: { 6: '0-9 points, 5+ hearts' },
  },
  {
    name: 'After both majors have been bid, the cue can show four hearts',
    deal: 'K.QJT873.KJT9.72 AT865.K94.A54.A8 QJ9432.-.86.T9643 7.A652.Q732.KQJ5',
    calls: '1H 1N 2S 3S P 3N',
    scripted: [2, 4],
    descriptions: { 3: 'Stayman: 4+ hearts, game values, no spades stopper' },
  },
  {
    name: 'The slow cue also names the major when both majors have been bid',
    deal: 'K.QJT873.KJT9.72 T8765.AK9.A54.A8 QJ9432.-.86.T9643 A.6542.Q732.KQJ5',
    calls: '1H 1N 2S 2N P 3C P 3S P 3N',
    scripted: [2, 4],
    descriptions: { 7: 'Stayman: 4+ hearts, game values, spades stopper' },
  },
];

for (const { name, deal, calls, scripted = [], descriptions, stoppers = {}, sampledSignoff } of cases) {
  const { hands, dealer, vul } = parsePBN(`[Deal "N:${deal}"]\n[Dealer "N"]\n[Vulnerable "None"]`);
  const auction = [];
  for (const [i, call] of calls.split(' ').entries()) {
    const by = auctionTurn(dealer, auction);
    assert.ok(legalCalls(dealer, auction).includes(call), `${name}, call ${i + 1}: ${call} is legal`);
    if (!scripted.includes(i)) {
      assert.equal(botCall(hands[by], by, dealer, auction, vul).call, call, `${name}, call ${i + 1}`);
    }
    auction.push({ by, call });
  }
  const metas = _metas(auction, vul);
  for (const [i, suits] of Object.entries(stoppers)) assert.deepEqual(metas[i].stop, suits, name);
  if (sampledSignoff) {
    assert.equal(metas[6].mn.H, 5, name);
    const limits = ddAuctionLimits(auction, 'S', vul);
    assert.equal(limits.lenMin.H, 5, name);
    assert.equal(ddSeatPen(limits, hands.S), 0, name);
  }
  for (const [index, expected] of Object.entries(descriptions)) {
    const i = Number(index);
    assert.equal(_describe(auction, i, vul, metas), expected, name);
    assert.equal(_describe(auction.slice(0, i + 1), i, vul), expected, name);
  }
}
console.log(`lebexplain-edge: ${cases.length} auction and explanation fixtures passed`);
