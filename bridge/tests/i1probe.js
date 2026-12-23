// i1: how often the real layout and the pool's top layouts reproduce the hidden robots' calls (botCall)
Object.assign(globalThis, require('../js/engine.js'));
for (const k of Object.keys(process.env)) if (/^(ROLL_|END_)/.test(k)) globalThis[k] = process.env[k];
const B = require('../js/bots.js');
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');
const SU = { S: 0, H: 1, D: 2, C: 3 };
if (isMainThread) {
  const N = +process.argv[2] || 300, seed = process.argv[3] || 'r68i1p', W = +process.argv[4] || 4; const A = {}; let live = W, secs = 0;
  for (let w = 0; w < W; w++) { const k = new Worker(__filename, { workerData: { N, seed, w, W } }); k.on('error', e => { console.error(e); process.exit(1); }); k.on('message', m => { for (const [q, v] of Object.entries(m.A)) { const a = A[q] || (A[q] = v.map(() => 0)); v.forEach((x, i) => a[i] += x); } if (--live === 0) rep(); }); }
  const pc = (a, b) => b ? (100 * a / b).toFixed(1).padStart(6) + '%' : '     -';
  const rep = () => { for (const q of Object.keys(A).sort()) { const v = A[q]; console.log(q.padEnd(34), 'n', String(v[0]).padStart(6), ' real miss', pc(v[1], v[0]), ' layouts miss', pc(v[3], v[2]), q[0] === 'D' ? v[2] : ''); } };
} else {
  const { N, seed, w, W } = workerData, A = {}; const add = (k, i, x) => { const a = A[k] || (A[k] = [0, 0, 0, 0]); a[i]++; if (x) a[i + 1]++; };
  const memo = new Map(); let us = 0, nc = 0;
  const fit = (cards, a, i, dealer, vul) => { const k = i + cards.join(''); let v = memo.get(k); if (v === undefined) { const t0 = process.hrtime.bigint(); v = B.botCall(cards, a[i].by, dealer, a.slice(0, i), vul).call === a[i].call; us += Number(process.hrtime.bigint() - t0) / 1e3; nc++; memo.set(k, v); } return v; };
  globalThis.CX_PROBE = (site, t, seat, hidden, r, need) => {
    const a = t.auction, dealer = a[0].by, decl = t.contract.declarer, left = 13 - t.play.tricks.length + (currentTrick(t.play) ? 1 : 0), side = sameSide(seat, decl) ? 'decl' : 'def';
    const pl = [[], []], rem = hidden.map(h => remainingHand(t.hands, t.play, h)), pool = rem[0].concat(rem[1]);
    for (const tr of t.play.tricks) for (const pc of tr.cards) { const j = hidden.indexOf(pc.seat); if (j >= 0) pl[j].push(pc.card); }
    const top = Array.from(r.lays.slice(0, need));
    const kindOf = i => { const c = a[i].call, first = !a.slice(0, i).some(x => x.by === a[i].by && x.call !== 'P'), opened = a.slice(0, i).some(x => x.call !== 'P'); return (c === 'P' ? (first ? (opened ? 'pass-silent' + Math.min(3, 1 + a.slice(0, i).filter((x, q) => x.by === a[i].by && a.slice(0, q).some(y => y.call !== 'P')).length) : 'pass-unopened') : 'pass-after-bid') : c === 'X' || c === 'XX' ? 'X' : first ? (opened ? 'first-bid' : 'open') : 'rebid'); };
    const only = top.map(() => []), all = hidden.map(() => true), lok = top.map(() => true);
    let realAll = true;
    hidden.forEach((h, j) => {
      const real = sortHand(t.hands[h]), is = a.map((x, i) => i).filter(i => a[i].by === h);
      const role = side === 'decl' ? 'opp' : h === partnerOf(seat) ? 'partner' : 'declarer';
      const hs = top.map(k => { const L = pool.filter(x => { const inn = !!(r.LM[4 * k + CL_SUIT[x[0]]] & (1 << rankOf(x))); return j ? !inn : inn; }); return sortHand(pl[j].concat(L)); });
      let ra = true; const la = top.map(() => true);
      for (const i of is) { const kk = side + ' ' + role + ' ' + kindOf(i); const x = fit(real, a, i, dealer, t.vul); add('C ' + kk, 0, !x); ra = ra && x; hs.forEach((H, q) => { const y = fit(H, a, i, dealer, t.vul); add('C ' + kk, 2, !y); if (!y) { only[q].push(kk); la[q] = false; lok[q] = false; } }); }
      if (!ra) realAll = false;
      add('B seat ' + side + ' ' + role, 0, !ra); la.forEach(z => add('B seat ' + side + ' ' + role, 2, !z));
      const n = is.filter(i => a[i].call !== 'P').length; add('B seat ' + side + ' ' + role + (n ? ' bid' : ' silent'), 0, !ra); la.forEach(z => add('B seat ' + side + ' ' + role + (n ? ' bid' : ' silent'), 2, !z));
    });
    only.forEach(o => { if (o.length === 1) add('D only miss: ' + o[0], 2, 1); add('D ' + side, 2, o.length); });
    const k = 'A ' + side + ' ' + site + ' ' + String(left).padStart(2, '0'); add(k, 0, !realAll); lok.forEach(z => add(k, 2, !z));
  };
  const CL_SUIT = B.CL_SUIT || { S: 0, H: 1, D: 2, C: 3 };
  for (let g = w; g < N; g += W) {
    memo.clear();
    const rand = seededRand(seed + ':' + g), hands = deal(rand), dealer = boardDealer(g + 1), vul = boardVul(g + 1), auction = [];
    while (!auctionOver(auction)) { const s = auctionTurn(dealer, auction); const r = B.botCall(hands[s], s, dealer, auction, vul); auction.push(r.alert ? { call: r.call, by: s, alert: r.alert } : { call: r.call, by: s }); }
    const ct = finalContract(auction); if (!ct) continue;
    const t = { hands, auction, contract: ct, vul, play: { tricks: [] } };
    for (let i = 0; i < 52; i++) { const s = playTurn(t.play, ct); globalThis.BOT_EXP = ['end']; applyPlay(t.play, ct, s, B.botPlay(t, s)); }
  }
  parentPort.postMessage({ A }); console.error('us/call', (us / nc).toFixed(1), 'n', nc);
}
