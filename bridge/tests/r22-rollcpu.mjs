// (round 22) Cold-process CPU per robot card at a server table, for the rollout budget (js/bots.js botRollout).
// A fresh Node process imports the bundled src/game.js, runs src/warm.js's warm-up as the server's isolate does at
// start (WARM=0: none), then plays BOARDS boards with four robots (not local, as at a server table) and times each
// botPlay with process.cpuUsage (its own alarm on the server since round 21: the claim check runs in the alarm before;
// here claim checks are left out and every card is played). Rollout decisions (botPlay calls at a lead after trick 1
// with 8-12 cards left, the side's rollouts on) are reported apart from all cards.
// WARMROLL / WARMA / WARMN: warmRobots's boards with rollout leads / auctions / endgame nodes (src/warm.js defaults, as the server; WARMROLL=0: the warm-up before round 23; this test defaulted to WARMN=1500 before round 32).
// CPU=thread: the main thread's CPU time only (process.threadCpuUsage: leaves out V8's background compiler and GC threads).
// TOP=x: list the cards over x ms. ORD=1: print the rollout decisions' times in order (how long the code stays cold).
// Knobs: env ROLL_CARDS, ROLL_K, ROLL_NC, ROLL_WARM, ROLL_RAMP, ROLL_MAXLEFT, ROLL_POOL, BOT_OFF (comma list) set the globals of the same name.
// usage: node build.mjs && ROLL_CARDS=200 node tests/r22-rollcpu.mjs [seed=c1] [boards=30]
import { pathToFileURL } from 'node:url';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const [, , seed = 'c1', N = '30'] = process.argv;
for (const k of Object.keys(process.env)) if (/^ROLL_/.test(k)) globalThis[k] = +process.env[k]; // (round 29: every ROLL_* knob, e.g. ROLL_DD)
if (process.env.BOT_OFF != null) globalThis.BOT_OFF = process.env.BOT_OFF.split(',').filter(Boolean);
const G = await import(pathToFileURL(resolve(root, process.env.GAME || 'src/game.js')).href); // GAME=path: another bundle (round 24: budget variants)
const cpu = process.env.CPU === 'thread' ? () => { const u = process.threadCpuUsage(); return (u.user + u.system) / 1e3; } : () => { const u = process.cpuUsage(); return (u.user + u.system) / 1e3; };
let warmMs = 0;
if (process.env.WARM !== '0') { const { warmRobots } = await import(pathToFileURL(resolve(root, 'src/warm.js')).href); const a = cpu(); warmRobots(G, +(process.env.WARMB || 1), process.env.WARMN ? +process.env.WARMN : undefined, +(process.env.WARMA || 1), process.env.WARMROLL != null ? +process.env.WARMROLL : undefined, process.env.WARMC ? process.env.WARMC.split('/').map(Number) : undefined); warmMs = cpu() - a; }
const off = globalThis.BOT_OFF || ['trlead', 'holdup']; // (js/bots.js BOT_DEFAULT_OFF)
G.setMe({ id: 'h', name: 'H' });
const t = G.newTable({ name: 'cpu', priv: false, local: false });
for (const s of G.SEATS) t.seats[s] = { kind: 'robot' };
t.seed = 'rollcpu:' + seed;
const all = [], roll = [], end = []; // end: cards with 2-8 left that are not rollout leads (the endgame search's cards)
for (let b = 0; b < +N; b++) {
  G.startBoard(t);
  for (let k = 0; t.phase === 'auction' && k < 80; k++) { const s = G.turnSeat(t); const r = G.botCall(t.hands[s], s, t.dealer, t.auction, t.vul); G.A.call(t, s, r.call, r.alert); }
  if (t.phase !== 'play') { t.phase = 'done'; continue; }
  for (let i = 0; i < 52 && t.phase === 'play'; i++) {
    const s = G.turnSeat(t), tr = t.play.tricks, cur = tr.length && tr[tr.length - 1].cards.length < 4;
    const left = 13 - tr.filter(x => x.cards.length === 4).length;
    const d = t.contract.declarer, onDecl = s === d || s === G.partnerOf(d);
    const isRoll = !cur && tr.length > 0 && left >= 8 && left <= (+globalThis.ROLL_MAXLEFT || 12) && !off.includes('roll') && !off.includes(onDecl ? 'rolldecl' : 'rolldef');
    const a = cpu(); const c = G.botPlay(t, s); const dt = cpu() - a;
    all.push(dt); if (isRoll) roll.push(dt); else if (left <= 8 && left >= 2) end.push(dt);
    if (process.env.TOP && dt > +process.env.TOP) console.log(`${dt.toFixed(1)} ms board ${b} left ${left}${cur ? ' follow' : ' lead'}${isRoll ? ' roll' : ''}`);
    G.A.card(t, s, c);
  }
  t.phase = 'done';
}
const st = xs => { const s = xs.slice().sort((x, y) => x - y), q = p => s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : 0; return { n: s.length, med: +q(0.5).toFixed(2), p95: +q(0.95).toFixed(2), p99: +q(0.99).toFixed(2), max: +(s[s.length - 1] || 0).toFixed(1), over5: s.filter(x => x > 5).length, over10: s.filter(x => x > 10).length }; };
if (process.env.ORD) console.log('ORD ' + JSON.stringify((process.env.ORD === 'end' ? end : process.env.ORD === 'all' ? all : roll).map(x => +x.toFixed(2)))); // ORD=end / all: those cards instead
console.log(JSON.stringify({ seed, boards: +N, cards: +(globalThis.ROLL_CARDS || 0) || 'default', warmMs: +warmMs.toFixed(1), roll: st(roll), end: st(end), all: st(all) }));
