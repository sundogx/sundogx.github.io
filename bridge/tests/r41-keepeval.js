// (round 41 ntd41) The NT discard keep rule (js/bots.js DISC_KEEP) judged decision by decision: plays every board with
// js/bots.js as shipped in all four seats (server strength) and, at every declaring-side NT discard, asks for the card with
// DISC_KEEP=MODE as well. Where the two cards differ it solves the real position double dummy and SD layouts of the
// cards declarer can't see (as tests/r39-leakmap.js) and reports the keep card's mean gain: DD (real layout) and SD.
// Usage: MODE=glr [HEUR=1: the heuristic's cards, rollouts off] node tests/r41-keepeval.js [boards=1000] [seed=keep41] [workers=3]
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');
const path = require('path'), fs = require('fs');
if (isMainThread) {
  const N = +process.argv[2] || 1000, seed = process.argv[3] || 'keep41', W = Math.max(1, +process.argv[4] || 3);
  const acc = { n: 0, dd: 0, dd2: 0, sd: 0, sd2: 0, better: 0, worse: 0, sdb: 0, sdw: 0 }; let done = 0, next = 0, live = W, boards = 0;
  const fin = () => { const m = (s, s2) => { const mu = s / boards, se = Math.sqrt(Math.max(0, s2 / boards - mu * mu) / boards); return `${mu >= 0 ? '+' : ''}${mu.toFixed(4)} +- ${se.toFixed(4)}`; };
    console.log(`mode ${process.env.MODE} ${process.env.HEUR ? 'heuristic' : 'full'}, boards ${boards}, changes ${acc.n}: DD gain/board ${m(acc.dd, acc.dd2)} (better ${acc.better}, worse ${acc.worse}); SD gain/board ${m(acc.sd, acc.sd2)} (better ${acc.sdb}, worse ${acc.sdw})`); };
  for (let w = 0; w < W; w++) {
    const wk = new Worker(__filename, { workerData: { seed } });
    const feed = () => wk.postMessage(next < N ? next++ : -1);
    wk.on('message', m => {
      if (m.ready) return feed();
      done++; if (m.played) boards++;
      let bd = 0, bs = 0; for (const r of m.recs || []) { acc.n++; bd += r.dd; bs += r.sd; if (r.dd > 0) acc.better++; if (r.dd < 0) acc.worse++; if (r.sd > 0.01) acc.sdb++; if (r.sd < -0.01) acc.sdw++; if (process.env.DUMP) console.log(JSON.stringify(r)); }
      if (m.played) { acc.dd += bd; acc.dd2 += bd * bd; acc.sd += bs; acc.sd2 += bs * bs; }
      if (done % 200 === 0) { process.stderr.write(`.. ${done} `); fin(); }
      feed();
    });
    wk.on('exit', () => { if (--live === 0) fin(); });
  }
} else {
  Object.assign(globalThis, require('../js/engine.js'));
  const B = require('../js/bots.js'), D = require('../js/ddplay.js');
  for (const k of Object.keys(process.env)) if (/^(ROLL_|END_)/.test(k)) globalThis[k] = process.env[k];
  const OFFS = process.env.NEWOFF != null ? process.env.NEWOFF.split(',').filter(Boolean) : undefined;
  const EXPS = ['end', ...(process.env.NEWEXP || '').split(',').filter(Boolean)];
  const SD = process.env.SD != null ? +process.env.SD : 16;
  const create = require(path.join(__dirname, '..', 'js', 'wasm', 'compiled.js'));
  const { seed } = workerData;
  let solve = null;
  const play = (t, s) => {
    globalThis.BOT_OFF = OFFS; globalThis.BOT_EXP = EXPS;
    const rs = B.botRollStats(), es = B.botEndStats(), rc0 = rs.calls, ec0 = es.calls;
    try { const card = B.botPlay(t, s); return { card, why: B.botWhyLast(), roll: rs.calls > rc0, end: es.calls > ec0 }; }
    finally { globalThis.BOT_OFF = undefined; globalThis.BOT_EXP = undefined; }
  };
  // SD layouts: deal the chooser's unseen cards at random to the hidden hands (their lengths kept, no card in a suit the hand showed out of)
  const sdLayouts = (rem, hidden, voids, rand, n) => {
    const pool = hidden.flatMap(s => rem[s]), lays = [];
    for (let k = 0, tries = 0; k < n && tries < 40 * n; tries++) {
      const cap = {}, h = {}; for (const s of hidden) { cap[s] = rem[s].length; h[s] = []; }
      const p = pool.slice(); for (let i = p.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [p[i], p[j]] = [p[j], p[i]]; }
      // most constrained cards first: suits fewer hands may hold
      p.sort((a, b) => hidden.filter(s => !voids[s].has(a[0])).length - hidden.filter(s => !voids[s].has(b[0])).length);
      let ok = true;
      for (const c of p) {
        const el = hidden.filter(s => cap[s] > 0 && !voids[s].has(c[0])); if (!el.length) { ok = false; break; }
        let x = rand() * el.reduce((a, s) => a + cap[s], 0), pick = el[0]; for (const s of el) { x -= cap[s]; if (x < 0) { pick = s; break; } }
        h[pick].push(c); cap[pick]--;
      }
      if (!ok) continue;
      lays.push(h); k++;
    }
    return lays;
  };
  parentPort.on('message', async g => {
    if (g < 0) return process.exit(0);
    const rand = seededRand(seed + ':' + g), srand = seededRand('sd:' + seed + ':' + g);
    const hands = deal(rand), dealer = boardDealer(g + 1), vul = boardVul(g + 1), auction = [];
    while (!auctionOver(auction)) { const s = auctionTurn(dealer, auction); const r = B.botCall(hands[s], s, dealer, auction, vul); auction.push(r.alert ? { call: r.call, by: s, alert: r.alert } : { call: r.call, by: s }); }
    const ct = finalContract(auction);
    if (!ct) return parentPort.postMessage({ g, played: false });
    const recs = [], t = { hands, auction, contract: ct, vul, play: { tricks: [] } };
    for (let i = 0; i < 52; i++) {
      const s = playTurn(t.play, ct);
      const { card } = play(t, s);
      const tr = currentTrick(t.play), pos = tr ? tr.cards.length : 0;
      const chooser = s === partnerOf(ct.declarer) ? ct.declarer : s;
      if (ct.strain === 'N' && pos && sameSide(chooser, ct.declarer) && !remainingHand(hands, t.play, s).some(x => x[0] === tr.cards[0].card[0])) {
        const pick = mode => { globalThis.DISC_KEEP = mode; globalThis.BOT_OFF = process.env.HEUR ? ['roll'] : OFFS; globalThis.BOT_EXP = EXPS; try { return B.botPlay(t, s); } finally { delete globalThis.DISC_KEEP; globalThis.BOT_OFF = globalThis.BOT_EXP = undefined; } };
        const c0 = process.env.HEUR ? pick('') : card, c1 = pick(process.env.MODE || 'glr');
        if (c0 !== c1) {
          const view = D.ddView(t, s), rem = {}; for (const x of SEATS) rem[x] = remainingHand(hands, t.play, x);
          const r = await solve(D.ddJob(view, rem));
          const vis = new Set([ct.declarer, partnerOf(ct.declarer)]), hidden = SEATS.filter(x => !vis.has(x)), voids = {}; for (const x of hidden) voids[x] = new Set();
          for (const x of t.play.tricks) for (const pc of x.cards.slice(1)) if (voids[pc.seat] && pc.card[0] !== x.cards[0].card[0]) voids[pc.seat].add(x.cards[0].card[0]);
          let n = 0, s0 = 0, s1 = 0;
          for (const lay of sdLayouts(rem, hidden, voids, srand, SD)) { const rr = await solve(D.ddJob(view, { ...rem, ...lay })); n++; s0 += rr[c0]; s1 += rr[c1]; }
          const sh = h => SUITS.map(su => su + (h.filter(x => suitOf(x) === su).map(x => x[1]).join('') || '-')).join(' ');
          recs.push({ g, trick: t.play.tricks.length, s, c0, c1, dd: r[c1] - r[c0], sd: n ? (s1 - s0) / n : 0, hand: sh(rem[s]), mate: sh(rem[partnerOf(s)]) });
        }
      }
      applyPlay(t.play, ct, s, card);
    }
    parentPort.postMessage({ g, played: true, recs });
  });
  (async () => {
    const mod = await WebAssembly.compile(fs.readFileSync(path.join(__dirname, '..', 'js', 'wasm', 'compiled.wasm')));
    solve = D.ddSolver(create, mod);
    parentPort.postMessage({ ready: true });
  })();
}
