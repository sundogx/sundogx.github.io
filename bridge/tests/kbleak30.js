// Round 30: tests/kcleak29.js for the Kickback ask (meaning tag kback, 4D for clubs / 4H for diamonds) instead of RKCB 4NT.
// Same options and output; the DD cache is shared with kcleak29 (bridge-dd29k-<seed>.json). Built by sed from kcleak29.js.
// Round 29: what happens after a key-card ask (RKCB 4NT), judged DOUBLE DUMMY. Deals seededRand('kcleak29-'+seed),
// robots at all four seats on ONE system (js/bidding.js with the same BID_OFF/BID_K for every seat, so nobody reads the
// other side's calls with different knobs). Kept: auctions where a side asks with an RKCB 4NT (meaning tag rkcb) and
// the answer is a key-card reply. For each board: the asker's continuation after the reply, the key cards and trump
// queen the side really holds, side suits where neither hand has the ace, the king, or a singleton/void ("gap"), the
// contract reached and the double-dummy tricks. "vs5" = IMPs the contract reached gained over five of the trump suit
// by the same declarer (undoubled); "vs6" = IMPs over six of the trump suit. A group with negative vs5 bids too much.
// Usage: node tests/kcleak29.js boards seed [workers=4] [--by=cont|miss|gap|full|pre|resp|open] [--off=a,b] [--k=a=1] [--top=40] [--show=n] [--grep=re] [--save=f|--load=f] [--where=js on x, miss]
// DD cache: OS temp folder bridge-dd29k-<seed>.json (shared by runs with any knobs).
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');
const fs = require('fs'), path = require('path'), os = require('os');
Object.assign(globalThis, require('../js/engine.js'));
const wasmDir = path.join(__dirname, '..', 'js', 'wasm');
const key = h => SEATS.map(s => h[s].join('')).join('|');
if (!isMainThread && workerData.kind === 'dd') {
  const create = require(path.join(wasmDir, 'compiled.js')), D = require('../js/ddplay.js');
  const instP = WebAssembly.compile(fs.readFileSync(path.join(wasmDir, 'compiled.wasm'))).then(mod => D.ddInstance(create, mod));
  parentPort.on('message', async ({ id, hands }) => parentPort.postMessage({ id, table: D.ddTableRaw(await instP, D.ddPBN(hands)) }));
  return;
}
const has = (h, s, r) => h.includes(s + r);
const len = (h, s) => h.filter(c => c[0] === s).length;
const kcOf = (h, tr) => [...'SHDC'].filter(s => has(h, s, 'A')).length + (has(h, tr, 'K') ? 1 : 0);
if (!isMainThread && workerData.kind === 'bid') {
  const { N, seed, w, W, off, k } = workerData;
  globalThis.BID_OFF = off; globalThis.BID_K = k;
  const BID = require('../js/bidding.js');
  const rnd = seededRand('kcleak29-' + seed), out = [];
  for (let g = 0; g < N; g++) {
    const hands = deal(rnd); if (g % W !== w) continue;
    const ns = hcp(hands.N) + hcp(hands.S); if (ns < 22 && ns > 18) continue; // (speed) no side with 22+ HCP: no RKCB in practice
    const bn = g + 1, dealer = boardDealer(bn), vul = boardVul(bn), auction = [];
    while (!auctionOver(auction)) { const s = auctionTurn(dealer, auction); const r = BID.botCall(hands[s], s, dealer, auction, vul); auction.push({ call: r.call, by: s }); if (auction.length > 60) break; }
    
    const metas = BID._metas(auction, vul);
    const i4 = auction.findIndex((a, i) => metas[i] && metas[i].tag === 'kback');
    if (i4 < 0) continue;
    const ir = i4 + 2; if (!metas[ir] || metas[ir].tag !== 'rkr') continue;
    const asker = auction[i4].by, resp = auction[ir].by, tr = metas[i4].trump;
    if (!tr || tr === 'N') continue;
    const ic = i4 + 4, cont = auction[ic] ? auction[ic].call : 'P';
    const contM = metas[ic] ? metas[ic].tag : '';
    const A = hands[asker], R = hands[resp];
    const gap = SUITS.filter(s => s !== tr && ![A, R].some(h => has(h, s, 'A') || has(h, s, 'K') || len(h, s) <= 1)).length;
    const gapA = SUITS.filter(s => s !== tr && ![A, R].some(h => has(h, s, 'A') || len(h, s) === 0)).length; // suits without first-round control
    const sh = BID.shown(auction.slice(0, i4), resp, vul), pLo = sh.pts, pHi = sh.ptsMax; // what the replier had shown when asked
    const theirsBid = auction.some(a => a.call !== 'P' && !sameSide(a.by, asker));
    out.push({ g, hands, vul, asker, resp, tr, cont, contM, rcall: auction[ir].call, kcA: kcOf(A, tr), kcR: kcOf(R, tr), q: has(A, tr, 'Q') || has(R, tr, 'Q'),
      fit: len(A, tr) + len(R, tr), hcp: hcp(A) + hcp(R), hA: hcp(A), pLo, pHi, gap, gapA, theirsBid, calls: auction.map(a => a.call).join(' '), pre: auction.slice(0, i4 + 1).filter(a => a.call !== 'P').map(a => a.call).join(' '), ct: finalContract(auction) });
  }
  parentPort.postMessage(out);
  return;
}
const args = process.argv.slice(2), flags = args.filter(a => a.startsWith('--')), pos = args.filter(a => !a.startsWith('--'));
const flag = (n, d) => { const f = flags.find(x => x.startsWith('--' + n + '=')); return f ? f.slice(n.length + 3) : d; };
const N = +pos[0] || 10000, SEED = pos[1] || '1', W = +pos[2] || 4;
const BY = flag('by', 'cont'), TOP = +flag('top', 40), GREP = flag('grep', null) && new RegExp(flag('grep')), SHOW = +flag('show', 0);
const WHERE = flag('where', null) && new Function('x', 'miss', 'return ' + flag('where')); // e.g. --where="miss>=2&&x.cont[0]==='6'"
const off = (flag('off', '') || '').split(',').filter(Boolean), kn = {}; for (const x of (flag('k', '') || '').split(',').filter(Boolean)) { const [a, v] = x.split('='); kn[a] = +v; }
(async () => {
  const list = [];
  if (flag('load')) list.push(...JSON.parse(fs.readFileSync(flag('load'), 'utf8'))); else await new Promise((res, rej) => { let live = W; for (let w = 0; w < W; w++) { const wk = new Worker(__filename, { workerData: { kind: 'bid', N, seed: SEED, w, W, off, k: kn } }); wk.on('message', m => list.push(...m)); wk.on('error', rej); wk.on('exit', () => { if (--live === 0) res(); }); } });
  if (flag('save')) fs.writeFileSync(flag('save'), JSON.stringify(list));
  const file = path.join(os.tmpdir(), `bridge-dd29k-${SEED}.json`);
  let cache = {}; try { cache = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { }
  const todo = [...new Map(list.filter(x => !cache[key(x.hands)]).map(x => [key(x.hands), x.hands])).values()];
  if (todo.length) {
    process.stderr.write(`solving ${todo.length} deals on ${W} threads...\n`);
    let next = 0, done = 0;
    await new Promise((resolve, reject) => {
      const ws = [];
      for (let w = 0; w < Math.min(W, todo.length); w++) {
        const wk = new Worker(__filename, { workerData: { kind: 'dd' } }); ws.push(wk);
        const feed = () => { if (next < todo.length) { const i = next++; wk.postMessage({ id: i, hands: todo[i] }); } };
        wk.on('message', ({ id, table }) => { cache[key(todo[id])] = table; done++; if (done % 2000 === 0) { process.stderr.write(`  ${done}/${todo.length}\n`); fs.writeFileSync(file, JSON.stringify(cache)); } if (done === todo.length) { ws.forEach(x => x.terminate()); resolve(); } else feed(); });
        wk.on('error', reject); feed();
      }
    });
    fs.writeFileSync(file, JSON.stringify(cache));
  }
  const G = {}; const rows = []; let tot5 = 0, n = 0;
  for (const x of list) {
    if (GREP && !GREP.test(x.calls)) continue;
    if (WHERE && !WHERE(x, 5 - x.kcA - x.kcR)) continue;
    const dd = cache[key(x.hands)], ns = x.asker === 'N' || x.asker === 'S', sg = ns ? 1 : -1, ct = x.ct;
    if (!ct) continue;
    const decl = sameSide(ct.declarer, x.asker) ? ct.declarer : x.resp;
    const got = sg * scoreNS(ct, dd[ct.declarer][ct.strain], x.vul);
    const at = l => sg * scoreNS({ level: l, strain: x.tr, doubled: 0, declarer: decl }, dd[decl][x.tr], x.vul);
    const vs5 = toImps(got - at(5)), vs6 = toImps(got - at(6)), tk = dd[decl][x.tr];
    const miss = 5 - x.kcA - x.kcR;
    const lvl = ct.level + (ct.strain === x.tr ? '' : ct.strain) + (ct.doubled ? 'X' : '');
    const A = x.hands[x.asker], R = x.hands[x.resp], open = h => SUITS.filter(s => s !== x.tr && len(h, s) >= 2 && !has(h, s, 'A') && !has(h, s, 'K')).length;
    const k = BY === 'open' ? `askerOpen${open(A)} replierOpen${open(R)} miss${miss} q${+x.q} ${x.cont}` : BY === 'miss' ? `miss${miss} q${+x.q} cont ${x.cont}` : BY === 'gap' ? `gap${x.gap} miss${miss} q${+x.q} -> ${ct.level >= 6 ? 'slam' : 'below'}` : BY === 'full' ? x.pre + ' | ' + x.rcall + ' ' + x.cont + ' miss' + miss + ' q' + (+x.q) + ' gap' + x.gap : BY === 'pre' ? x.pre : BY === 'resp' ? `${x.rcall} -> ${x.cont}(${x.contM}) miss${miss}` : `${x.cont}(${x.contM}) -> ${lvl}`;
    const v = (G[k] = G[k] || { n: 0, vs5: 0, vs6: 0, mk: 0, slam: 0 });
    v.n++; v.vs5 += vs5; v.vs6 += vs6; if (ct.level >= 6) { v.slam++; if (tk >= ct.level + 6) v.mk++; }
    tot5 += vs5; n++; rows.push([vs5, x.g + 1, x, tk, miss]);
  }
  console.log(`${N} deals seed ${SEED} off=${off} k=${JSON.stringify(kn)}: ${n} RKCB auctions, total vs5 ${tot5} IMPs`);
  console.log('   vs5    vs6      n  slams  DDmake  group');
  for (const [k, v] of Object.entries(G).sort((a, b) => a[1].vs5 - b[1].vs5).slice(0, TOP)) console.log(String(v.vs5).padStart(6), String(v.vs6).padStart(6), String(v.n).padStart(6), String(v.slam).padStart(6), (v.slam ? (100 * v.mk / v.slam).toFixed(0) + '%' : '-').padStart(7), ' ', k);
  if (SHOW) { rows.sort((a, b) => a[0] - b[0]); const hs = h => SUITS.map(s => h.filter(q => q[0] === s).map(q => q[1]).join('') || '-').join('.'); for (const [v5, bn, x, tk, miss] of rows.slice(0, SHOW)) console.log(v5, 'board', bn, x.asker, 'asks', x.tr, 'miss' + miss, 'q' + (+x.q), 'gap' + x.gap, 'tk' + tk, '|', x.calls, '| A:' + hs(x.hands[x.asker]), 'R:' + hs(x.hands[x.resp])); }
})().catch(e => { console.error(e); process.exit(1); });
