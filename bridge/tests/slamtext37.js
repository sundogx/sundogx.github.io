// Scan robot slam auctions for generic explanations; also hash all auctions (robot calls unchanged check).
//   node tests/slamtext37.js [boards]
Object.assign(globalThis, require('../js/engine.js'));
const B = require('../js/bots.js');
require('./lib/vmload.js').loadPage('bidding.js');
const crypto = require('crypto');
const N = +process.argv[2] || 3000; let seed = 12345;
Math.random = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x80000000; };
const h = crypto.createHash('sha1'); const counts = {}, ex = {};
for (let g = 0; g < N; g++) {
  const n = g + 1, dealer = boardDealer(n), vul = boardVul(n), hands = deal(), auction = [];
  while (!auctionOver(auction) && auction.length < 40) { const s = auctionTurn(dealer, auction); const r = B.botCall(hands[s], s, dealer, auction, vul); auction.push({ call: r.call, by: s, alert: r.alert }); }
  const line = auction.map(x => x.call).join(' '); h.update(line + '\n');
  const d = describeAuction(auction, vul);
  let slamy = false;
  auction.forEach((a, i) => {
    if (a.call === '4N' || /^[5-7]/.test(a.call)) slamy = true;
    if (!slamy || a.call === 'P' || a.call === 'X' || a.call === 'XX') return;
    if (!/^[4-7]/.test(a.call)) return;
    const t = d[i] || '';
    if (process.env.ALL ? /^(Sign-off in|Small slam|Grand slam:|Accepts the slam)/.test(t) : (/^(To play|Natural|Rebids|Sign-off$|Raise)/i.test(t) || t.length < 14)) {
      const k = t.replace(/\d+-\d+ HCP|\d+\+? HCP/g, '#').slice(0, 40) + ' | ' + a.call;
      counts[k] = (counts[k] || 0) + 1; (ex[k] = ex[k] || []).push(auction.slice(0, i + 1).map(x => x.call).join(' '));
    }
  });
}
console.log('hash', h.digest('hex'));
Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, +process.argv[3] || 40).forEach(([k, c]) => console.log(c, k, '  e.g.', ex[k].slice(0, 2).join('  //  ')));
