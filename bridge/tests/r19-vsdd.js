// Round 19 (play19): the rollouts (js/bots.js botRollout) against stronger opponents: the side being tested plays the
// server heuristic (endgame search on) with and without the rollouts, the other side plays by double-dummy sampling
// (js/ddplay.js ddChoose, the page robots' settings, K layouts) after the opening lead. Paired: both playouts follow
// the same path until the first decision where the rollout picks another card; from there the new one is played out
// (the sampler's random numbers are seeded per card, so an unchanged path gives the same cards).
// Usage: node tests/r19-vsdd.js boards side(decl|def) seed [K=12] [workers=4]   (NEWOFF=a,b: BOT_OFF of the new side, e.g.
// env ROLL_* knobs; OLDOFF=a,b: BOT_OFF of the old side,
// default roll, e.g. OLDOFF=eqBeatDecl measures one knob with the rollouts on in both)
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');
const path = require('path'), fs = require('fs');
if (isMainThread) {
  const N = +process.argv[2] || 200, side = process.argv[3] || 'decl', seed = process.argv[4] || 'r19v', K = +process.argv[5] || 12, W = +process.argv[6] || 4;
  const acc = {}; const add = (k, x) => { const a = acc[k] || (acc[k] = { n: 0, s: 0, s2: 0, nz: 0 }); a.n++; a.s += x; a.s2 += x * x; if (x) a.nz++; };
  const fmt = k => { const a = acc[k]; if (!a) return '-'; const m = a.s / a.n, se = Math.sqrt(Math.max(0, a.s2 / a.n - m * m) / a.n); return `${m >= 0 ? '+' : ''}${m.toFixed(3)} ± ${se.toFixed(3)}`; };
  let next = 0, done = 0, live = W; const t0 = Date.now();
  const report = () => console.log(`boards ${done} (${side}, ${seed}, K=${K}, ${((Date.now() - t0) / 1000).toFixed(0)} s)  IMPs/board ${fmt('imp')}  tricks/board ${fmt('tr')}  changed ${acc.tr ? acc.tr.nz : 0}  diverged ${acc.div ? acc.div.s : 0}`);
  for (let w = 0; w < W; w++) {
    const wk = new Worker(__filename, { workerData: { seed, side, K } });
    const feed = () => wk.postMessage(next < N ? next++ : -1);
    wk.on('message', m => { if (m.ready) return feed(); done++; if (m.played) { add('imp', m.imp); add('tr', m.tr); add('div', m.div); } if (done % 100 === 0) report(); feed(); });
    wk.on('error', e => { console.error(e); process.exitCode = 1; });
    wk.on('exit', () => { if (--live === 0) report(); });
  }
} else {
  Object.assign(globalThis, require('../js/engine.js'));
  const B = require('../js/bots.js'); globalThis.shown = B.shown;
  const D = require('../js/ddplay.js');
  for (const k of Object.keys(process.env)) if (/^ROLL_/.test(k)) globalThis[k] = process.env[k];
  const wasmDir = path.join(__dirname, '..', 'js', 'wasm'), create = require(path.join(wasmDir, 'compiled.js'));
  const { seed, side, K } = workerData;
  let solve = null;
  const CUR = { lead: 'conv', leadTol: 30, minK: 8, declarer: { pool: 96, weigh: 1, wOpp: 0.8, relax: 0.05, stop: 1 }, defender: { pool: 96, weigh: 1, wOpp: 0.8, wPart: 0.8, relax: 0.05, stop: 1 } };
  const NEWOFF = process.env.NEWOFF != null ? process.env.NEWOFF.split(',').filter(Boolean) : undefined; // BOT_OFF for the new playout
  const OLDOFF = process.env.OLDOFF != null ? process.env.OLDOFF.split(',').filter(Boolean) : ['roll']; // (round 23) BOT_OFF for the old playout (default: no rollouts)
  // (round 24) NEW=path [BASE=path]: compare two copies of bots.js instead (both at their defaults, rollouts as at a server
  // table; NEWOFF still applies to the new one): budget changes measured against DD-sampling opponents
  const NB = process.env.NEW ? require(path.resolve(process.env.NEW)) : null, BB = process.env.BASE ? require(path.resolve(process.env.BASE)) : B;
  const heur = NB ? (t, s, nw) => { globalThis.BOT_EXP = ['end']; globalThis.BOT_OFF = nw ? NEWOFF : undefined; const c = (nw ? NB : BB).botPlay(t, s); globalThis.BOT_EXP = globalThis.BOT_OFF = undefined; return c; }
    : (t, s, roll) => { globalThis.BOT_EXP = ['end']; globalThis.BOT_OFF = roll ? NEWOFF : OLDOFF; const c = B.botPlay(t, s); globalThis.BOT_EXP = globalThis.BOT_OFF = undefined; return c; };
  const sampler = async (t, s, i, g) => {
    const prefer = heur(t, s, false);
    if (i === 0) return prefer; // the opening lead: the heuristic's
    const o = { ...CUR, k: K, prefer, rand: seededRand(seed + ':dd:' + g + ':' + i) };
    const r = await D.ddChoose(D.ddView(t, s, o), solve, o);
    return r ? r.card : prefer;
  };
  parentPort.on('message', async g => {
    if (g < 0) return process.exit(0);
    const rand = seededRand(seed + ':' + g);
    const hands = deal(rand), dealer = boardDealer(g + 1), vul = boardVul(g + 1), auction = [];
    while (!auctionOver(auction)) { const s = auctionTurn(dealer, auction); const r = B.botCall(hands[s], s, dealer, auction, vul); auction.push({ call: r.call, by: s }); }
    const ct = finalContract(auction);
    if (!ct) return parentPort.postMessage({ g, played: false });
    const tested = s => sameSide(s, ct.declarer) === (side === 'decl');
    const t = { hands, auction, contract: ct, vul, play: { tricks: [] } };
    // (round 64 f2) VSDD_SEATS=1: the double-dummy side marked as people (t.seats), the tested side as robots
    if (process.env.VSDD_SEATS) { t.seats = {}; for (const s of SEATS) t.seats[s] = { kind: tested(s) ? 'robot' : 'human' }; }
    let fork = null, forkI = -1;
    for (let i = 0; i < 52; i++) {
      const s = playTurn(t.play, ct);
      let card;
      if (tested(s)) {
        card = heur(t, s, false);
        if (!fork) { const nw = heur(t, s, true); if (nw !== card) { fork = { hands, auction, contract: ct, vul, seats: t.seats, play: JSON.parse(JSON.stringify(t.play)) }; forkI = i; applyPlay(fork.play, ct, s, nw); } }
      } else card = await sampler(t, s, i, g);
      applyPlay(t.play, ct, s, card);
    }
    const base = tricksWon(t.play, ct).decl;
    let nv = base;
    if (fork) {
      for (let i = forkI + 1; i < 52; i++) { const s = playTurn(fork.play, ct); applyPlay(fork.play, ct, s, tested(s) ? heur(fork, s, true) : await sampler(fork, s, i, g)); }
      nv = tricksWon(fork.play, ct).decl;
    }
    const sign = side === 'decl' ? 1 : -1;
    parentPort.postMessage({ g, played: true, imp: sign * toImps(scoreContract(ct, nv, vul) - scoreContract(ct, base, vul)), tr: sign * (nv - base), div: fork ? 1 : 0 });
  });
  (async () => {
    const mod = await WebAssembly.compile(fs.readFileSync(path.join(wasmDir, 'compiled.wasm')));
    solve = D.ddSolver(create, mod);
    parentPort.postMessage({ ready: true });
  })();
}
