// Paired comparison of robot card play: double-dummy sampling (js/ddplay.js) against the heuristic robot (botPlay).
// Same deals, same auctions (the robots' own bidding), same contracts; only the card play of one side changes.
// Usage: node tests/playsim.js [boards=200] [K=20] [variants=decl,def,deflead] [workers=cores-2] [seed=playsim]
//   decl     declarer (and dummy) play by sampling, defenders heuristic
//   def      both defenders by sampling, including the opening lead
//   defnl    defenders by sampling, but the opening lead is the heuristic one
//   lead     only the opening lead by sampling, everything else heuristic
//   leadc    only the opening lead, by js/leads.js (leadChoose: solver plus lead prior; leadct is now the same)
//   defc     defenders by sampling, with the js/leads.js opening lead (defct: the same)
// The heuristic base robot leads with botLead (js/leads.js). tests/leadsim.js measures leads alone, more cheaply.
// Against the current sampler instead of the heuristic: all four seats play by sampling with the settings the
// page uses (K layouts, the conventional lead with the 30-point rule), and one side gets new options:
//   ndecl.X  declarer side with the options X, defenders current     ndef.X  defenders (lead included) with X
//   nlead.X  only the opening lead with X                             nplay.X defenders after the lead with X
// where X names an entry of the JSON in the environment variable NEW, e.g.
//   NEW='{"w":{"pool":96},"imp":{"agg":"imp"}}' node tests/playsim.js 300 20 ndecl.w,ndef.w,nlead.imp
// (an X of {"heur":1} is the heuristic robot, botPlay/botLead: the Beginner strength in js/learn.js)
// The base ("current") settings are the page's (RobotDD in js/analysis.js, without its time budget); CUR_JSON replaces
// them, e.g. CUR_JSON='{…,"limits":"min"}' for the earlier auction limits. Options of X apply to the side's own settings too.
// XONLY=1: only the boards whose auction ended doubled or redoubled (the rest are skipped and count as no board).
// W (4th argument) workers; seed (5th): use a fresh seed for held-out numbers.
// Reports, for the side whose play changed: IMPs per board and tricks per board (mean ± standard error),
// how many boards changed, and the time per sampled decision.
// Sampled playouts are cached on disk (tests/simcache.js; NOCACHE=1 to switch off): a later run with the same code
// reuses them, e.g. the current settings' playouts when only NEW changes. The "ms each" of reused playouts is the
// time measured when they were first played.
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');
const os = require('os'), path = require('path'), fs = require('fs');

