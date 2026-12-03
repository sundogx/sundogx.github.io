// Round 30: where pulling partner's 3+-level penalty double (xpass off) gains or loses, card play (bidsim's END=1 play).
// Paired like bidsim: deal played with xpass on for one side (passes the double) vs both sides off (pulls). Records the
// first differing call (the pull), the puller's hand and the doubled contract. Prints groups by a feature of the pull.
// Usage: END=1 node tests/xpull30.js [boards] [seed] [workers] [--feat=xpass] [--k=knob=v] [--by=key] [--out=file.json]
// --feat=f: base = BID_OFF f for both sides; --k=n=v: the feature side bids with BID_K n=v instead. 'pull' = the base side's
// first differing call (positive sums = the feature side's choice gained).
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');
Object.assign(globalThis, require('../js/engine.js')); const B = require('../js/bots.js');
const args = process.argv.slice(2), pos = args.filter(a => !a.startsWith('--')), flag = (k, d) => { const f = args.find(x => x.startsWith('--' + k + '=')); return f ? f.slice(k.length + 3) : d; };
const N = +pos[0] || 20000, SEED = pos[1] || 'x', W = +pos[2] || 4, KN = flag('k') ? Object.fromEntries(flag('k').split(',').map(x => [x.split('=')[0], +x.split('=')[1]])) : null, FEAT = KN ? [] : flag('feat', 'xpass').split(','), END = !!process.env.END;
const sidesFor = v => { const on = { off: [], k: KN || undefined }, off = { off: FEAT }; return { NS: v === 'NS' ? on : off, EW: v === 'EW' ? on : off }; };
function bid(hands, dealer, vul, v) { const auction = []; globalThis.BID_SIDES = sidesFor(v);
  while (!auctionOver(auction)) { const s = auctionTurn(dealer, auction); const on = v && sideOf(s) === v; globalThis.BID_OFF = on ? [] : FEAT; globalThis.BID_K = on && KN ? KN : undefined;
    const r = B.botCall(hands[s], s, dealer, auction, vul); auction.push(r.alert ? { call: r.call, by: s, alert: r.alert } : { call: r.call, by: s }); if (auction.length > 60) break; }
  globalThis.BID_OFF = undefined; globalThis.BID_K = undefined; globalThis.BID_SIDES = undefined; return { auction, key: auction.map(a => a.call).join(' '), v }; }
function play(hands, vul, b) { const ct = finalContract(b.auction); if (!ct) return 0; globalThis.BID_SIDES = sidesFor(b.v); globalThis.BID_K = { _sides: b.v || '-' };
  const t = { hands, auction: b.auction, contract: ct, play: { tricks: [] } }; if (END) { t.phase = 'play'; t.vul = vul; }
  for (let i = 0; i < 52; i++) { const s = playTurn(t.play, ct); applyPlay(t.play, ct, s, B.botPlay(t, s)); }
  globalThis.BID_SIDES = undefined; globalThis.BID_K = undefined; return scoreNS(ct, tricksWon(t.play, ct).decl, vul); }
const show = h => SUITS.map(s => h.filter(c => c[0] === s).map(c => c[1]).join('') || '-').join('.');
function rows(w) { const rnd = seededRand('bidsim-' + SEED), out = [];
  for (let g = 0; g < N; g++) { const hands = deal(rnd); if (g % W !== w) continue; const bn = g + 1, dl = boardDealer(bn), vul = boardVul(bn);
    const b0 = bid(hands, dl, vul, null); let sc0 = null;
    for (const side of ['NS', 'EW']) { const b1 = bid(hands, dl, vul, side); if (b1.key === b0.key) continue;
      if (sc0 === null) sc0 = play(hands, vul, b0); let im = toImps(play(hands, vul, b1) - sc0); if (side === 'EW') im = -im;
      let i = 0; while (b0.auction[i] && b1.auction[i] && b0.auction[i].call === b1.auction[i].call) i++;
      const a0 = b0.auction[i], seat = a0 ? a0.by : null; if (!seat) continue; const h = hands[seat];
      const pre = b0.auction.slice(0, i), last = pre.filter(a => a.call !== 'P' && a.call !== 'X' && a.call !== 'XX').pop();
      const st = last.call[1], L = s => h.filter(c => c[0] === s).length, lens = SUITS.map(L);
      const ourVul = vul === 'All' || vul === (sideOf(seat) === 'NS' ? 'NS' : 'EW') || (vul === 'Both');
      out.push({ g, im, side, seat, hand: show(h), H: hcp(h), lst: st === 'N' ? -1 : L(st), mx: Math.max(...lens), pull: a0.call, on: b1.auction[i].call, lvl: +last.call[0], st,
        k0: b0.key, k1: b1.key, vul: String(vul), ct0: contractText(finalContract(b0.auction)), ct1: contractText(finalContract(b1.auction)), pref: pre.map(a => a.call).join(' ') }); } }
  return out; }
if (!isMainThread) parentPort.postMessage(rows(workerData.w));
else { const all = []; let live = W;
  for (let w = 0; w < W; w++) { const wk = new Worker(__filename, { argv: process.argv.slice(2), workerData: { w } });
    wk.on('message', m => all.push(...m)); wk.on('exit', () => { if (--live) return;
      let tot = 0; for (const r of all) tot += r.im; console.log(`${all.length} changed, sum ${tot} (positive = passing/feature gains)`);
      const out = flag('out'); if (out) require('fs').writeFileSync(out, JSON.stringify(all));
      const by = { pull: r => /N$/.test(r.pull) ? 'NT' : r.pull === 'X' ? 'X' : r.pull === 'P' ? 'P' : 'suit', lst: r => 'their suit len ' + r.lst, mx: r => 'longest ' + r.mx,
        H: r => 'hcp ' + Math.min(15, r.H >> 2 << 2), lvl: r => 'level ' + r.lvl + (r.st === 'N' ? 'N' : ''), pc: r => r.pull };
      for (const k of (flag('by', 'pull,lst,mx,H,lvl')).split(',')) { const gr = {}; for (const r of all) { const key = by[k](r); const x = gr[key] || (gr[key] = { n: 0, s: 0, sq: 0 }); x.n++; x.s += r.im; x.sq += r.im * r.im; }
        console.log('--', k); for (const [key, x] of Object.entries(gr).sort((a, b) => a[1].s - b[1].s)) console.log(String(x.s).padStart(6), '±', Math.sqrt(x.sq).toFixed(0).padStart(4), String(x.n).padStart(5), key); } }); } }
