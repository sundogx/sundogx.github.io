// Round 26 (doubled26): copy of round 24's tests/r24-ddtime.js plus XONLY=1 (only boards whose auction ended doubled).
// Round 24 (pagedd24): time of the page robots' card decisions with the page's budget (RobotDD in js/analysis.js:
// ms 1500, hardMs 1900, consMs 30% of ms), current options A against new options B, at every robot decision of boards
// played out by A. SLOW=4 simulates a device 4x slower: the clock the sampler reads runs 4x fast (performance.now),
// so every measured time and every budget decision is as on that device (times reported in its milliseconds).
// Usage: SLOW=4 NEW='{"k":48,"kSoft":24,"softMs":375}' node tests/r24-ddtime.js [boards=10] [seed=r24t]
const path = require('path'), fs = require('fs');
const SLOW = +process.env.SLOW || 1;
if (SLOW !== 1) { const now = performance.now.bind(performance); globalThis.performance = { now: () => now() * SLOW }; }
Object.assign(globalThis, require('../js/engine.js'));
const B = require('../js/bots.js'); globalThis.shown = B.shown;
const D = require('../js/ddplay.js');
const create = require(path.join(__dirname, '..', 'js', 'wasm', 'compiled.js'));
const N = +process.argv[2] || 10, seed = process.argv[3] || 'r24t';
const NEW = JSON.parse(process.env.NEW || '{}');
const CUR = { k: 24, minK: 8, ms: 1500, hardMs: 1900, lead: 'conv', leadTol: 30,
  declarer: { pool: 96, weigh: 1, wOpp: 0.8, relax: 0.05, stop: 1 }, defender: { pool: 96, weigh: 1, wOpp: 0.8, wPart: 0.8, relax: 0.05, stop: 1 } };
const NEWO = { ...CUR, ...NEW };
(async () => {
  const mod = await WebAssembly.compile(fs.readFileSync(path.join(__dirname, '..', 'js', 'wasm', 'compiled.wasm')));
  const solve = D.ddSolver(create, mod);
  const st = { a: [], b: [], an: 0, bn: 0, as: 0, bs: 0, same: 0, n: 0 };
  for (let g = 0; g < N; g++) {
    const rand = seededRand(seed + ':' + g), hands = deal(rand), dealer = boardDealer(g + 1), vul = boardVul(g + 1), auction = [];
    while (!auctionOver(auction)) { const s = auctionTurn(dealer, auction); auction.push({ call: B.botCall(hands[s], s, dealer, auction, vul).call, by: s }); }
    const ct = finalContract(auction); if (!ct || (process.env.XONLY && !ct.doubled)) continue;
    const t = { hands, auction, contract: ct, vul, play: { tricks: [] } };
    for (let i = 0; i < 52; i++) {
      const s = playTurn(t.play, ct), prefer = B.botPlay(t, s);
      let card = prefer;
      if (i > 0) { // the opening lead is js/leads.js's (unchanged)
        const v = D.ddView(t, s, CUR);
        if (D.ddWorthIt(v)) {
          const t0 = performance.now(), a = await D.ddChoose(v, solve, { ...CUR, prefer, rand: seededRand(seed + ':' + g + ':' + i) }), t1 = performance.now();
          const b = await D.ddChoose(D.ddView(t, s, NEWO), solve, { ...NEWO, prefer, rand: seededRand(seed + ':' + g + ':' + i) }), t2 = performance.now();
          st.a.push(t1 - t0); st.b.push(t2 - t1); st.n++;
          if (!a) st.an++; else st.as += a.samples; if (!b) st.bn++; else st.bs += b.samples;
          if (a && b && a.card === b.card) st.same++;
          if (a) card = a.card;
        }
      }
      applyPlay(t.play, ct, s, card);
    }
  }
  const q = (xs, p) => { const y = xs.slice().sort((u, v) => u - v); return y[Math.min(y.length - 1, Math.floor(p * y.length))]; };
  const mean = xs => xs.reduce((u, v) => u + v, 0) / xs.length;
  for (const k of ['a', 'b']) console.log(`${k === 'a' ? 'current' : 'new    '} SLOW ${SLOW}: ${st.n} decisions, ms mean ${mean(st[k]).toFixed(0)} p50 ${q(st[k], 0.5).toFixed(0)} p90 ${q(st[k], 0.9).toFixed(0)} p99 ${q(st[k], 0.99).toFixed(0)} max ${Math.max(...st[k]).toFixed(0)}; given up ${st[k + 'n']}; layouts ${(st[k + 's'] / (st.n - st[k + 'n'])).toFixed(1)} a decision`);
  console.log(`same card ${st.same}/${st.n}`);
})();
