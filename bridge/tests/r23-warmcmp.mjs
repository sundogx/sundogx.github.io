// (round 23 warm23) Compares rollout-lead CPU between configurations of tests/r22-rollcpu.mjs on a busy machine.
// Each (config, seed) runs REP fresh processes (default 3); the decisions are the same in each, so the time of each
// rollout decision is the minimum over the processes (drops the time other jobs took the CPU). Prints, per config,
// the rollout decisions' median, p95, p99, max, counts over 5 and 10 ms, and the same for an isolate's first 30 tries
// and the rest.
// CFGS='name:K=V,K=V;name2:...' (env for r22-rollcpu.mjs: ROLL_WARM, ROLL_RAMP, WARMROLL, WARMA, CPU=thread ...)
// usage: CFGS='old:WARMROLL=0;new:ROLL_WARM=0,ROLL_RAMP=0' node tests/r23-warmcmp.mjs c1 c2 c3 c4 c5 c6
import { execFileSync } from 'node:child_process';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const seeds = process.argv.slice(2).length ? process.argv.slice(2) : ['c1', 'c2', 'c3', 'c4', 'c5', 'c6'];
const cfgs = (process.env.CFGS || 'default:').split(';').map(c => { const [n, kv = ''] = c.split(':'); return [n, Object.fromEntries(kv.split(',').filter(Boolean).map(x => x.split('=')))]; });
const REP = +(process.env.REP || 3), NB = process.env.NB || '30';
const res = Object.fromEntries(cfgs.map(([n]) => [n, []]));
for (const s of seeds) for (const [n, e] of cfgs) {
  let xs = null, warm = [];
  for (let r = 0; r < REP; r++) {
    const out = execFileSync('node', ['--no-warnings', 'tests/r22-rollcpu.mjs', s, NB], { cwd: root, env: { ...process.env, ORD: process.env.ORD || '1', ...e }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    const ys = JSON.parse(out.split('\n').find(l => l.startsWith('ORD ')).slice(4));
    warm.push(JSON.parse(out.split('\n').filter(l => l.startsWith('{')).pop()).warmMs);
    xs = xs ? xs.map((x, i) => Math.min(x, ys[i])) : ys;
  }
  res[n].push({ s, xs, warm: Math.min(...warm) });
}
const st = xs => { const s = xs.slice().sort((a, b) => a - b), q = p => s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : 0; return { n: s.length, med: q(0.5), p95: q(0.95), p99: q(0.99), max: s[s.length - 1] || 0, over5: s.filter(x => x > 5).length, over10: s.filter(x => x > 10).length }; };
for (const [n, R] of Object.entries(res)) {
  console.log(JSON.stringify({ cfg: n, warmMs: R.map(r => r.warm), all: st(R.flatMap(r => r.xs)), first30: st(R.flatMap(r => r.xs.slice(0, 30))), rest: st(R.flatMap(r => r.xs.slice(30))) }));
}
