// Round 26 (doubled26; copied from round 24's tests/r24-ddacc-dd.js, plus XONLY=1: only boards whose auction ended
// doubled or redoubled, and the current card's loss in tricks). Round 24: decision accuracy of the page robots on page-like play. Like tests/ddacc.js, but the board is
// played out by the sampling robots themselves (all four seats, the page's settings CUR, the solver lead), not by botPlay,
// so the partner and opponents whose cards the play check reads play like the page's robots (ddacc.js flatters reading
// options: there everyone plays botPlay, the play check's own model). At every `every`-th card from FROM, each named new
// option set chooses a card too; each choice is scored on the real deal double dummy against the current card.
// Usage: NEW='{"a":{"wPart":0.5},"b":{...}}' node tests/r24-ddacc-dd.js [boards=100] [workers=4] [seed=r24dd] [every=3]
//   ODD=1: one player per board bids with another, random hand (as in ddacc.js: a human whose calls don't fit the system).
//   FROM=n (default 1: the opening lead left out), SIDE=decl|def, CUR_JSON as in ddacc.js (default: the page's, K 24).
// Results per variant and side: IMPs and tricks per decision (positive = the new options better), SE clustered by board.
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');
const os = require('os'), path = require('path'), fs = require('fs');

if (isMainThread) {
  const N = +process.argv[2] || 100, W = Math.max(1, +process.argv[3] || 4);
  const seed = process.argv[4] || 'r24dd', every = +process.argv[5] || 3;
  const acc = {}; let done = 0, next = 0, live = W; const t0 = Date.now();
  const report = () => {
    console.log(`boards ${done} (${W} workers, ${((Date.now() - t0) / 1000).toFixed(0)} s)`);
    for (const k of Object.keys(acc).sort()) {
      const a = acc[k], m = a.imp / a.n, mt = a.tr / a.n;
      const cl = (x, xx, xn) => { const mm = x / a.n; return Math.sqrt(Math.max(0, xx - 2 * mm * xn + mm * mm * a.cnn)) / a.n; };
      console.log(`  ${k.padEnd(14)} ${a.n} dec, ${a.ch} changed  IMPs ${m >= 0 ? '+' : ''}${m.toFixed(4)} ± ${cl(a.imp, a.cii, a.cin).toFixed(4)}  tricks ${mt >= 0 ? '+' : ''}${mt.toFixed(4)} ± ${cl(a.tr, a.ctt, a.ctn).toFixed(4)}  cur loss ${(a.base / a.n).toFixed(3)} IMPs ${(a.baseT / a.n).toFixed(3)} tr  ms ${(a.ms0 / a.n).toFixed(0)} -> ${(a.ms1 / a.n).toFixed(0)}`);
    }
  };
  for (let w = 0; w < W; w++) {
    const wk = new Worker(__filename, { workerData: { seed, every } });
    const feed = () => wk.postMessage(next < N ? next++ : -1);
    wk.on('message', m => {
      if (m.ready) return feed();
      done++;
      const bs = {};
      for (const d of m.res) {
        const a = acc[d.k] || (acc[d.k] = { n: 0, imp: 0, tr: 0, ch: 0, base: 0, baseT: 0, ms0: 0, ms1: 0, cnn: 0, cii: 0, cin: 0, ctt: 0, ctn: 0 });
        a.n++; a.imp += d.imp; a.tr += d.tr; if (d.ch) a.ch++; a.base += d.base; a.baseT += d.baseT; a.ms0 += d.ms0; a.ms1 += d.ms1;
        const b = bs[d.k] || (bs[d.k] = { n: 0, i: 0, t: 0 }); b.n++; b.i += d.imp; b.t += d.tr;
      }
      for (const [k, b] of Object.entries(bs)) { const a = acc[k]; a.cnn += b.n * b.n; a.cii += b.i * b.i; a.cin += b.i * b.n; a.ctt += b.t * b.t; a.ctn += b.t * b.n; }
      if (done % 25 === 0) report();
      feed();
    });
    wk.on('error', e => { console.error(e); process.exitCode = 1; });
    wk.on('exit', () => { if (--live === 0) report(); });
  }
} else {
  Object.assign(globalThis, require('../js/engine.js'));
  const B = require('../js/bots.js'); globalThis.shown = B.shown;
  try { Object.assign(globalThis, require('../js/leads.js')); } catch (e) { }
  const D = require('../js/ddplay.js');
  const wasmDir = path.join(__dirname, '..', 'js', 'wasm');
  const create = require(path.join(wasmDir, 'compiled.js'));
  const { seed, every } = workerData;
  const NEW = JSON.parse(process.env.NEW || '{}');
  const CUR = JSON.parse(process.env.CUR_JSON || 'null') || { k: 24, lead: 'conv', leadTol: 30, minK: 8,
    declarer: { pool: 96, weigh: 1, wOpp: 0.8, relax: 0.05, stop: 1 }, defender: { pool: 96, weigh: 1, wOpp: 0.8, wPart: 0.8, relax: 0.05, stop: 1 } };
  const merge = (base, X) => ({ ...base, ...X, declarer: { ...base.declarer, ...X, ...X.declarer }, defender: { ...base.defender, ...X, ...X.defender } });
  const cache = require('./simcache.js').openCache('r26dx', [__filename]);
  let solve = null, realSolve = null;
  const choose = async (key, view, o) => {
    const k = JSON.stringify([seed, process.env.ODD || '', ...key]); let r = cache.get(k);
    if (r === undefined) { const x = await D.ddChoose(view, solve, o); r = x ? { card: x.card, ms: x.ms } : null; cache.set(k, r); }
    return r;
  };
  const FROM = process.env.FROM != null ? +process.env.FROM : 1;
  parentPort.on('message', async g => {
    if (g < 0) return process.exit(0);
    const rand = seededRand(seed + ':' + g);
    const hands = deal(rand), dealer = boardDealer(g + 1), vul = boardVul(g + 1), auction = [];
    const liar = process.env.ODD ? SEATS[g % 4] : null, fake = liar ? deal(seededRand(seed + ':fake:' + g))[SEATS[(g + 1) % 4]] : null; // ODD=1 as in ddacc.js
    while (!auctionOver(auction)) { const s = auctionTurn(dealer, auction); const r = B.botCall(s === liar ? fake : hands[s], s, dealer, auction, vul); auction.push({ call: r.call, by: s }); }
    const ct = finalContract(auction), res = [];
    if (ct && !(process.env.XONLY && !ct.doubled)) {
      const t = { hands, auction, contract: ct, vul, play: { tricks: [] } };
      for (let i = 0; i < 52; i++) {
        const s = playTurn(t.play, ct), prefer = B.botPlay(t, s);
        const side = sameSide(s, ct.declarer) ? 'decl' : 'def';
        const v0 = D.ddView(t, s, CUR);
        if (!D.ddWorthIt(v0)) { applyPlay(t.play, ct, s, prefer); continue; }
        const o0 = { ...CUR, prefer, rand: seededRand(seed + ':c:' + g + ':' + i) };
        const a = await choose(['a', g, i, CUR], v0, o0), card = a ? a.card : prefer;
        if (i % every === 0 && i >= FROM && (!process.env.SIDE || process.env.SIDE === side)) {
          let real = null;
          for (const [name, X] of Object.entries(NEW)) {
            const o1 = { ...merge(CUR, X), prefer, rand: seededRand(seed + ':c:' + g + ':' + i) };
            const b = await choose(['b', g, i, CUR, X], D.ddView(t, s, o1), o1);
            const cb = b ? b.card : prefer;
            if (!real) {
              const hs = {}; for (const x of SEATS) hs[x] = remainingHand(hands, t.play, x);
              const r = await realSolve(D.ddJob(v0, hs));
              let won = 0; for (const tr of t.play.tricks) if (tr.cards.length === 4 && sameSide(trickWinner(tr, ct.strain), s)) won++;
              const onDecl = side === 'decl';
              const pts = c => { const mine = won + r[c], sc = scoreContract(ct, onDecl ? mine : 13 - mine, vul); return onDecl ? sc : -sc; };
              const best = Math.max(...Object.keys(r).map(pts)), bestTr = Math.max(...Object.values(r));
              real = { lossI: c => toImps(best - pts(c)), lossT: c => bestTr - r[c] };
            }
            res.push({ k: name + '.' + side + (ct.doubled ? 'X' : ''), imp: real.lossI(card) - real.lossI(cb), tr: real.lossT(card) - real.lossT(cb), ch: card !== cb, base: real.lossI(card), baseT: real.lossT(card), ms0: a ? a.ms : 0, ms1: b ? b.ms : 0 });
          }
        }
        applyPlay(t.play, ct, s, card);
      }
    }
    parentPort.postMessage({ g, res });
  });
  (async () => {
    const mod = await WebAssembly.compile(fs.readFileSync(path.join(wasmDir, 'compiled.wasm')));
    solve = D.ddSolver(create, mod); realSolve = require('./simcache.js').cachedSolve(solve);
    parentPort.postMessage({ ready: true });
  })();
}
