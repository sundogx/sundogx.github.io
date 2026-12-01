// Round 18 (play18): dumps the heuristic robot's suit-choice decisions (heurfit kinds 'lead' and 'switch') with both
// targets (double dummy of the real position and a heuristic play-out of each option) and the contract context, as
// JSON lines, for offline fitting (tests/r18-fit.js).
// Usage: node tests/r18-hfdump.js boards seed out.jsonl [workers=4] [from=0]
// Each line: { g, i, kind, st, level, strain, dbl, vul, side, won, opts: [{ f, dd, roll, cur, card }] }
//   won: tricks the chooser's side has won so far; dd: tricks it takes from here (double dummy); roll: its total
//   tricks when the rest is played by botPlay in all four seats.
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');
const path = require('path'), fs = require('fs');

if (isMainThread) {
  const N = +process.argv[2] || 1000, seed = process.argv[3] || 'r18a', out = process.argv[4] || 'dump.jsonl';
  const W = +process.argv[5] || 4, from = +process.argv[6] || 0;
  const fd = fs.openSync(out, 'a');
  let next = from, done = 0, live = W; const t0 = Date.now();
  for (let w = 0; w < W; w++) {
    const wk = new Worker(__filename, { workerData: { seed } });
    const feed = () => wk.postMessage(next < from + N ? next++ : -1);
    wk.on('message', m => {
      if (m.ready) return feed();
      done++; for (const r of m.recs) fs.writeSync(fd, JSON.stringify(r) + '\n');
      if (done % 500 === 0) console.error(`${done} boards ${((Date.now() - t0) / 1000).toFixed(0)} s`);
      feed();
    });
    wk.on('error', e => { console.error(e); process.exitCode = 1; });
    wk.on('exit', () => { if (--live === 0) { fs.closeSync(fd); console.error(`done ${done} boards ${((Date.now() - t0) / 1000).toFixed(0)} s`); } });
  }
} else {
  Object.assign(globalThis, require('../js/engine.js'));
  const NEWB = require(process.env.NEW ? path.resolve(process.env.NEW) : '../js/bots.js');
  const D = require('../js/ddplay.js');
  const wasmDir = path.join(__dirname, '..', 'js', 'wasm');
  const create = require(path.join(wasmDir, 'compiled.js'));
  const { seed } = workerData;
  if (process.env.EXP) globalThis.BOT_EXP = process.env.EXP.split(',');
  const NOROLL = !!process.env.NOROLL;
  let solve = null;
  parentPort.on('message', async g => {
    if (g < 0) return process.exit(0);
    const rand = seededRand(seed + ':' + g);
    const hands = deal(rand), dealer = boardDealer(g + 1), vul = boardVul(g + 1), auction = [];
    while (!auctionOver(auction)) { const s = auctionTurn(dealer, auction); const r = NEWB.botCall(hands[s], s, dealer, auction, vul); auction.push(r.alert ? { call: r.call, by: s, alert: r.alert } : { call: r.call, by: s }); }
    const ct = finalContract(auction), recs = [];
    if (ct) {
      const t = { hands, auction, contract: ct, vul, play: { tricks: [] } };
      for (let i = 0; i < 52; i++) {
        const s = playTurn(t.play, ct);
        const card = NEWB.botPlay(t, s);
        for (const kind of (process.env.KINDS || 'lead,switch').split(',')) {
          if (process.env.SKIPLATE && i >= 52 - 4 * +process.env.SKIPLATE) continue; // SKIPLATE=k: not with k or fewer cards left
          let F;
          if (kind === 'olead') { // the opening lead (js/leads.js botLead): one card per suit held, leadFeatures
            if (i !== 0) continue;
            const L = require('../js/leads.js'), hand = hands[s], ctx = L.leadContext(hand, auction, ct, s, vul);
            const su = SUITS.filter(x => hand.some(c => c[0] === x));
            if (su.length < 2) continue;
            F = { group: ct.strain === 'N' ? 'N' : 'S', opts: su.map(x => ({ f: L.leadFeatures(hand, x, auction, ct, s, ctx), card: L.leadCardOf(hand.filter(c => c[0] === x), ct.strain) })) };
          } else F = NEWB.botFeatures(t, s, kind);
          if (!F) continue;
          const view = D.ddView(t, s);
          const rem = {}; for (const x of SEATS) rem[x] = remainingHand(hands, t.play, x);
          const r = await solve(D.ddJob(view, rem));
          const decl = sameSide(s, ct.declarer), tw = tricksWon(t.play, ct);
          const opts = F.opts.map(o => ({ f: o.f, card: o.card, dd: r[o.card], cur: (kind === 'follow' ? o.card === card : suitOf(o.card) === suitOf(card)) ? 1 : 0 }));
          // SD=k: the single-dummy value of each option: the mean double-dummy result over k layouts dealt to fit what
          // this seat can see (ddSample with the auction's limits), only with more than MAXLEFT (default 7) cards left
          const SD = +process.env.SD || 0, left = 13 - t.play.tricks.length + (currentTrick(t.play) ? 0 : 0);
          if (SD && i < 52 - 4 * (+process.env.MAXLEFT || 7)) {
            const deals = D.ddSample(view, SD, seededRand('sd:' + seed + ':' + g + ':' + i));
            for (const o of opts) o.sd = 0;
            for (const h of deals) { const rr = await solve(D.ddJob(view, h)); for (const o of opts) o.sd += rr[o.card] / deals.length; }
          }
          if (SD && process.env.SDONLY && opts[0].sd === undefined) continue;
          if (!NOROLL) for (const o of opts) {
            const t2 = { ...t, play: JSON.parse(JSON.stringify(t.play)) };
            applyPlay(t2.play, ct, s, o.card);
            for (let j = i + 1; j < 52; j++) { const s2 = playTurn(t2.play, ct); applyPlay(t2.play, ct, s2, NEWB.botPlay(t2, s2)); }
            const w = tricksWon(t2.play, ct); o.roll = decl ? w.decl : w.def;
          }
          const vs = ct.declarer === 'N' || ct.declarer === 'S' ? (vul === 'NS' || vul === 'Both') : (vul === 'EW' || vul === 'Both');
          // ALTS=1: every other card of the chosen suit (one per run of equal cards), with DD and play-out tricks
          let alts;
          if (process.env.ALTS && kind !== 'follow') {
            const su = suitOf(card), gone = new Set(); for (const tr of t.play.tricks) for (const pc of tr.cards) gone.add(pc.card);
            const mine = legalPlays(hands, t.play, ct, s).filter(x => suitOf(x) === su).sort((a, b) => rankOf(a) - rankOf(b));
            const reps = []; for (const x of mine) { const y = reps[reps.length - 1]; let eq = !!y; for (let r = y ? rankOf(y) + 1 : 0; eq && r < rankOf(x); r++) if (!gone.has(su + RANKS[r]) && !mine.includes(su + RANKS[r])) eq = false; if (eq && y) { if (x === card) reps[reps.length - 1] = x; } else reps.push(x); }
            if (!reps.includes(card)) reps.push(card);
            alts = reps.map(x => ({ card: x, dd: r[x], cur: x === card ? 1 : 0 }));
            for (const o of alts) {
              const t2 = { ...t, play: JSON.parse(JSON.stringify(t.play)) };
              applyPlay(t2.play, ct, s, o.card);
              for (let j = i + 1; j < 52; j++) { const s2 = playTurn(t2.play, ct); applyPlay(t2.play, ct, s2, NEWB.botPlay(t2, s2)); }
              const w = tricksWon(t2.play, ct); o.roll = decl ? w.decl : w.def;
            }
          }
          recs.push({ g, i, kind, st: F.group, alts, level: ct.level, strain: ct.strain, dbl: ct.doubled || 0, vul: vs ? 1 : 0, side: decl ? 'decl' : 'def', won: decl ? tw.decl : tw.def, opts });
        }
        applyPlay(t.play, ct, s, card);
      }
    }
    parentPort.postMessage({ g, recs });
  });
  (async () => {
    const mod = await WebAssembly.compile(fs.readFileSync(path.join(wasmDir, 'compiled.wasm')));
    solve = require('./simcache.js').cachedSolve(D.ddSolver(create, mod));
    parentPort.postMessage({ ready: true });
  })();
}
