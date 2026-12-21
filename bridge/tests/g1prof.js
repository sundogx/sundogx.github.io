// g1: botPlay CPU on the same positions with HX off / on (env HX_ON, default ROLL_HXPEN=1), alternating order;
// per cards left: decisions, off ms, on ms, bpHx ms, botPlayH calls, cache hits, layouts evaluated. Play follows the off card.
Object.assign(globalThis, require('../js/engine.js'));
const B = require(process.env.NEW ? require('path').resolve(process.env.NEW) : '../js/bots.js');
// the off side: its own copy of the module (OFFMOD, default js/bots-cmp.js = a copy of js/bots.js made by this script), so the two replay caches stay apart
const fs = require('fs'), path = require('path'); const OFFMOD = path.resolve(process.env.OFFMOD || 'js/bots-cmp.js'); if (!process.env.OFFMOD) fs.copyFileSync(path.resolve(process.env.NEW || 'js/bots.js'), OFFMOD);
const BO = require(OFFMOD);
const N = +process.argv[2] || 40, seed = process.argv[3] || 'g1prof';
const ON = (process.env.HX_ON || 'ROLL_HXPEN=1').split(' ').filter(Boolean).map(x => x.split('='));
const OFFK = (process.env.HX_OFF || '').split(' ').filter(Boolean).map(x => x.split('='));
const set = (kv, on) => { for (const [k, v] of kv) { if (on) globalThis[k] = k === 'BOT_OFF' ? v.split(',') : v; else delete globalThis[k]; } };
const cpu = () => { const u = process.threadCpuUsage ? process.threadCpuUsage() : process.cpuUsage(); return (u.user + u.system) / 1000; };
const tm = (t, s, kv, M = B) => { set(kv, true); globalThis.BOT_EXP = ['end']; const c0 = cpu(); const c = M.botPlay(t, s); const u = cpu() - c0; set(kv, false); return [c, u]; };
const agg = {}; const A = k => agg[k] || (agg[k] = { n: 0, off: 0, on: 0, hxms: 0, h: 0, hit: 0, lays: 0, calls: 0, diff: 0, offs: [], ons: [] });
const hs = () => ({ ...B.botHxStats() });
for (let g = 0; g < N; g++) {
  const rand = seededRand(seed + ':' + g);
  const hands = deal(rand), dealer = boardDealer(g + 1), vul = boardVul(g + 1), auction = [];
  while (!auctionOver(auction)) { const s = auctionTurn(dealer, auction); const r = B.botCall(hands[s], s, dealer, auction, vul); auction.push(r.alert ? { call: r.call, by: s, alert: r.alert } : { call: r.call, by: s }); }
  const ct = finalContract(auction); if (!ct) continue;
  const t = { hands, auction, contract: ct, vul, play: { tricks: [] } };
  for (let i = 0; i < 52; i++) {
    const s = playTurn(t.play, ct), left = 13 - Math.floor(i / 4);
    if (process.env.PROF_MAXL && left > +process.env.PROF_MAXL) { set(OFFK, true); globalThis.BOT_EXP = ["end"]; const c = BO.botPlay(t, s); set(OFFK, false); applyPlay(t.play, ct, s, c); continue; }
    let a, b, h0, h1;
    if (i % 2) { h0 = hs(); b = tm(t, s, ON); h1 = hs(); a = tm(t, s, OFFK, BO); } else { a = tm(t, s, OFFK, BO); h0 = hs(); b = tm(t, s, ON); h1 = hs(); }
    for (const k of ['L' + left, 'all']) { const x = A(k); x.n++; x.off += a[1]; x.on += b[1]; x.hxms += h1.ms - h0.ms; x.h += h1.h - h0.h; x.hit += h1.hit - h0.hit; x.lays += h1.lays - h0.lays; x.calls += h1.calls - h0.calls; if (a[0] !== b[0]) x.diff++; x.offs.push(a[1]); x.ons.push(b[1]); }
    applyPlay(t.play, ct, s, process.env.FOLLOW_ON ? b[0] : a[0]);
  }
}
const q = (x, f) => x.slice().sort((p, r) => p - r)[Math.floor(f * (x.length - 1))];
console.log(`HX_ON='${process.env.HX_ON || 'ROLL_HXPEN=1'}' HX_OFF='${process.env.HX_OFF || ''}' boards ${N} seed ${seed}`);
for (const [k, x] of Object.entries(agg).sort((a, b) => (a[0] === 'all') - (b[0] === 'all') || +b[0].slice(1) - +a[0].slice(1)))
  console.log(`${k.padEnd(4)} n ${String(x.n).padStart(5)} off ${x.off.toFixed(0).padStart(6)} on ${x.on.toFixed(0).padStart(6)} (x${(x.on / x.off).toFixed(3)}) hx ${x.hxms.toFixed(0).padStart(5)} ms  bpHx ${x.calls} botPlayH ${x.h} (${(x.calls ? x.h / x.calls : 0).toFixed(0)}/call, ${(x.h ? 1000 * x.hxms / x.h : 0).toFixed(1)} us) hits ${x.hit} lays ${x.lays} (${(x.calls ? x.lays / x.calls : 0).toFixed(1)}/call) diff ${x.diff}  p95 ${q(x.offs, .95).toFixed(2)} -> ${q(x.ons, .95).toFixed(2)}`);
