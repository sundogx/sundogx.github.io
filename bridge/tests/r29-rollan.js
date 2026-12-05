// (round 29 roll29) Where the rollout leads lose: plays boards with js/bots.js (END=1 server robots, all four seats) and,
// at every lead after trick 1 with 8-12 cards left, solves the real position double dummy for every suit's card (the
// card botPlayH would lead in that suit). Prints, by side and cards left, the tricks lost a decision by the heuristic's
// card, by the card played (rollouts on), and by an oracle that picks the best of the top-k suits by the fitted weights
// (k = 2, 3, all), and how often the best suit is the longest suit / partner's.
// usage: node tests/r29-rollan.js [boards=1000] [seed=ra1] [workers=4]
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');
const path = require('path'), fs = require('fs');
if (isMainThread) {
  const N = +process.argv[2] || 1000, seed = process.argv[3] || 'ra1', W = +process.argv[4] || 4;
  const acc = {}; const add = (k, x) => { const a = acc[k] || (acc[k] = { n: 0, s: 0, s2: 0 }); a.n++; a.s += x; a.s2 += x * x; };
  let next = 0, live = W, boards = 0;
  const report = () => {
    console.log(`boards ${boards} seed ${seed}`);
    for (const k of Object.keys(acc).sort()) console.log(`  ${k.padEnd(28)} n ${String(acc[k].n).padStart(6)}  per decision ${(acc[k].s / acc[k].n).toFixed(3)}  per board ${(acc[k].s / boards).toFixed(4)}  se ${(Math.sqrt(Math.max(0, acc[k].s2 / acc[k].n - (acc[k].s / acc[k].n) ** 2) / acc[k].n)).toFixed(3)}`);
  };
  for (let w = 0; w < W; w++) {
    const wk = new Worker(__filename, { workerData: { seed } });
    const feed = () => wk.postMessage(next < N ? next++ : -1);
    wk.on('message', m => { if (m.ready) return feed(); boards++; for (const [k, x] of m.vals) add(k, x); feed(); });
    wk.on('exit', () => { if (--live === 0) report(); });
  }
} else {
  Object.assign(globalThis, require('../js/engine.js'));
  for (const k of Object.keys(process.env)) if (/^ROLL_/.test(k)) globalThis[k] = +process.env[k]; // knobs (js/bots.js botRollout)
  const src = fs.readFileSync(path.join(__dirname, '../js/bots.js'), 'utf8') + '\nmodule.exports.W = { lead: BOT_DLEAD_W, switch: BOT_SWITCH_W };\n';
  const tmp = path.join(__dirname, '../js/bots_an' + process.pid + '_' + require('worker_threads').threadId + '.js'); fs.writeFileSync(tmp, src);
  const B = require(tmp); fs.unlinkSync(tmp);
  const D = require('../js/ddplay.js');
  const wasmDir = path.join(__dirname, '..', 'js', 'wasm'), create = require(path.join(wasmDir, 'compiled.js'));
  let solve;
  const bp = (t, s, off) => { globalThis.BOT_EXP = ['end']; globalThis.BOT_OFF = off ? ['trlead', 'holdup', 'roll'] : undefined; const c = B.botPlay(t, s); globalThis.BOT_EXP = globalThis.BOT_OFF = undefined; return c; };
  parentPort.on('message', async g => {
    if (g < 0) return process.exit(0);
    const rand = seededRand(workerData.seed + ':' + g);
    const hands = deal(rand), dealer = boardDealer(g + 1), vul = boardVul(g + 1), auction = [];
    while (!auctionOver(auction)) { const s = auctionTurn(dealer, auction); const r = B.botCall(hands[s], s, dealer, auction, vul); auction.push(r.alert ? { call: r.call, by: s, alert: r.alert } : { call: r.call, by: s }); }
    const ct = finalContract(auction), vals = [];
    if (!ct) return parentPort.postMessage({ vals });
    const t = { hands, auction, contract: ct, vul, play: { tricks: [] } };
    for (let i = 0; i < 52; i++) {
      const s = playTurn(t.play, ct), left = 13 - t.play.tricks.filter(x => x.cards.length === 4).length;
      const lead = !currentTrick(t.play) && t.play.tricks.length > 0;
      if (lead && left >= 8 && left <= 12) {
        const onDecl = sameSide(s, ct.declarer), kind = onDecl ? 'lead' : 'switch';
        const rc = bp(t, s, true);
        globalThis.BOT_EXP = ['end']; const F = B.botFeatures(t, s, kind); globalThis.BOT_EXP = undefined;
        const card = bp(t, s, false);
        if (F && F.opts && F.opts.length > 1) {
          const Wt = B.W[kind][F.group];
          const opts = F.opts.map(o => ({ card: suitOf(o.card) === suitOf(rc) ? rc : o.card, v: bpDot(o.f, Wt) }));
          const others = opts.filter(o => suitOf(o.card) !== suitOf(rc)).sort((a, b) => b.v - a.v);
          const view = D.ddView(t, s), rem = {}; for (const x of SEATS) rem[x] = remainingHand(hands, t.play, x);
          const r = await solve(D.ddJob(view, rem));
          const mx = Math.max(...Object.values(r));
          const L = x => mx - (r[x] != null ? r[x] : mx);
          const order = [rc, ...others.map(o => o.card)];
          const best = k => Math.min(...order.slice(0, k).map(L));
          const lenOf = (h, su) => h.filter(x => suitOf(x) === su).length;
          const pt = partnerOf(s), side = (onDecl ? 'decl' : 'def') + (ct.strain === 'N' ? 'N' : 'S');
          const lng = order.slice().sort((a, b) => (lenOf(rem[s], suitOf(b)) + (onDecl ? lenOf(rem[pt], suitOf(b)) : 0)) - (lenOf(rem[s], suitOf(a)) + (onDecl ? lenOf(rem[pt], suitOf(a)) : 0)))[0];
          const k = side + ' L' + left;
          const lg = legalPlays(hands, t.play, ct, s), sAny = su => Math.min(...lg.filter(x => suitOf(x) === su).map(L));
          const anyK = kk2 => Math.min(...order.slice(0, kk2).map(x => sAny(suitOf(x))));
          const cont = t.play.tricks.some(tr => tr.cards.length === 4 && sameSide(tr.cards[0].seat, s) && suitOf(tr.cards[0].card) === suitOf(rc)) ? 'cont' : 'new';
          vals.push([side + ' ' + cont + ' rc', L(rc)], [side + ' ' + cont + ' played', L(card)], [side + ' ' + cont + ' rcSuitAny', sAny(suitOf(rc))], [side + ' ' + cont + ' top3', best(3)], [side + ' ' + cont + ' top3any', anyK(3)]);
          for (const kk of [side, k]) {
            vals.push([kk + ' rc', L(rc)], [kk + ' played', L(card)], [kk + ' top2', best(2)], [kk + ' top3', best(3)], [kk + ' all', best(order.length)], [kk + ' top2+long', Math.min(best(2), L(lng))], [kk + ' nopts', order.length], [kk + ' rcSuitAny', sAny(suitOf(rc))], [kk + ' top3any', anyK(3)], [kk + ' allany', anyK(order.length)]);
            if (card !== rc) vals.push([kk + ' chg dL', L(card) - L(rc)]);
          }
        }
        applyPlay(t.play, ct, s, card); continue;
      }
      applyPlay(t.play, ct, s, bp(t, s, false));
    }
    const st = B.botRollStats(); for (const k in st) if (typeof st[k] === 'number') vals.push(['~' + k, st[k]]); for (const k in st) st[k] = 0;
    parentPort.postMessage({ vals });
  });
  globalThis.bpDot = (f, W) => { let a = 0; for (let i = 0; i < f.length; i++) a += f[i] * W[i]; return a; };
  (async () => { const mod = await WebAssembly.compile(fs.readFileSync(path.join(wasmDir, 'compiled.wasm'))); solve = require('./simcache.js').cachedSolve(D.ddSolver(create, mod)); parentPort.postMessage({ ready: true }); })();
}
