// Round 32: opponents' interference over our key-card asks, judged DOUBLE DUMMY. Robot opponents never double or
// overcall a key-card ask, so this harness forces it: deals seededRand('kcint32-'+seed) are bid by robots (baseline
// knobs at all seats) until a side asks for key cards (meaning tag rkcb on 4NT, or kback); the next opponent then
// interferes (MODE x: doubles; bid: bids the cheapest legal call in his longest 5+ card suit, else the deal is skipped;
// bid6: the same with a 6+ card suit; late: LHO passes, and over partner's key-card answer the asker's RHO bids his longest 5+ suit; mix: bid when he has a 5+ card suit and the deal number is even, else double). The rest of the auction is bid by
// robots twice: with baseline knobs at all seats, and with the test knobs for the asking side (BID_SIDES reads each
// call with its maker's knobs). Result: IMPs for the asking side, test minus baseline, over deals where the
// continuation changed (DD tricks, doubled contracts scored as doubled), with the SE from the per-deal results.
// Usage: node tests/kcint32.js boards spec seed [mode=mix] [workers=4] [threads=4]   (spec as in bidslam19.js)
//   SHOW=n prints the n largest swings. ASK=rkcb|kback keeps one kind of ask.
// DD cache: OS temp folder bridge-dd32i-<seed>.json.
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
const parseSpec = spec => {
  const T = { off: [], k: {} }, B = { off: [], k: {} };
  for (const x of spec.split(',').filter(Boolean)) {
    if (x.startsWith('k:')) { const [a, v] = x.slice(2).split('='); T.k[a] = +v; }
    else if (x.startsWith('b:')) { const [a, v] = x.slice(2).split('='); B.k[a] = +v; T.k[a] = T.k[a] ?? +v; }
    else if (x[0] === '-') T.off.push(x.slice(1));
    else if (x[0] === '+') B.off.push(x.slice(1));
    else throw new Error('bad spec ' + x);
  }
  return { T, B };
};
const lenOf = (h, s) => h.filter(c => c[0] === s).length;
if (!isMainThread && workerData.kind === 'bid') {
  const BID = require('../js/bidding.js');
  const { N, spec, seed, w, W, mode } = workerData, { T, B } = parseSpec(spec), ASK = process.env.ASK || '';
  const lastBidV = a => { for (let i = a.length - 1; i >= 0; i--) if (bidValue(a[i].call) >= 0) return bidValue(a[i].call); return -1; };
  const run = (hands, dealer, vul, side, inj) => { // side: the asking side gets T (null: all B); inj: { i, call } forced call
    const a = [];
    globalThis.BID_SIDES = side ? { NS: side === 'NS' ? T : B, EW: side === 'EW' ? T : B } : { NS: B, EW: B };
    let ask = -1;
    while (!auctionOver(a)) {
      const s = auctionTurn(dealer, a);
      if (inj && a.length === inj.i) { a.push({ call: inj.call, by: s }); continue; }
      const t = side && sideOf(s) === side ? T : B;
      globalThis.BID_OFF = t.off; globalThis.BID_K = t.k;
      const r = BID.botCall(hands[s], s, dealer, a, vul);
      a.push(r.alert ? { call: r.call, by: s, alert: r.alert } : { call: r.call, by: s });
      if (!inj && ask < 0) {
        const m = BID._metas(a, vul)[a.length - 1];
        if (m && ((m.tag === 'rkcb' && r.call === '4N' && ASK !== 'kback') || (m.tag === 'kback' && ASK !== 'rkcb'))) ask = a.length - 1;
      }
      if (a.length > 60) break;
    }
    globalThis.BID_SIDES = undefined;
    return { a, ask, ct: finalContract(a), key: a.map(x => x.call).join(' ') };
  };
  const rnd = seededRand('kcint32-' + seed), out = [];
  for (let g = 0; g < N; g++) {
    const hands = deal(rnd); if (g % W !== w) continue;
    if (Math.max(hcp(hands.N) + hcp(hands.S), hcp(hands.E) + hcp(hands.W)) < 22) continue;
    const bn = g + 1, dealer = boardDealer(bn), vul = boardVul(bn);
    const p = run(hands, dealer, vul, null, null);
    if (p.ask < 0) continue;
    const asker = p.a[p.ask].by, opp = nextSeat(asker), oh = hands[opp], lbv = lastBidV(p.a.slice(0, p.ask + 1));
    const ls = [...'SHDC'].filter(s => lenOf(oh, s) >= (mode === 'bid6' ? 6 : 5)).sort((x, y) => lenOf(oh, y) - lenOf(oh, x));
    let call = null;
    const bidC = () => { if (!ls.length) return null; const s = ls[0]; for (let l = 1; l <= 7; l++) if (bidValue(l + s) > lbv) return l <= 6 ? l + s : null; return null; };
    let at = p.ask + 1;
    if (mode === 'late') { // over the answer: the asker's RHO bids his longest 5+ suit (the answer must be a key-card reply, LHO passed)
      const ms = BID._metas(p.a, vul); if (p.a[p.ask + 1]?.call !== 'P' || !ms[p.ask + 2] || ms[p.ask + 2].tag !== 'rkr') continue;
      const o2 = nextSeat(nextSeat(opp)), h2 = hands[o2], l2 = [...'SHDC'].filter(s => lenOf(h2, s) >= 5).sort((x, y) => lenOf(h2, y) - lenOf(h2, x)), v2 = lastBidV(p.a.slice(0, p.ask + 3));
      if (!l2.length) continue;
      for (let l = 1; l <= 6 && !call; l++) if (bidValue(l + l2[0]) > v2) call = l + l2[0];
      if (!call) continue; at = p.ask + 3;
    } else if (mode === 'x') call = 'X'; else if (mode === 'bid' || mode === 'bid6') call = bidC(); else call = (g % 2 === 0 && bidC()) || 'X';
    if (!call) continue;
    const inj = { i: at, call }, side = sideOf(asker);
    const b0 = run(hands, dealer, vul, null, inj), b1 = run(hands, dealer, vul, side, inj);
    out.push({ g, hands, dealer, vul, side, same: b0.key === b1.key, r: { ct: p.ct, key: p.key }, b0: { ct: b0.ct, key: b0.key }, b1: { ct: b1.ct, key: b1.key } });
  }
  parentPort.postMessage(out);
  return;
}
const args = process.argv.slice(2);
const N = +args[0] || 10000, SPEC = args[1] || '', SEED = args[2] || '1', MODE = args[3] || 'mix', W = +args[4] || 4, TH = +args[5] || 4;
async function solve(seed, list) {
  const file = path.join(os.tmpdir(), `bridge-dd32i-${seed}.json`);
  let cache = {}; try { cache = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { }
  const todo = [...new Map(list.filter(x => !cache[key(x.hands)]).map(x => [key(x.hands), x.hands])).values()];
  if (todo.length) {
    let next = 0, done = 0;
    await new Promise((resolve, reject) => {
      const ws = [];
      for (let w = 0; w < Math.min(TH, todo.length); w++) {
        const wk = new Worker(__filename, { workerData: { kind: 'dd' } }); ws.push(wk);
        const feed = () => { if (next < todo.length) { const i = next++; wk.postMessage({ id: i, hands: todo[i] }); } };
        wk.on('message', ({ id, table }) => { cache[key(todo[id])] = table; if (++done === todo.length) { ws.forEach(x => x.terminate()); resolve(); } else feed(); });
        wk.on('error', reject); feed();
      }
    });
    let disk = {}; try { disk = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { }
    fs.writeFileSync(file, JSON.stringify(Object.assign(disk, cache)));
  }
  return cache;
}
(async () => {
  const all = [];
  await new Promise((res, rej) => { let live = W; for (let w = 0; w < W; w++) { const wk = new Worker(__filename, { workerData: { kind: 'bid', N, spec: SPEC, seed: SEED, w, W, mode: MODE } }); wk.on('message', m => all.push(...m)); wk.on('error', rej); wk.on('exit', () => { if (--live === 0) res(); }); } });
  const REF = !!process.env.REF, list = all.filter(x => REF || !x.same), cache = await solve(SEED, list);
  let S = 0, Q = 0, R0 = 0, R1 = 0, nc = 0; const sw = [];
  for (const x of list) {
    const dd = cache[key(x.hands)], sc = b => b.ct ? scoreNS(b.ct, dd[b.ct.declarer][b.ct.strain], x.vul) : 0, sg = x.side === 'NS' ? 1 : -1;
    const d = sg * toImps(sc(x.b1) - sc(x.b0));
    if (!x.same) nc++;
    R0 += sg * toImps(sc(x.b0) - sc(x.r)); R1 += sg * toImps(sc(x.b1) - sc(x.r)); // REF=1: each side vs the auction without interference
    S += d; Q += d * d; if (!x.same) sw.push([d, x.g + 1, x.side, x.b0.key, x.b1.key]); else if (REF) sw.push([sg * toImps(sc(x.b0) - sc(x.r)) / 1000, x.g + 1, x.side, x.r.key, x.b0.key]);
  }
  console.log(`${SPEC} seed ${SEED} mode ${MODE}: ${N} deals, ${all.length} interfered asks, continuations changed ${nc}, sum ${S >= 0 ? '+' : ''}${S} ± ${Math.sqrt(Q).toFixed(0)} IMPs (DD, asking side)` + (REF ? `; vs no interference: base ${R0}, test ${R1}` : ''));
  const SH = +(process.env.SHOW || 0);
  if (SH) { sw.sort((a, b) => Math.abs(b[0]) - Math.abs(a[0])); for (const x of sw.slice(0, SH)) console.log(x[0], 'board', x[1], x[2], x[3], '=>', x[4]); }
})().catch(e => { console.error(e); process.exit(1); });
