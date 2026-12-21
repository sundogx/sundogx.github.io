// f2: botPlay CPU on the same positions with ROLL_HXPEN 0 and the knobs in env (HX_ON='ROLL_HXPEN=1 ROLL_HXT=3'), each
// decision timed both ways in alternating order (shared machine load); the play follows the pen-0 card
Object.assign(globalThis, require('../js/engine.js'));
const B = require('../js/bots.js');
const N = +process.argv[2] || 40, seed = process.argv[3] || 'f2cpu';
const ON = (process.env.HX_ON || 'ROLL_HXPEN=1').split(' ').filter(Boolean).map(x => x.split('='));
const set = on => { for (const [k, v] of ON) { if (on) globalThis[k] = k === 'BOT_OFF' ? v.split(',') : v; else delete globalThis[k]; } };
const tm = (t, s, on) => { set(on); globalThis.BOT_EXP = ['end']; const c0 = process.cpuUsage(); const c = B.botPlay(t, s); const u = process.cpuUsage(c0); set(false); return [c, (u.user + u.system) / 1000]; };
const A = [], Bv = [];
for (let g = 0; g < N; g++) {
  const rand = seededRand(seed + ':' + g);
  const hands = deal(rand), dealer = boardDealer(g + 1), vul = boardVul(g + 1), auction = [];
  while (!auctionOver(auction)) { const s = auctionTurn(dealer, auction); const r = B.botCall(hands[s], s, dealer, auction, vul); auction.push(r.alert ? { call: r.call, by: s, alert: r.alert } : { call: r.call, by: s }); }
  const ct = finalContract(auction); if (!ct) continue;
  const t = { hands, auction, contract: ct, vul, play: { tricks: [] } };
  for (let i = 0; i < 52; i++) {
    const s = playTurn(t.play, ct);
    let a, b;
    if (i % 2) { b = tm(t, s, true); a = tm(t, s, false); } else { a = tm(t, s, false); b = tm(t, s, true); }
    A.push(a[1]); Bv.push(b[1]);
    applyPlay(t.play, ct, s, a[0]);
  }
}
const sum = x => x.reduce((p, q) => p + q, 0), q = (x, f) => x.slice().sort((p, r) => p - r)[Math.floor(f * (x.length - 1))];
console.log(`${process.env.HX_ON || 'ROLL_HXPEN=1'}: decisions ${A.length} total off ${sum(A).toFixed(0)} on ${sum(Bv).toFixed(0)} ms (x${(sum(Bv) / sum(A)).toFixed(3)}); p95 ${q(A, .95).toFixed(2)} -> ${q(Bv, .95).toFixed(2)}; p99 ${q(A, .99).toFixed(2)} -> ${q(Bv, .99).toFixed(2)}; max ${Math.max(...A).toFixed(1)} -> ${Math.max(...Bv).toFixed(1)}`);
