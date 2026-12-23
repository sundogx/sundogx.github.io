// i1: replay-check work and the top layouts' call misses on the same positions (play by the knob-off card), per variant
Object.assign(globalThis, require('../js/engine.js'));
const B = require('../js/bots.js'), BI = require('../js/bidding.js');
const N = +process.argv[2] || 40, seed = process.argv[3] || 'i1cost', V = process.argv.slice(4).map(x => x.split(' ').filter(Boolean).map(y => y.split('=')));
const MK = h => { const W = [0, 0, 0, 0]; for (const c of h) W['SHDC'.indexOf(c[0])] |= 1 << RANKS.indexOf(c[1]); return W; };
const acc = V.map(() => ({ cpu: 0, h: 0, cx: 0, lays: 0, ms: 0, calls: 0, r: [0, 0], e: [0, 0] })); let cur = 0, C = null, memo = new Map();
globalThis.CX_PROBE = (site, t, seat, hidden, r, need) => {
  if (site === 'e') need = 28; const c0 = process.cpuUsage(), a = t.auction, pl = hidden.map(() => [0, 0, 0, 0]), PL = MK(hidden.flatMap(h => remainingHand(t.hands, t.play, h)));
  for (const tr of t.play.tricks) for (const pc of tr.cards) { const j = hidden.indexOf(pc.seat); if (j >= 0) pl[j]['SHDC'.indexOf(pc.card[0])] |= 1 << rankOf(pc.card); }
  C = C || a.map((x, i) => BI.botCallCtx(x.by, a[0].by, a.slice(0, i), t.vul));
  for (const k of r.lays.slice(0, need)) { let ok = true; hidden.forEach((h, j) => { const W = PL.map((m, s) => pl[j][s] | (j ? m ^ r.LM[4 * k + s] : r.LM[4 * k + s])), key = h + BI.evKey(W); let z = memo.get(key); if (z === undefined) { const e = BI.evalMasks(W); z = a.every((x, i) => x.by !== h || BI.botCallOn(C[i], e) === x.call); memo.set(key, z); } if (!z) ok = false; }); { const R = MK(remainingHand(t.hands, t.play, hidden[0])), o = acc[cur], q = site === 'r' ? 0 : 1; o.pl = o.pl || [[0, 0, 0, 0], [0, 0, 0, 0]]; const bc = m => { let n = 0; while (m) { m &= m - 1; n++; } return n; }; for (let s = 0; s < 4; s++) { const d = R[s] ^ r.LM[4 * k + s]; o.pl[q][0] += bc(PL[s]) / need; o.pl[q][1] += bc(d) / need; o.pl[q][2] += bc(PL[s] >> 9) / need; o.pl[q][3] += bc(d >> 9) / need; } } acc[cur][site][0]++; if (!ok) acc[cur][site][1]++; }
  const u = process.cpuUsage(c0); acc[cur].sub = (acc[cur].sub || 0) + (u.user + u.system) / 1000;
};
for (let g = 0; g < N; g++) {
  const rand = seededRand(seed + ':' + g), hands = deal(rand), dealer = boardDealer(g + 1), vul = boardVul(g + 1), auction = [];
  while (!auctionOver(auction)) { const s = auctionTurn(dealer, auction), r = B.botCall(hands[s], s, dealer, auction, vul); auction.push({ call: r.call, by: s }); }
  const ct = finalContract(auction); if (!ct) continue; C = null; memo = new Map();
  // each variant sees the whole board in turn (its caches grow as in play), the cards by variant 0
  const cards = [];
  V.forEach((v, q) => { const p = { tricks: [] }, t = { hands, auction: auction.map(x => ({ ...x })), contract: ct, vul, play: p }; cur = q; B.botHxStats && 0;
    if (typeof B.hxReset === 'function') B.hxReset();
    for (const [k, x] of v) globalThis[k] = x;
    for (let i = 0; i < 52; i++) { const s = playTurn(p, ct), s0 = { ...B.botHxStats() }, c0 = process.cpuUsage(); globalThis.BOT_EXP = ['end']; const c = B.botPlay(t, s), u = process.cpuUsage(c0), s1 = B.botHxStats(); const o = acc[q]; o.cpu += (u.user + u.system) / 1000; for (const k of ['h', 'cx', 'lays', 'ms', 'calls']) o[k] += (s1[k] || 0) - (s0[k] || 0); if (process.env.BYLEFT) { const L = o.by = o.by || {}, k = String(13 - (i >> 2)).padStart(2, '0'), z = L[k] || (L[k] = [0, 0, 0, 0]); z[0] += (s1.calls || 0) - (s0.calls || 0); z[1] += (s1.lays || 0) - (s0.lays || 0); z[2] += (s1.cx || 0) - (s0.cx || 0); z[3] += (s1.h || 0) - (s0.h || 0); } if (!q) cards.push(c); applyPlay(p, ct, s, cards[i]); }
    for (const [k] of v) delete globalThis[k]; });
}
if (process.env.BYLEFT) acc.forEach(o => console.log(Object.entries(o.by).sort().map(([k, z]) => `${k}: dec ${z[0]} lays/dec ${(z[1] / z[0]).toFixed(0)} calls/dec ${(z[2] / z[0]).toFixed(0)} playH/dec ${(z[3] / z[0]).toFixed(0)}`).join('\n')));
V.forEach((v, q) => { const o = acc[q], pc = x => (100 * x[1] / x[0]).toFixed(1) + '%'; console.log((v.map(x => x.join('=')).join(' ') || 'base').padEnd(48), 'cpu', (o.cpu - o.sub).toFixed(0), 'x' + ((o.cpu - o.sub) / (acc[0].cpu - acc[0].sub)).toFixed(3), 'check ms', o.ms.toFixed(0), 'botPlayH', o.h, 'calls', o.cx, 'layouts', o.lays, 'top miss roll', pc(o.r), 'end', pc(o.e), 'wrong cards/honours roll', (o.pl[0][1] / o.pl[0][0]).toFixed(4), (o.pl[0][3] / o.pl[0][2]).toFixed(4), 'end', (o.pl[1][1] / o.pl[1][0]).toFixed(4), (o.pl[1][3] / o.pl[1][2]).toFixed(4)); });