if (isMainThread) {
  const N = +process.argv[2] || 200, K = +process.argv[3] || 20;
  const variants = (process.argv[4] || 'decl,def,defnl').split(',');
  const W = Math.max(1, +process.argv[5] || Math.max(1, os.cpus().length - 2));
  const seed = process.argv[6] || 'playsim';
  const acc = {}; variants.forEach(v => acc[v] = { n: 0, imp: 0, imp2: 0, tr: 0, tr2: 0, changed: 0, dec: 0, ms: 0 });
  let done = 0, next = 0, live = W, hits = 0;
  const t0 = Date.now();
  const report = () => {
    console.log(`boards ${done} (K=${K}, ${W} workers, ${((Date.now() - t0) / 1000).toFixed(0)} s)`);
    for (const v of variants) {
      const a = acc[v]; if (!a.n) continue;
      const m = a.imp / a.n, se = Math.sqrt(Math.max(0, a.imp2 / a.n - m * m) / a.n);
      const mt = a.tr / a.n, set = Math.sqrt(Math.max(0, a.tr2 / a.n - mt * mt) / a.n);
      console.log(`  ${v.padEnd(6)} IMPs/board ${m >= 0 ? '+' : ''}${m.toFixed(3)} ± ${se.toFixed(3)}   tricks/board ${mt >= 0 ? '+' : ''}${mt.toFixed(3)} ± ${set.toFixed(3)}   changed ${a.changed}/${a.n}   ${a.dec} sampled decisions, ${(a.ms / Math.max(1, a.dec)).toFixed(0)} ms each`);
    }
  };
  for (let w = 0; w < W; w++) {
    const wk = new Worker(__filename, { workerData: { K, variants, seed } });
    const feed = () => { if (next < N) wk.postMessage(next++); else wk.postMessage(-1); };
    wk.on('message', m => {
      if (m.ready) return feed();
      done++; hits += m.hits || 0;
      for (const v of variants) {
        const r = m.res[v]; if (!r) continue;
        const a = acc[v]; a.n++; a.imp += r.imp; a.imp2 += r.imp * r.imp; a.tr += r.tr; a.tr2 += r.tr * r.tr; if (r.tr) a.changed++; a.dec += r.dec; a.ms += r.ms;
      }
      if (done % 25 === 0) report();
      feed();
    });
    wk.on('error', e => { console.error(e); process.exitCode = 1; });
    wk.on('exit', () => { if (--live === 0) { report(); if (hits) console.log(`  (${hits} sampled playouts reused from the cache, tests/simcache.js)`); } });
  }
} else {
  Object.assign(globalThis, require('../js/engine.js'));
  const B = require('../js/bots.js'); globalThis.shown = B.shown;
  const D = require('../js/ddplay.js');
  const wasmDir = path.join(__dirname, '..', 'js', 'wasm');
  const create = require(path.join(wasmDir, 'compiled.js'));
  const { K, variants, seed } = workerData;
  let solve = null;
  const cache = require('./simcache.js').openCache('playsim', [__filename]);
  const env = JSON.stringify([process.env.ODD || '', process.env.DBL || '']);
  const cached = async (key, f) => { const k = JSON.stringify([seed, K, env, ...key]); let r = cache.get(k); if (r === undefined) { r = await f(); cache.set(k, r); } return r; };
  const NEW = JSON.parse(process.env.NEW || '{}');
  // what the page uses (js/analysis.js RobotDD and robotDDSolve). CUR_JSON overrides it, e.g. to test a new baseline.
  const CUR = JSON.parse(process.env.CUR_JSON || 'null') || { lead: 'conv', leadTol: 30, minK: 8,
    declarer: { pool: 192, weigh: 1, wOpp: 0.8, relax: 0.05, stop: 1, wAU: 0.5 }, defender: { pool: 192, weigh: 1, wOpp: 0.8, wPart: 0.8, relax: 0.05, stop: 1, wAU: 0.5 } };
  // options for one decision: the variant's options X override the base's, also its declarer/defender settings
  const merge = (base, X) => X ? { ...base, ...X, declarer: { ...base.declarer, ...X, ...X.declarer }, defender: { ...base.defender, ...X, ...X.defender } } : base;
  async function playOut(hands, auction, ct, vul, useDD, rand, extra = {}) { // useDD(seat, cardIndex) -> bool, or the options for that card
    const t = { hands, auction, contract: ct, vul, play: { tricks: [] } };
    let dec = 0, ms = 0;
    for (let i = 0; i < 52; i++) {
      const s = playTurn(t.play, ct);
      const prefer = B.botPlay(t, s);
      let card = prefer;
      const u = useDD(s, i);
      if (u && !u.heur) { // an X with "heur": 1 plays the heuristic card (the Beginner robot strength, js/learn.js)
        const o = merge({ k: K, prefer, rand, ...extra }, typeof u === 'object' ? u : null);
        const r = await D.ddChoose(D.ddView(t, s, o), solve, o);
        if (r) { card = r.card; if (!(u === true && extra === CUR)) { dec++; ms += r.ms; } } // n-variants: time only the decisions with the new options
      }
      applyPlay(t.play, ct, s, card);
    }
    return { decl: tricksWon(t.play, ct).decl, dec, ms };
  }
  parentPort.on('message', async g => {
    if (g < 0) return process.exit(0);
    const rand = seededRand(seed + ':' + g);
    const hands = deal(rand), dealer = boardDealer(g + 1), vul = boardVul(g + 1), auction = [];
    // ODD=1: one player (a different seat each board) bids as if it held another, random hand, like a human whose calls
    // don't match the system's meanings; the robots still read the auction by the system. DBL=1: every contract doubled
    // (DBL=2 redoubled), to test the play's scoring of undertricks.
    const liar = process.env.ODD ? SEATS[g % 4] : null, fake = liar ? deal(seededRand(seed + ':fake:' + g))[SEATS[(g + 1) % 4]] : null;
    while (!auctionOver(auction)) { const s = auctionTurn(dealer, auction); const r = B.botCall(s === liar ? fake : hands[s], s, dealer, auction, vul); auction.push(r.alert ? { call: r.call, by: s, alert: r.alert } : { call: r.call, by: s }); }
    const ct = finalContract(auction);
    if (ct && process.env.DBL && !ct.doubled) ct.doubled = +process.env.DBL;
    const res = {};
    if (ct && !(process.env.XONLY && !ct.doubled)) { // XONLY=1: only boards whose auction ended doubled (round 26)
      const heurOnly = variants.some(v => !/^n/.test(v)), base = heurOnly ? (await playOut(hands, auction, ct, vul, () => false)).decl : 0;
      const baseScore = scoreContract(ct, base, vul);
      const decl = s => sameSide(s, ct.declarer);
      const sel = {
        decl: s => decl(s),
        def: s => !decl(s),
        defnl: (s, i) => !decl(s) && i > 0,
        lead: (s, i) => i === 0,
        leadc: (s, i) => i === 0,
        leadct: (s, i) => i === 0,
        defc: s => !decl(s),
        defct: s => !decl(s),
      };
      const extra = { leadc: { lead: 'conv' }, leadct: { lead: 'conv', leadTol: 30 }, defc: { lead: 'conv' }, defct: { lead: 'conv', leadTol: 30 } };
      let cur = null;
      for (const v of variants) if (/^n/.test(v)) {
        if (!cur) cur = (await cached(['cur', g, CUR], () => playOut(hands, auction, ct, vul, () => true, seededRand(seed + ':cur:' + g), CUR))).decl;
        const [kind, name] = v.split('.'), X = NEW[name] || {};
        const nsel = { ndecl: (s, i) => decl(s) ? X : true, ndef: (s, i) => decl(s) ? true : X, nlead: (s, i) => i === 0 ? X : true, nplay: (s, i) => !decl(s) && i > 0 ? X : true }[kind];
        const r = await cached([kind, X, g, CUR], () => playOut(hands, auction, ct, vul, nsel, seededRand(seed + ':cur:' + g), CUR));
        const sign = kind === 'ndecl' ? 1 : -1;
        res[v] = { imp: sign * toImps(scoreContract(ct, r.decl, vul) - scoreContract(ct, cur, vul)), tr: sign * (r.decl - cur), dec: r.dec, ms: r.ms };
      }
      for (const v of variants) if (!/^n/.test(v)) {
        const r = await cached([v, g], () => playOut(hands, auction, ct, vul, sel[v], seededRand(seed + ':dd:' + v + ':' + g), extra[v]));
        const sign = v === 'decl' ? 1 : -1; // results for the side whose play changed
        res[v] = { imp: sign * toImps(scoreContract(ct, r.decl, vul) - baseScore), tr: sign * (r.decl - base), dec: r.dec, ms: r.ms };
      }
    }
    parentPort.postMessage({ g, res, hits: cache.hits }); cache.hits = 0;
  });
  (async () => {
    const mod = await WebAssembly.compile(fs.readFileSync(path.join(wasmDir, 'compiled.wasm')));
    solve = D.ddSolver(create, mod);
    parentPort.postMessage({ ready: true });
  })();
}
