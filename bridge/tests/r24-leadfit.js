// Round 24 (leads24): where botLead loses against double dummy, and a refit of its weights by the choice itself.
//   node tests/r24-leadfit.js slices <file.jsonl>[,..]          botLead's loss against the best lead, by category
//   node tests/r24-leadfit.js fit <train>[,..] <test>[,..] [kind=S|N] [passes=3] [ext=0|1]
//      coordinate search of the weights maximising the DD IMPs of the argmax lead on train (start: shipped weights),
//      evaluated on test against botLead. Prints the weights.
// Files: node tests/leadsim.js gen F N SEED 4 0 0 (true DD result of every lead).
const R = require('path').join(__dirname, '../js/');
Object.assign(globalThis, require(R + 'engine.js')); const B = require(R + 'bots.js'); globalThis.shown = B.shown;
const D = require(R + 'ddplay.js'); Object.assign(globalThis, D); const L = require(R + 'leads.js');
const fs = require('fs');
const load = fl => fl.split(',').flatMap(f => fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map(JSON.parse)).filter(r => r.ct && r.actual);
const EXT = (L.LEAD_EXT || []);
function prep(r) {
  if (r._p) return r._p;
  const ctx = L.leadContext(r.hand, r.auction, r.ct, r.leader, r.vul);
  const cands = L.leadCards(r.hand, r.ct.strain);
  const xs = cands.map(c => L.leadFeatures(r.hand, c[0], r.auction, r.ct, r.leader, ctx));
  const sc = cands.map(c => -scoreContract(r.ct, 13 - r.actual[c], r.vul));
  const lv = r.ct.level, kind = r.ct.strain === 'N' ? 'N' : 'S';
  const game = lv >= 6 ? 'slam' : (lv >= 3 && r.ct.strain === 'N') || (lv >= 4 && 'HS'.includes(r.ct.strain)) || lv >= 5 ? 'game' : 'part';
  const bot = L.botLead(r.hand, r.auction, r.ct, r.leader, r.vul);
  const bi = cands.indexOf(bot);
  return r._p = { cands, xs, sc, kind, game, dbl: !!r.ct.doubled, bi, bot };
}
const imp = (p, a, b) => toImps(Math.round(p.sc[a] - p.sc[b]));
function holding(r, card) {
  const s = card[0], cs = r.hand.filter(c => c[0] === s).sort((a, b) => rankOf(b) - rankOf(a)), Lg = cs.length, rk = cs.map(rankOf);
  const tr = r.ct.strain !== 'N' && s === r.ct.strain;
  if (tr) return 'trump';
  if (Lg === 1) return rk[0] >= 9 ? 'singHon' : 'single';
  if (Lg === 2) return rk[0] >= 9 ? (rk[0] - rk[1] === 1 ? 'dblSeq' : 'dblHon') : 'dblSmall';
  if (rk[0] >= 9 && rk[0] - rk[1] === 1) return 'seq';
  if (cs.some(c => c[1] === 'A')) return 'Ax+';
  if (rk[0] >= 9) return Lg >= 4 ? 'honLong' : 'hon3';
  return Lg >= 4 ? 'smallLong' : 'small3';
}
function stat() { return { n: 0, s: 0, s2: 0, ch: 0 }; }
function add(a, d) { a.n++; a.s += d; a.s2 += d * d; if (d) a.ch++; }
function fmt(a, N) { const m = a.s / a.n, se = Math.sqrt(Math.max(0, a.s2 / a.n - m * m) / a.n); return `n ${String(a.n).padStart(6)}  mean ${m.toFixed(3)} ± ${se.toFixed(3)}  total/board ${(a.s / N).toFixed(4)}`; }

