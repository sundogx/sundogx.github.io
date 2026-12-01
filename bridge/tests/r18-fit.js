// Round 18 (play18): offline fits of the heuristic robot's suit-choice weights (BOT_DLEAD_W, BOT_SWITCH_W) on dumps
// from tests/r18-hfdump.js, evaluated on a held-out dump by the choice each set of weights makes.
// Usage: node tests/r18-fit.js train.jsonl test.jsonl kind(lead|switch) st(NT|suit) [Y=dd|roll|mix|idd|iroll|imix]
// Env: LAM=list of ridge lambdas; SM=1 also runs the softmax (expected value) fit; OUT=file writes the best weights.
const fs = require('fs');
Object.assign(globalThis, require('../js/engine.js'));
const B = require('../js/bots.js');
const [trainF, testF, kind = 'lead', st = 'suit'] = process.argv.slice(2);
const YK = process.argv[6] || 'mix';
const LD = require('../js/leads.js');
const names = kind === 'olead' ? LD.LEAD_FEATURES : B.botFeatureNames(kind);
const SC = kind === 'olead' ? 1 : 10; // the weights' scale in the source (bots.js: x10)
const CUR = kind === 'olead' ? (st === 'N' ? LD.LEAD_WB.N : LD.LEAD_W.S).slice() : (() => { const src = fs.readFileSync(__dirname + '/../js/bots.js', 'utf8'); const nm = { lead: 'BOT_DLEAD_W', switch: 'BOT_SWITCH_W', discard: 'BOT_DISCARD_W', follow: 'BOT_FOLLOW_W' }[kind]; const m = src.match(new RegExp(`const ${nm} = (\\{.*\\});`)); return eval('(' + m[1] + ')')[st] || names.map(() => 0); })();

function load(f) {
  const out = [];
  for (const line of fs.readFileSync(f, 'utf8').split('\n')) {
    if (!line) continue; const r = JSON.parse(line);
    if (r.kind !== kind || r.st !== st) continue;
    if (process.env.MAXI && r.i >= +process.env.MAXI) continue;
    if (process.env.NEEDSD && r.opts[0].sd === undefined) continue;
    out.push(r);
  }
  return out;
}
// the chooser's score of an option: tricks (dd: double dummy, roll: play-out) or IMPs against the current choice
const declSeat = 'N';
function scoreOf(r, tricks) { // tricks: the chooser's side's total
  const ct = { level: r.level, strain: r.strain, doubled: r.dbl, declarer: declSeat };
  const dt = r.side === 'decl' ? tricks : 13 - tricks;
  const sc = scoreContract(ct, dt, r.vul ? 'Both' : 'None');
  return r.side === 'decl' ? sc : -sc;
}
function targets(r) {
  const cur = r.opts.find(o => o.cur) || r.opts[0];
  for (const o of r.opts) {
    const tdd = r.won + o.dd, troll = o.roll;
    o.y = {
      dd: tdd, roll: troll, mix: (tdd + troll) / 2,
      idd: toImps(scoreOf(r, tdd) - scoreOf(r, r.won + cur.dd)),
      iroll: toImps(scoreOf(r, troll) - scoreOf(r, cur.roll)),
    };
    o.y.imix = (o.y.idd + o.y.iroll) / 2;
    if (/^w/.test(YK)) { const a = parseFloat(YK.slice(1)); o.y[YK] = a * tdd + (1 - a) * troll; } // wA: A * dd + (1 - A) * roll
    if (o.sd !== undefined) { o.y.sd = r.won + o.sd; o.y.isd = scoreOf(r, r.won + o.sd) - scoreOf(r, r.won + cur.sd); } // (isd: points, smooth)

  }
}
let train = load(trainF), test = testF === trainF ? null : load(testF);
if (!test && process.env.ALL) test = train; // ALL=1: fit on every decision (the test figures are then in-sample)
else if (!test) { test = train.filter(r => r.g % 2); train = train.filter(r => r.g % 2 === 0); } // the same file: even boards train, odd test
train.forEach(targets); test.forEach(targets);
// EXPAND=ctx: base features plus base x (early, slack<=0, slack>=2); EXPAND=pair: also all pairwise products
const d0 = names.length;
if (process.env.EXPAND) for (const r of [...train, ...test]) {
  const trick = Math.floor(r.i / 4), rem = 13 - trick, need = r.side === 'decl' ? r.level + 6 - r.won : 8 - r.level - r.won, slack = rem - need;
  const ctx = [trick <= 2 ? 1 : 0, slack <= 0 ? 1 : 0, slack >= 2 ? 1 : 0];
  for (const o of r.opts) {
    const b = o.f.slice(0, d0), x = b.slice();
    for (const c of ctx) for (const v of b) x.push(c * v);
    if (process.env.EXPAND === 'pair') for (let i = 0; i < d0; i++) for (let j = i + 1; j < d0; j++) x.push(b[i] * b[j]);
    o.f = x;
  }
}
const d = train[0].opts[0].f.length;
const dot = (f, w) => { let s = 0; for (let i = 0; i < d; i++) s += f[i] * w[i]; return s; };

