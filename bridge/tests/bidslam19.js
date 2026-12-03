// Round 19: paired bidding comparison scored DOUBLE DUMMY, for rare features (slam bidding) on many deals.
// Every deal (seededRand('bidslam19-'+seed)) is bid three times with js/bidding.js: all four seats with the baseline
// settings, then N-S with the test settings (E-W baseline), then E-W with the test settings. Only deals where an
// auction changed are solved double-dummy (cached in the OS temp folder, bridge-dd19-<seed>.json), so 100,000s of
// deals cost a few thousand solves. Result: sum of IMPs for the test side over all deals (both directions), with
// the SE from the per-deal sums (NS and EW trials of one deal are added before squaring).
// Usage: node tests/bidslam19.js boards spec seed [workers=4] [threads=4]
//   spec: comma list of  k:name=value  (BID_K knob for the test side),  -name  (BID_OFF name for the test side: the
//   test switches an existing feature off),  +name  (BID_OFF name for the baseline: a new feature the test switches on).
//   Prefix a seed list with commas (r19a,r19b) to run several seeds in one go (separate caches, total at the end).
//   SHOW=n prints the n largest swings. MINHCP=h skips deals where neither side holds h+ HCP (for slam features only:
//   check with a run without it that no auction below h changes).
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
    else if (x.startsWith('b:')) { const [a, v] = x.slice(2).split('='); B.k[a] = +v; T.k[a] = T.k[a] ?? +v; } // b:name=v knob for both sides (context)
    else if (x[0] === '-') T.off.push(x.slice(1));
    else if (x[0] === '+') B.off.push(x.slice(1));
    else throw new Error('bad spec ' + x);
  }
  return { T, B };
};
if (!isMainThread && workerData.kind === 'bid') {
  const BID = require('../js/bidding.js');
  const { N, spec, seed, w, W } = workerData, { T, B } = parseSpec(spec), MINH = +(process.env.MINHCP || 0);
  // round 29: each call is read with its side's knobs (BID_SIDES, js/bidding.js auctionMetas); OLDREAD=1: the caller's knobs read the whole auction (before round 29)
  const OLDREAD = !!process.env.OLDREAD;
  const bidOnce = (hands, dealer, vul, testSide) => {
    const auction = [];
    globalThis.BID_SIDES = OLDREAD ? undefined : { NS: testSide === 'NS' ? T : B, EW: testSide === 'EW' ? T : B };
    while (!auctionOver(auction)) {
      const s = auctionTurn(dealer, auction), t = testSide && sideOf(s) === testSide ? T : B;
      globalThis.BID_OFF = t.off; globalThis.BID_K = t.k;
      const r = BID.botCall(hands[s], s, dealer, auction, vul);
      auction.push(r.alert ? { call: r.call, by: s, alert: r.alert } : { call: r.call, by: s });
      if (auction.length > 60) break;
    }
    globalThis.BID_SIDES = undefined;
    const ct = finalContract(auction);
    return { ct, key: auction.map(a => a.call).join(' ') };
  };
  const rnd = seededRand('bidslam19-' + seed), out = [];
  for (let g = 0; g < N; g++) {
    const hands = deal(rnd); if (g % W !== w) continue;
    if (MINH && Math.max(hcp(hands.N) + hcp(hands.S), hcp(hands.E) + hcp(hands.W)) < MINH) continue; // MINHCP: skip deals no side could bid slam on
    const bn = g + 1, dealer = boardDealer(bn), vul = boardVul(bn);
    const b0 = bidOnce(hands, dealer, vul, null), b1 = bidOnce(hands, dealer, vul, 'NS'), b2 = bidOnce(hands, dealer, vul, 'EW');
    if (b1.key !== b0.key || b2.key !== b0.key) out.push({ g, hands, dealer, vul, b0, b1, b2 });
  }
  parentPort.postMessage(out);
  return;
}

const args = process.argv.slice(2);
const N = +args[0] || 10000, SPEC = args[1] || '', SEEDS = (args[2] || '1').split(','), W = +args[3] || 4, TH = +args[4] || 4;

async function solve(seed, list) {
  const file = path.join(os.tmpdir(), `bridge-dd19-${seed}.json`);
  let cache = {}; try { cache = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { }
  const todo = [...new Map(list.filter(x => !cache[key(x.hands)]).map(x => [key(x.hands), x.hands])).values()];
  if (todo.length) {
    process.stderr.write(`${seed}: solving ${todo.length} deals double-dummy on ${TH} threads...\n`);
    const save = () => { let disk = {}; try { disk = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { } fs.writeFileSync(file, JSON.stringify(Object.assign(disk, cache))); };
    let next = 0, done = 0;
    await new Promise((resolve, reject) => {
      const ws = [];
      for (let w = 0; w < Math.min(TH, todo.length); w++) {
        const wk = new Worker(__filename, { workerData: { kind: 'dd' } }); ws.push(wk);
        const feed = () => { if (next < todo.length) { const i = next++; wk.postMessage({ id: i, hands: todo[i] }); } };
        wk.on('message', ({ id, table }) => {
          cache[key(todo[id])] = table; done++;
          if (done % 500 === 0) { process.stderr.write(`  ${done}/${todo.length}\n`); save(); }
          if (done === todo.length) { ws.forEach(x => x.terminate()); resolve(); } else feed();
        });
        wk.on('error', reject); feed();
      }
    });
    save();
  }
  return cache;
}

(async () => {
  let gS = 0, gQ = 0, gC = 0, gN = 0; const sw = [];
  for (const seed of SEEDS) {
    const list = [];
    await new Promise((res, rej) => { let live = W; for (let w = 0; w < W; w++) { const wk = new Worker(__filename, { workerData: { kind: 'bid', N, spec: SPEC, seed, w, W } }); wk.on('message', m => list.push(...m)); wk.on('error', rej); wk.on('exit', () => { if (--live === 0) res(); }); } });
    const cache = await solve(seed, list);
    let S = 0, Q = 0, C = 0;
    for (const x of list) {
      const dd = cache[key(x.hands)], sc = b => b.ct ? scoreNS(b.ct, dd[b.ct.declarer][b.ct.strain], x.vul) : 0;
      const s0 = sc(x.b0), d = toImps(sc(x.b1) - s0) - toImps(sc(x.b2) - s0);
      for (const [b, sgn, side] of [[x.b1, 1, 'NS'], [x.b2, -1, 'EW']]) if (b.key !== x.b0.key) { C++; sw.push([sgn * toImps(sc(b) - s0), seed, x.g + 1, side, x.b0.key, b.key]); }
      S += d; Q += d * d;
    }
    console.log(`${SPEC} seed ${seed}${process.env.OLDREAD ? ' (OLDREAD)' : ''}: ${N} deals, auctions changed ${C}, sum ${S >= 0 ? '+' : ''}${S} ± ${Math.sqrt(Q).toFixed(0)} IMPs (DD)`);
    gS += S; gQ += Q; gC += C; gN += N;
  }
  if (SEEDS.length > 1) console.log(`TOTAL ${SPEC}: ${gN} deals, changed ${gC}, sum ${gS >= 0 ? '+' : ''}${gS} ± ${Math.sqrt(gQ).toFixed(0)} IMPs (DD)`);
  const SH = +(process.env.SHOW || 0);
  if (SH) { sw.sort((a, b) => Math.abs(b[0]) - Math.abs(a[0])); for (const x of sw.slice(0, SH)) console.log(x[0], x[1], 'board', x[2], x[3], x[4], '=>', x[5]); }
})().catch(e => { console.error(e); process.exit(1); });