const cmd = process.argv[2];
if (cmd === 'slices') {
  const recs = load(process.argv[3]), N = recs.length;
  const sl = {};
  const A = k => sl[k] || (sl[k] = stat());
  for (const r of recs) {
    const p = prep(r); let best = 0; p.sc.forEach((s, i) => { if (s > p.sc[best]) best = i; });
    const loss = imp(p, best, p.bi), tl = r.actual[p.cands[best]] - r.actual[p.bot]; // IMP loss of botLead vs the best lead
    A('all').n; add(A('all'), loss);
    add(A('kind ' + p.kind + ' ' + p.game + (p.dbl ? 'X' : '')), loss);
    add(A('kind ' + p.kind), loss);
    add(A('led ' + p.kind + ' ' + holding(r, p.bot)), loss);
    add(A('lvl ' + r.ct.level + r.ct.strain.replace(/[CD]/, 'm').replace(/[HS]/, 'M')), loss);
  }
  console.log('boards', N, ' (IMP loss of botLead against the best lead, DD)');
  for (const k of Object.keys(sl).sort()) console.log(k.padEnd(22), fmt(sl[k], N));
} else if (cmd === 'fit') {
  const train = load(process.argv[3]), test = load(process.argv[4]);
  const kind = process.argv[5] || 'S', passes = +process.argv[6] || 3;
  const tr = train.filter(r => prep(r).kind === kind), te = test.filter(r => prep(r).kind === kind);
  const F = L.LEAD_FEATURES.length, base = kind === 'N' ? L.LEAD_WB.N : (L.LEAD_WB.S || L.LEAD_W.S);
  const W0 = L.LEAD_FEATURES.map((_, i) => base[i] || 0);
  const only = +(process.env.EXTONLY || 0); // 1: search only the round-24 features (index >= 25)
  // value of weights on a set: total IMPs vs botLead
  const val = (recs, W) => { let s = 0, s2 = 0; for (const r of recs) { const p = r._p; let bj = 0, bv = -1e9; for (let j = 0; j < p.xs.length; j++) { let v = 0; const x = p.xs[j]; for (let i = 0; i < F; i++) v += x[i] * W[i]; if (v > bv + 1e-12) { bv = v; bj = j; } } const d = imp(p, bj, p.bi); s += d; s2 += d * d; } const n = recs.length, m = s / n; return { m, se: Math.sqrt(Math.max(0, s2 / n - m * m) / n), s }; };
  let W = W0.slice(), cur = val(tr, W).s;
  console.log(kind, 'train', tr.length, 'test', te.length, 'start train', (cur / tr.length).toFixed(4), 'test', JSON.stringify(val(te, W)));
  const steps = [-0.4, -0.2, -0.1, -0.05, 0.05, 0.1, 0.2, 0.4];
  for (let pass = 0; pass < passes; pass++) {
    for (let i = only ? 25 : 0; i < F; i++) {
      let bestD = 0, bestS = cur;
      for (const d of steps) { const w = W.slice(); w[i] += d * (kind === 'N' ? 2 : 1); const s = val(tr, w).s; if (s > bestS + (+process.env.TH || 10)) { bestS = s; bestD = d * (kind === 'N' ? 2 : 1); } }
      if (bestD) { W[i] += bestD; cur = bestS; }
    }
    const t = val(te, W);
    console.log('pass', pass, 'train', (cur / tr.length).toFixed(4), 'test', t.m.toFixed(4), '±', t.se.toFixed(4));
  }
  console.log(JSON.stringify(W.map(x => +x.toFixed(3))));
  console.log(L.LEAD_FEATURES.map((n, i) => `${n} ${W0[i]}->${W[i].toFixed(2)}`).join(', '));
}
if (cmd === 'soft') {
  // node tests/r24-leadfit.js soft <train> <test> kind beta lambda [iters=300]: gradient ascent of the expected DD IMPs of a
  // softmax(beta * W.x) lead choice, ridge toward the shipped weights; evaluates the argmax on test against botLead.
  const train = load(process.argv[3]), test = load(process.argv[4]);
  const kind = process.argv[5] || 'S', beta = +process.argv[6] || 10, lambda = +process.argv[7] || 0.01, iters = +process.argv[8] || 300;
  const tr = train.filter(r => prep(r).kind === kind), te = test.filter(r => prep(r).kind === kind);
  const F = L.LEAD_FEATURES.length, base = kind === 'N' ? L.LEAD_WB.N : (L.LEAD_WB.S || L.LEAD_W.S);
  const W0 = L.LEAD_FEATURES.map((_, i) => base[i] || 0), W = W0.slice();
  const mask = L.LEAD_FEATURES.map((n, i) => process.env.MASK ? process.env.MASK.split(',').includes(n) : true);
  const val = (recs, W) => { let s = 0, s2 = 0; for (const r of recs) { const p = r._p; let bj = 0, bv = -1e9; for (let j = 0; j < p.xs.length; j++) { let v = 0; const x = p.xs[j]; for (let i = 0; i < F; i++) v += x[i] * W[i]; if (v > bv + 1e-12) { bv = v; bj = j; } } const d = imp(p, bj, p.bi); s += d; s2 += d * d; } const n = recs.length, m = s / n; return { m: +m.toFixed(4), se: +Math.sqrt(Math.max(0, s2 / n - m * m) / n).toFixed(4) }; };
  for (const r of tr) { const p = r._p; p.iv = p.sc.map((s, j) => imp(p, j, p.bi)); }
  const m = Array(F).fill(0), v2 = Array(F).fill(0), lr = +process.env.LR || 0.01;
  for (let it = 1; it <= iters; it++) {
    const g = Array(F).fill(0); let E = 0;
    for (const r of tr) {
      const p = r._p, sc = p.xs.map(x => { let v = 0; for (let i = 0; i < F; i++) v += x[i] * W[i]; return beta * v; });
      const mx = Math.max(...sc), e = sc.map(s => Math.exp(s - mx)), Z = e.reduce((a, b) => a + b, 0), pr = e.map(x => x / Z);
      const ev = pr.reduce((a, q, j) => a + q * p.iv[j], 0); E += ev;
      p.xs.forEach((x, j) => { const c = beta * pr[j] * (p.iv[j] - ev); for (let i = 0; i < F; i++) if (x[i]) g[i] += c * x[i]; });
    }
    for (let i = 0; i < F; i++) {
      if (!mask[i]) continue;
      const gi = g[i] / tr.length - 2 * lambda * (W[i] - W0[i]);
      m[i] = 0.9 * m[i] + 0.1 * gi; v2[i] = 0.999 * v2[i] + 0.001 * gi * gi;
      W[i] += lr * (m[i] / (1 - 0.9 ** it)) / (Math.sqrt(v2[i] / (1 - 0.999 ** it)) + 1e-8);
    }
    if (it % 100 === 0 || it === iters) console.log('iter', it, 'E', (E / tr.length).toFixed(4), 'train', JSON.stringify(val(tr, W)), 'test', JSON.stringify(val(te, W)));
  }
  console.log(JSON.stringify(W.map(x => +x.toFixed(3))));
  console.log(L.LEAD_FEATURES.map((n, i) => Math.abs(W[i] - W0[i]) > 0.02 ? `${n} ${W0[i]}->${W[i].toFixed(2)}` : '').filter(Boolean).join(', '));
}
