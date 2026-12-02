// Round 26: where strong-hand and slam auctions lose by DOUBLE DUMMY. Deals seededRand('slamleak26-'+seed), robots at
// all four seats (js/bidding.js, or --base=fixture). Kept: uncontested auctions (one side bids, the other passes
// throughout) where the bidding side opened 2C or 2NT, or holds 29+ HCP. Loss = IMPs between the side's best making
// contract (double dummy, its better declarer) and the contract reached. Grouped by auction prefix.
// Usage: node tests/slamleak26.js boards seed [workers=4] [--by=open|pre4|full|ct] [--top=40] [--grep=re] [--show=n]
// DD cache: OS temp folder bridge-dd26-<seed>.json.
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
if (!isMainThread && workerData.kind === 'bid') {
  const { N, seed, w, W, base, off, k } = workerData;
  globalThis.BID_OFF = off; globalThis.BID_K = k;
  const BID = base ? require('./fixtures/' + base + '.js') : require('../js/bidding.js');
  const rnd = seededRand('slamleak26-' + seed), out = [];
  for (let g = 0; g < N; g++) {
    const hands = deal(rnd); if (g % W !== w) continue;
    const ns = hcp(hands.N) + hcp(hands.S), ew = 40 - ns;
    const bn = g + 1, dealer = boardDealer(bn), vul = boardVul(bn), auction = [];
    while (!auctionOver(auction)) { const s = auctionTurn(dealer, auction); const r = BID.botCall(hands[s], s, dealer, auction, vul); auction.push({ call: r.call, by: s }); if (auction.length > 60) break; }
    const bidders = new Set(auction.filter(a => a.call !== 'P').map(a => sideOf(a.by)));
    if (bidders.size !== 1) continue;
    const side = [...bidders][0], pts = side === 'NS' ? ns : ew;
    const first = auction.find(a => a.call !== 'P').call;
    if (!(first === '2C' || first === '2N' || pts >= 29)) continue;
    out.push({ g, hands, vul, side, pts, calls: auction.filter(a => a.call !== 'P' || 0).map(a => a.call), ct: finalContract(auction) });
  }
  parentPort.postMessage(out);
  return;
}
const args = process.argv.slice(2), flags = args.filter(a => a.startsWith('--')), pos = args.filter(a => !a.startsWith('--'));
const flag = (n, d) => { const f = flags.find(x => x.startsWith('--' + n + '=')); return f ? f.slice(n.length + 3) : d; };
const N = +pos[0] || 10000, SEED = pos[1] || '1', W = +pos[2] || 4;
const BY = flag('by', 'pre4'), TOP = +flag('top', 40), GREP = flag('grep', null) && new RegExp(flag('grep')), SHOW = +flag('show', 0);
const off = (flag('off', '') || '').split(',').filter(Boolean), kn = {}; for (const x of (flag('k', '') || '').split(',').filter(Boolean)) { const [a, v] = x.split('='); kn[a] = +v; }
(async () => {
  const list = [];
  await new Promise((res, rej) => { let live = W; for (let w = 0; w < W; w++) { const wk = new Worker(__filename, { workerData: { kind: 'bid', N, seed: SEED, w, W, base: flag('base', null), off, k: kn } }); wk.on('message', m => list.push(...m)); wk.on('error', rej); wk.on('exit', () => { if (--live === 0) res(); }); } });
  const file = path.join(os.tmpdir(), `bridge-dd26-${SEED}.json`);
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
  const G = {}; let tot = 0, n = 0; const rows = [];
  for (const x of list) {
    const dd = cache[key(x.hands)], decl = x.side === 'NS' ? ['N', 'S'] : ['E', 'W'], sg = x.side === 'NS' ? 1 : -1;
    let best = 0, bestT = '';
    for (let l = 1; l <= 7; l++) for (const st of ['C', 'D', 'H', 'S', 'N']) for (const d of decl) { const t = dd[d][st]; if (t >= l + 6) { const sc = sg * scoreNS({ level: l, strain: st, doubled: 0, declarer: d }, t, x.vul); if (sc > best) { best = sc; bestT = l + st; } } }
    const got = x.ct ? sg * scoreNS(x.ct, dd[x.ct.declarer][x.ct.strain], x.vul) : 0, loss = toImps(best - got);
    const c = x.calls, i4 = c.findIndex(z => z !== 'P' && bidValue(z) >= bidValue('4N'));
    const k = BY === 'open' ? c[0] : BY === 'full' ? c.join(' ') : BY === 'ct' ? c[0] + ' -> ' + (x.ct ? x.ct.level + x.ct.strain : 'P') + ' best ' + bestT : (i4 < 0 ? c.join(' ') : c.slice(0, i4 + 1).join(' ') + ' ...');
    if (GREP && !GREP.test(c.join(' '))) continue;
    (G[k] = G[k] || { n: 0, loss: 0, pos: 0 }); G[k].n++; G[k].loss += loss; if (loss > 0) G[k].pos++;
    tot += loss; n++; rows.push([loss, x.g + 1, x.side, x.pts, c.join(' '), bestT, x.hands]);
  }
  if (flag('dump')) fs.writeFileSync(flag('dump'), JSON.stringify(rows));
  console.log(`${N} deals seed ${SEED}: kept ${n}, total loss ${tot} IMPs vs best making contract (${(tot / N).toFixed(4)}/deal)`);
  for (const [k, v] of Object.entries(G).sort((a, b) => b[1].loss - a[1].loss).slice(0, TOP)) console.log(String(v.loss).padStart(6), String(v.n).padStart(6), String(v.pos).padStart(5), (v.loss / v.n).toFixed(2).padStart(6), ' ', k);
  if (SHOW) { rows.sort((a, b) => b[0] - a[0]); const hs = h => SUITS.map(s => h.filter(q => q[0] === s).map(q => q[1]).join('') || '-').join('.'); for (const r of rows.slice(0, SHOW)) { const d = r[2] === 'NS' ? ['N', 'S'] : ['E', 'W']; console.log(r[0], 'board', r[1], r[2], r[3] + 'hcp', '|', r[4], '| best', r[5], '|', d.map(s => s + ':' + hs(r[6][s])).join(' ')); } }
})().catch(e => { console.error(e); process.exit(1); });
