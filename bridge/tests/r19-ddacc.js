// Round 19 (play19): the rollouts' changed decisions scored double dummy on the real deal. Plays robot auctions with
// botPlay in all four seats without the rollouts (server budget: endgame search on), and at every decision where
// the rollout picks another card, solves the real position: the tricks the rollout's card takes for the side minus
// the heuristic card's (and the same in IMPs, from the double-dummy result of the hand). A check that does not depend
// on the robots' own play after the decision.
// Usage: node tests/r19-ddacc.js boards seed [workers=4]   (env ROLL_* knobs as in tests/r19-stim.js)
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');
const path = require('path'), fs = require('fs');
if (isMainThread) {
  const N = +process.argv[2] || 1000, seed = process.argv[3] || 'r19d', W = +process.argv[4] || 4;
  const acc = {}; const add = (k, x) => { const a = acc[k] || (acc[k] = { n: 0, s: 0, s2: 0 }); a.n++; a.s += x; a.s2 += x * x; };
  const fmt = k => { const a = acc[k]; if (!a) return '-'; const m = a.s / a.n, se = Math.sqrt(Math.max(0, a.s2 / a.n - m * m) / a.n); return `${m >= 0 ? '+' : ''}${m.toFixed(3)} ± ${se.toFixed(3)} (n ${a.n})`; };
  let next = 0, done = 0, live = W; const t0 = Date.now();
  const report = () => { console.log(`boards ${done} (${seed}, ${((Date.now() - t0) / 1000).toFixed(0)} s)`); for (const k of Object.keys(acc).sort()) console.log(`  ${k.padEnd(14)} ${fmt(k)}`); };
  for (let w = 0; w < W; w++) {
    const wk = new Worker(__filename, { workerData: { seed } });
    const feed = () => wk.postMessage(next < N ? next++ : -1);
    wk.on('message', m => { if (m.ready) return feed(); done++; for (const [k, x] of m.vals) add(k, x); if (done % 1000 === 0) report(); feed(); });
    wk.on('error', e => { console.error(e); process.exitCode = 1; });
    wk.on('exit', () => { if (--live === 0) report(); });
  }
} else {
  Object.assign(globalThis, require('../js/engine.js'));
  const B = require('../js/bots.js'), D = require('../js/ddplay.js');
  for (const k of Object.keys(process.env)) if (/^ROLL_/.test(k)) globalThis[k] = process.env[k];
  const wasmDir = path.join(__dirname, '..', 'js', 'wasm'), create = require(path.join(wasmDir, 'compiled.js'));
  let solve = null;
  const play0 = (t, s, off) => { globalThis.BOT_EXP = ['end']; globalThis.BOT_OFF = off; const c = B.botPlay(t, s); globalThis.BOT_EXP = globalThis.BOT_OFF = undefined; return c; };
  const OFFR = ['trlead', 'holdup', 'roll'];
  parentPort.on('message', async g => {
    if (g < 0) return process.exit(0);
    const rand = seededRand(workerData.seed + ':' + g);
    const hands = deal(rand), dealer = boardDealer(g + 1), vul = boardVul(g + 1), auction = [], vals = [];
    while (!auctionOver(auction)) { const s = auctionTurn(dealer, auction); const r = B.botCall(hands[s], s, dealer, auction, vul); auction.push({ call: r.call, by: s }); }
    const ct = finalContract(auction);
    if (ct) {
      const t = { hands, auction, contract: ct, vul, play: { tricks: [] } };
      for (let i = 0; i < 52; i++) {
        const s = playTurn(t.play, ct), old = play0(t, s, OFFR);
        if (i > 0 && !currentTrick(t.play)) {
          const nw = play0(t, s, undefined);
          if (nw !== old) {
            const rem = {}; for (const x of SEATS) rem[x] = remainingHand(hands, t.play, x);
            const r = await solve(D.ddJob(D.ddView(t, s), rem));
            const decl = sameSide(s, ct.declarer), tw = tricksWon(t.play, ct), side = decl ? 'decl' : 'def';
            const got = decl ? tw.decl : tw.def, dT = x => decl ? got + r[x] : 13 - got - r[x];
            const imp = toImps(scoreContract(ct, dT(nw), vul) - scoreContract(ct, dT(old), vul)) * (decl ? 1 : -1);
            vals.push([side + ' tricks', r[nw] - r[old]], [side + ' IMPs', imp]);
          }
        }
        applyPlay(t.play, ct, s, old);
      }
    }
    parentPort.postMessage({ g, vals });
  });
  (async () => {
    const mod = await WebAssembly.compile(fs.readFileSync(path.join(wasmDir, 'compiled.wasm')));
    solve = require('./simcache.js').cachedSolve(D.ddSolver(create, mod));
    parentPort.postMessage({ ready: true });
  })();
}
