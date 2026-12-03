// (round 30 play30) DD-loss probe by phase: plays boards with js/bots.js (server robots: endgame search + rollouts, all
// four seats) and solves the real position double dummy at every decision with more than one distinct card. Totals the
// tricks lost against the DD best by side x strain x phase (open = opening lead, roll = 8-12 cards left, end = 7 or
// fewer, i.e. the endgame search) x action (lead: cont = a suit the side led before, new = a suit it did not; follow
// 2nd/3rd/4th, discard, ruff) and by trick number. Also the score-weighted loss: IMPs lost against the DD best card
// (the contract's score after the best card's tricks vs the played card's).
// usage: node tests/r30-defprobe.js [boards=1000] [seed=dp1] [workers=4]   env NEW=path (another bots.js copy)
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');
const path = require('path'), fs = require('fs');
if (isMainThread) {
  const N = +process.argv[2] || 1000, seed = process.argv[3] || 'dp1', W = +process.argv[4] || 4;
  const acc = {}; let boards = 0, next = 0, live = W;
  const add = (k, tr, imp) => { const a = acc[k] || (acc[k] = { n: 0, tr: 0, imp: 0, bad: 0 }); a.n++; a.tr += tr; a.imp += imp; if (tr) a.bad++; };
  const report = () => {
    console.log(`boards ${boards} seed ${seed}`);
    const rows = Object.entries(acc).sort((a, b) => b[1].imp - a[1].imp);
    for (const [k, a] of rows) if (a.tr / boards >= 0.003 || /^side|^T /.test(k)) console.log(`  ${k.padEnd(34)} tricks/bd ${(a.tr / boards).toFixed(3)}  IMPs/bd ${(a.imp / boards).toFixed(3)}  n ${String(a.n).padStart(6)}  wrong ${(100 * a.bad / a.n).toFixed(1)}%`);
  };
  for (let w = 0; w < W; w++) {
    const wk = new Worker(__filename, { workerData: { seed } });
    const feed = () => wk.postMessage(next < N ? next++ : -1);
    wk.on('message', m => { if (m.ready) return feed(); if (m.played) boards++; for (const [k, tr, imp] of m.vals) add(k, tr, imp); feed(); });
    wk.on('error', e => { console.error(e); process.exitCode = 1; });
    wk.on('exit', () => { if (--live === 0) report(); });
  }
} else {
  Object.assign(globalThis, require('../js/engine.js'));
  for (const k of Object.keys(process.env)) if (/^(ROLL_|END_)/.test(k)) globalThis[k] = +process.env[k];
  const B = require(process.env.NEW ? path.resolve(process.env.NEW) : '../js/bots.js');
  const D = require('../js/ddplay.js');
  const wasmDir = path.join(__dirname, '..', 'js', 'wasm'), create = require(path.join(wasmDir, 'compiled.js'));
  const NEWOFF = process.env.NEWOFF ? process.env.NEWOFF.split(',') : undefined, NEWEXP = ['end', ...(process.env.NEWEXP || '').split(',').filter(Boolean)];
  let solve;
  parentPort.on('message', async g => {
    if (g < 0) return process.exit(0);
    const rand = seededRand(workerData.seed + ':' + g);
    const hands = deal(rand), dealer = boardDealer(g + 1), vul = boardVul(g + 1), auction = [];
    while (!auctionOver(auction)) { const s = auctionTurn(dealer, auction); const r = B.botCall(hands[s], s, dealer, auction, vul); auction.push(r.alert ? { call: r.call, by: s, alert: r.alert } : { call: r.call, by: s }); }
    const ct = finalContract(auction), vals = [];
    if (!ct) return parentPort.postMessage({ played: false, vals });
    const t = { hands, auction, contract: ct, vul, play: { tricks: [] } };
    const ledBy = { decl: new Set(), def: new Set() };
    for (let i = 0; i < 52; i++) {
      const s = playTurn(t.play, ct);
      globalThis.BOT_EXP = NEWEXP; globalThis.BOT_OFF = NEWOFF;
      const card = B.botPlay(t, s); const why = B.botWhyLast ? B.botWhyLast() : '?';
      globalThis.BOT_EXP = globalThis.BOT_OFF = undefined;
      const chooser = s === partnerOf(ct.declarer) ? ct.declarer : s, side = sameSide(chooser, ct.declarer) ? 'decl' : 'def';
      const tr = currentTrick(t.play), pos = tr ? tr.cards.length : 0;
      const view = D.ddView(t, s), legal = D.ddLegal(view);
      if (legal.length > 1 && D.ddClasses(view, legal).length > 1) {
        const rem = {}; for (const x of SEATS) rem[x] = remainingHand(hands, t.play, x);
        const r = await solve(D.ddJob(view, rem));
        const mx = Math.max(...Object.values(r)), loss = mx - r[card];
        const tw = tricksWon(t.play, ct), mine = side === 'decl' ? tw.decl : tw.def;
        const dT = x => side === 'decl' ? tw.decl + x : 13 - (tw.def + x);
        const sc = x => scoreContract(ct, dT(x), vul) * (side === 'decl' ? 1 : -1);
        const imp = loss ? toImps(sc(mx) - sc(r[card])) : 0;
        const left = rem[s].length, st = ct.strain === 'N' ? 'NT' : 'suit';
        const phase = i === 0 ? 'open' : left >= 8 ? 'roll' : 'end';
        const act = pos === 0 ? (i === 0 ? 'lead' : ledBy[side].has(suitOf(card)) ? 'lead cont' : 'lead new') : suitOf(card) === suitOf(tr.cards[0].card) ? ['', '2nd', '3rd', '4th'][pos] + ' follow' : ct.strain !== 'N' && suitOf(card) === ct.strain ? 'ruff' : 'discard';
        const trick = t.play.tricks.length + (pos ? 0 : 1);
        for (const k of ['side ' + side, `${side} ${st}`, `${side} ${phase} ${act}`, `${side} ${st} ${phase} ${act}`, `${side} why=${why}`, `T ${side} t${String(trick).padStart(2, '0')}`, `L${ct.level} ${side} ${st}`]) vals.push([k, loss, imp]);
        if (process.env.DUMP && loss >= 1 && new RegExp(process.env.DUMP).test(`${side} ${st} ${phase} ${act} why=${why}`)) {
          const sh = h => SUITS.map(su => su + (h.filter(x => suitOf(x) === su).map(x => x[1]).join('') || '-')).join(' ');
          console.log(`\n#${g} ${contractText(ct)} trick ${trick} (mine ${mine}) ${s} to play, why=${why}; auction ${auction.map(a => a.call).join(' ')}`);
          console.log('  played: ' + t.play.tricks.map(x => x.leader + ':' + x.cards.map(pc => pc.card).join(' ')).join(' | '));
          for (const x of SEATS) console.log(`  ${x}${x === ct.declarer ? '*' : x === partnerOf(ct.declarer) ? 'd' : ' '} ${sh(rem[x])}`);
          console.log(`  played ${card} (${r[card]}), best ${Object.entries(r).filter(([, v]) => v === mx).map(([k]) => k).join(',')} (${mx})`);
        }
      }
      if (pos === 0) ledBy[side].add(suitOf(card));
      applyPlay(t.play, ct, s, card);
    }
    parentPort.postMessage({ played: true, vals });
  });
  (async () => { const mod = await WebAssembly.compile(fs.readFileSync(path.join(wasmDir, 'compiled.wasm'))); solve = require('./simcache.js').cachedSolve(D.ddSolver(create, mod)); parentPort.postMessage({ ready: true }); })();
}
