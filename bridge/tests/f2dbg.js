Object.assign(globalThis, require('../js/engine.js'));
const B = require('../js/bots.js');
const N = +process.argv[2] || 20, seed = process.argv[3] || 'f2dbg';
globalThis.ROLL_HXPEN = 1; globalThis.HX_DBG = {}; if (process.env.HXCAP) globalThis.ROLL_HXCAP = process.env.HXCAP;
for (let g = 0; g < N; g++) {
  const rand = seededRand(seed + ':' + g);
  const hands = deal(rand), dealer = boardDealer(g + 1), vul = boardVul(g + 1), auction = [];
  while (!auctionOver(auction)) { const s = auctionTurn(dealer, auction); const r = B.botCall(hands[s], s, dealer, auction, vul); auction.push(r.alert ? { call: r.call, by: s, alert: r.alert } : { call: r.call, by: s }); }
  const ct = finalContract(auction); if (!ct) continue;
  const t = { hands, auction, contract: ct, vul, play: { tricks: [] } };
  for (let i = 0; i < 52; i++) { const s = playTurn(t.play, ct); globalThis.BOT_EXP = ['end']; applyPlay(t.play, ct, s, B.botPlay(t, s)); }
}
const d = globalThis.HX_DBG; console.log(`calls ${d.n} decs/call ${(d.decs / d.n).toFixed(1)} true layout: pen/call ${(d.trueX / d.n).toFixed(2)} clean ${(100 * d.true0 / d.n).toFixed(0)}%; first 16 pool layouts pen ${(d.layX / d.n).toFixed(2)}; evaluated/call ${(d.ev / d.n).toFixed(0)}`);
console.log(Object.entries(d).filter(([k]) => k.startsWith('miss')).sort((a, b) => b[1] - a[1]).slice(0, 12).map(([k, v]) => k + ':' + v).join('  '));
for (const [k, a] of Object.entries(d.K).sort()) console.log(k.padEnd(16), String(a[0]).padStart(5), 'true miss', (100 * a[1] / a[0]).toFixed(1).padStart(5) + '%', ' layouts miss', (100 * a[3] / a[2]).toFixed(1).padStart(5) + '%');