function evalW(rs, w, label) {
  // the mean gain of w's choice against the current choice, per decision, in every target (and its SE for idd/iroll)
  const acc = {}; let changed = 0;
  for (const k of ['dd', 'roll', 'idd', 'iroll', 'sd']) acc[k] = { s: 0, s2: 0 };
  for (const r of rs) {
    let bi = 0, bs = -1e9; r.opts.forEach((o, i) => { const v = dot(o.f, w); if (v > bs + 1e-9) { bs = v; bi = i; } });
    const cur = r.opts.find(o => o.cur) || r.opts[0], o = r.opts[bi];
    if (o !== cur) changed++;
    for (const k in acc) { const x = (o.y[k] - cur.y[k]) || 0; acc[k].s += x; acc[k].s2 += x * x; }
  }
  const n = rs.length, f = k => { const m = acc[k].s / n, se = Math.sqrt(Math.max(0, acc[k].s2 / n - m * m) / n); return `${m >= 0 ? '+' : ''}${m.toFixed(4)}±${se.toFixed(4)}`; };
  console.log(`${label.padEnd(26)} n ${n} changed ${(100 * changed / n).toFixed(1)}%  dd ${f('dd')}  roll ${f('roll')}  idd ${f('idd')}  iroll ${f('iroll')}  sd ${f('sd')}`);
  return acc;
}
function ridge(rs, lam, w0) { // ridge toward w0 on within-decision differences
  const XtX = Array.from({ length: d }, () => new Array(d).fill(0)), Xty = new Array(d).fill(0);
  for (const r of rs) {
    const k = r.opts.length, mf = new Array(d).fill(0); let my = 0;
    for (const o of r.opts) { for (let i = 0; i < d; i++) mf[i] += o.f[i] / k; my += o.y[YK] / k; }
    for (const o of r.opts) {
      const x = o.f.map((v, i) => v - mf[i]), y = o.y[YK] - my;
      for (let i = 0; i < d; i++) { Xty[i] += x[i] * y; for (let j = 0; j < d; j++) XtX[i][j] += x[i] * x[j]; }
    }
  }
  for (let i = 0; i < d; i++) { XtX[i][i] += lam; Xty[i] += lam * (w0 ? w0[i] : 0); }
  return solve(XtX, Xty);
}
function solve(A, b) {
  const n = b.length, M = A.map((r, i) => [...r, b[i]]);
  for (let i = 0; i < n; i++) {
    let p = i; for (let j = i + 1; j < n; j++) if (Math.abs(M[j][i]) > Math.abs(M[p][i])) p = j;
    [M[i], M[p]] = [M[p], M[i]];
    if (Math.abs(M[i][i]) < 1e-12) continue;
    for (let j = i + 1; j < n; j++) { const f = M[j][i] / M[i][i]; for (let k = i; k <= n; k++) M[j][k] -= f * M[i][k]; }
  }
  const x = new Array(n).fill(0);
  for (let i = n - 1; i >= 0; i--) { if (Math.abs(M[i][i]) < 1e-12) continue; let s = M[i][n]; for (let j = i + 1; j < n; j++) s -= M[i][j] * x[j]; x[i] = s / M[i][i]; }
  return x;
}
// softmax policy: maximise the expected target under p ~ exp(score / T), L2 toward w0
function softfit(rs, w0, T, lam, iters = 300) {
  const w = w0.slice(), m = new Array(d).fill(0), v = new Array(d).fill(0), lr = 0.05;
  for (let it = 1; it <= iters; it++) {
    const g = new Array(d).fill(0);
    for (const r of rs) {
      const sc = r.opts.map(o => dot(o.f, w) / T), mx = Math.max(...sc), e = sc.map(x => Math.exp(x - mx)), Z = e.reduce((a, b) => a + b, 0);
      const p = e.map(x => x / Z), fb = new Array(d).fill(0); let yb = 0;
      r.opts.forEach((o, j) => { yb += p[j] * o.y[YK]; for (let i = 0; i < d; i++) fb[i] += p[j] * o.f[i]; });
      r.opts.forEach((o, j) => { const c = p[j] * (o.y[YK] - yb) / T; for (let i = 0; i < d; i++) g[i] += c * (o.f[i] - fb[i]); });
    }
    for (let i = 0; i < d; i++) {
      const gi = g[i] / rs.length - lam * (w[i] - w0[i]);
      m[i] = 0.9 * m[i] + 0.1 * gi; v[i] = 0.999 * v[i] + 0.001 * gi * gi;
      w[i] += lr * (m[i] / (1 - 0.9 ** it)) / (Math.sqrt(v[i] / (1 - 0.999 ** it)) + 1e-8);
    }
  }
  return w;
}
const fmtW = w => "[" + w.map(x => +(x).toFixed(+process.env.DEC || 2)).join(', ') + ']';
console.log(`${kind} ${st}: train ${train.length}, test ${test.length} decisions; target ${YK}`);
const cur = CUR.slice(); while (cur.length < d) cur.push(0);
evalW(test, cur, 'current (test)');
const res = [];
for (const lam of (process.env.LAM || '5,50,500,5000').split(',').map(Number)) {
  const w = ridge(train, lam).map(x => x * SC);
  res.push([`ridge lam ${lam}`, w]);
  const wr = ridge(train, lam, cur.map(x => x / SC)).map(x => x * SC);
  res.push([`ridge->cur lam ${lam}`, wr]);
}
if (process.env.SM) for (const T of [0.5, 1, 2]) for (const lam of [0.001, 0.01]) res.push([`soft T${T} l${lam}`, softfit(train, cur, T, lam)]);
for (const [lb, w] of res) { evalW(train, w, lb + ' (train)'); evalW(test, w.map(x => +x.toFixed(+process.env.DEC || 2)), lb + ' (test)'); }
if (process.env.SHOW) for (const [lb, w] of res) console.log(lb, fmtW(w));
if (process.env.OUT) fs.writeFileSync(process.env.OUT, JSON.stringify(Object.fromEntries(res.map(([lb, w]) => [lb, w.map(x => +x.toFixed(1))]))));
