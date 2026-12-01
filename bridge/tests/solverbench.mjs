// Node-count and result dump of the claim solver (claimSolver in js/bots.js) for before/after checks of solver
// speed changes (round 21): seeded random deals played at random (legal cards) to 3-11 tricks left and 0-3 cards
// of the next trick, then value() and win(n) at fixed node budgets, and botEndgame-style runs of solves sharing
// the transposition table. Prints one line per solve (value or null, nodes) and a hash; with TIME=1 also µs per node.
// usage: node tests/solverbench.mjs [bots.js=js/bots.js] [positions=600] [dump-file]
//        node tests/solverbench.mjs a/bots.js b/bots.js [positions=600] [rounds=8]   (A/B: µs per node, min and median of
//        alternating rounds in one process, and whether the dumps are identical)
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
const require = createRequire(import.meta.url);
const ab = /\.js$/.test(process.argv[3] || '');
const [, , file = 'js/bots.js', fileB, N = '600', R = '8'] = ab ? process.argv : [, , process.argv[2], null, process.argv[3], process.argv[4]];
const out = ab ? null : process.argv[4];
const E = require('../js/engine.js');
const Bs = [require(resolve(file))];
if (ab) { // a second copy of the module (and of engine.js through it) needs its own require cache entry
  Bs.push(require(resolve(fileB)));
}
const rand = E.seededRand('solverbench');
const ri = n => Math.floor(rand() * n);
const bits = m => { let n = 0; while (m) { m &= m - 1; n++; } return n; };
function position(left, extra) {
  const hands = E.deal(rand), h = new Array(16).fill(0), CS = { S: 0, H: 1, D: 2, C: 3 };
  for (let i = 0; i < 4; i++) for (const c of hands[E.SEATS[i]]) h[i * 4 + CS[c[0]]] |= 1 << E.rankOf(c);
  const trump = ri(5) - 1;
  let leader = ri(4), cur = [];
  const playOne = s => { // a random legal card, a little biased to high cards
    const led = cur.length ? cur[0][1] : -1, opts = [];
    for (let su = 0; su < 4; su++) { if (led >= 0 && h[s * 4 + led] && su !== led) continue; for (let m = h[s * 4 + su]; m; m &= m - 1) opts.push([su, 31 - Math.clz32(m & -m)]); }
    const [su, r] = opts[ri(opts.length)]; h[s * 4 + su] ^= 1 << r; cur.push([s, su, r]);
  };
  const winner = () => { let w = 0; for (let j = 1; j < 4; j++) if (cur[j][1] === cur[w][1] ? cur[j][2] > cur[w][2] : cur[j][1] === trump) w = j; return cur[w][0]; };
  for (let tr = 0; tr < 13 - left; tr++) { cur = []; for (let k = 0; k < 4; k++) playOne((leader + k) & 3); leader = winner(); }
  cur = []; for (let k = 0; k < extra; k++) playOne((leader + k) & 3);
  return { h, trump, leader, cur };
}
// the tasks first (seeded), then the solves
const tasks = [];
for (let p = 0; p < +N; p++) {
  const left = 3 + (p % 9), extra = ri(4), pos = position(left, extra), side = ri(2);
  const budget = [6000, 20000, 100000][p % 3], n = 1 + ri(left), lays = [];
  if (p % 4 === 0) { // solves sharing the transposition table (as botEndgame): other layouts of the same position
    for (let q = 0; q < 6; q++) {
      const P2 = { h: pos.h.slice(), trump: pos.trump, leader: pos.leader, cur: pos.cur.slice() };
      const x = side ^ 1, sx = ri(4), sy = ri(4); // swap a card between the two hands of the other side, keeping lengths
      const mx = P2.h[x * 4 + sx], my = P2.h[((x + 2) & 3) * 4 + sy];
      if (mx && my) { const bx = mx & -mx, by = 1 << (31 - Math.clz32(my)); if (sx !== sy || !(P2.h[x * 4 + sy] & by)) { P2.h[x * 4 + sx] ^= bx; P2.h[((x + 2) & 3) * 4 + sx] |= bx; P2.h[((x + 2) & 3) * 4 + sy] ^= by; P2.h[x * 4 + sy] |= by; } }
      lays.push(P2);
    }
  }
  tasks.push({ p, left, extra, pos, side, budget, n, lays });
}
const now = () => performance.now();
function run(B) {
  const lines = [];
  let tNodes = 0, tMs = 0, a;
  for (const { p, left, extra, pos, side, budget, n, lays } of tasks) {
    a = now();
    const S = B.claimSolver(pos, side, budget), v = S.value();
    tMs += now() - a; tNodes += S.nodes();
    lines.push(`${p} L${left}+${extra} s${side} b${budget} v=${v} n=${S.nodes()}`);
    a = now();
    const S2 = B.claimSolver(pos, side, budget >> 2), w = S2.win(n);
    tMs += now() - a; tNodes += S2.nodes();
    lines.push(`${p} win${n} ${w} n=${S2.nodes()}`);
    if (lays.length) {
      const share = {}; let res = '';
      a = now();
      for (const P2 of lays) { const S3 = B.claimSolver(P2, side, 4000, share), v3 = S3.value(); tNodes += S3.nodes(); res += `${v3}:${S3.nodes()},`; }
      tMs += now() - a;
      lines.push(`${p} share ${res}`);
    }
  }
  return { txt: lines.join('\n') + '\n', tNodes, tMs };
}
const hash = txt => createHash('sha256').update(txt).digest('hex').slice(0, 12);
if (!ab) {
  const { txt, tNodes, tMs } = run(Bs[0]);
  if (out) writeFileSync(out, txt);
  console.log(`solverbench ${file} positions ${N} hash ${hash(txt)} nodes ${tNodes}` + (process.env.TIME ? ` ms ${tMs.toFixed(0)} µs/node ${(1000 * tMs / tNodes).toFixed(4)}` : ''));
} else {
  const T = [[], []], H = ['', ''];
  for (let r = 0; r < +R; r++) for (const j of (r & 1 ? [1, 0] : [0, 1])) { const x = run(Bs[j]); H[j] = hash(x.txt); T[j].push(1000 * x.tMs / x.tNodes); }
  const st = a => { const s = a.slice().sort((x, y) => x - y); return `min ${s[0].toFixed(4)} med ${s[s.length >> 1].toFixed(4)}`; };
  console.log(`A ${file}: µs/node ${st(T[0])} hash ${H[0]}\nB ${fileB}: µs/node ${st(T[1])} hash ${H[1]}\n${H[0] === H[1] ? 'dumps identical' : 'DUMPS DIFFER'}`);
}
