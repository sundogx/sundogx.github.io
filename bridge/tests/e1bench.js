// e1: CPU of ROLL_DDBD (declarer's lead DD re-check), from tests/d4bench.js. node tests/e1bench.js N seed
// per defenders' 9-10-card switch, the re-check's nodes and the decision's ms; env ROLL_* knobs. node tests/d4bench.js N seed
Object.assign(globalThis, require('../js/engine.js'));
const B = require('../js/bots.js');
for (const k of Object.keys(process.env)) if (/^(ROLL_|END_)/.test(k)) globalThis[k] = process.env[k];
const N = +process.argv[2] || 100, seed = process.argv[3] || 'e1b';
const rs = B.botRollStats(); const nodes = [], ms = [], msAll = [];
let fb = 0, calls = 0, totMs = 0; const Ls = [];
for (let g = 0; g < N; g++) {
  const rand = seededRand(seed + ':' + g), hands = deal(rand), dealer = boardDealer(g + 1), vul = boardVul(g + 1), auction = [];
  while (!auctionOver(auction)) { const s = auctionTurn(dealer, auction); const r = B.botCall(hands[s], s, dealer, auction, vul); auction.push({ call: r.call, by: s }); }
  const ct = finalContract(auction); if (!ct) continue;
  const t = { hands, auction, contract: ct, vul, play: { tricks: [] } };
  for (let i = 0; i < 52; i++) {
    const s = playTurn(t.play, ct); const tr = currentTrick(t.play), pos = tr ? tr.cards.length : 0, left = remainingHand(hands, t.play, s).length;
    const l0 = rs.ddbdL || 0, n0 = rs.ddbdNodes || 0, c0 = rs.ddbdCalls || 0, f0 = rs.ddbdFb || 0;
    globalThis.BOT_EXP = ['end']; const q = process.hrtime.bigint(); const card = B.botPlay(t, s); const dt = Number(process.hrtime.bigint() - q) / 1e6; globalThis.BOT_EXP = undefined; totMs += dt;
    if (sameSide(s, ct.declarer) && !pos && left >= 9 && left <= 10) msAll.push(dt);
    if ((rs.ddbdCalls || 0) > c0) { calls++; nodes.push((rs.ddbdNodes || 0) - n0); ms.push(dt); fb += (rs.ddbdFb || 0) - f0; Ls.push((rs.ddbdL || 0) - l0); }
    applyPlay(t.play, ct, s, card);
  }
}
const st = v => { v = v.slice().sort((a, b) => a - b); const q = p => v.length ? +v[Math.floor(p * (v.length - 1))].toFixed(2) : 0; return `n ${v.length} p50 ${q(.5)} p90 ${q(.9)} p99 ${q(.99)} max ${q(1)} mean ${v.length ? (v.reduce((a, b) => a + b, 0) / v.length).toFixed(2) : 0}`; };
console.log('ddb calls', calls, 'fallbacks', fb); console.log('ddb nodes', st(nodes)); console.log('total ms all decisions', totMs.toFixed(0)); console.log('layouts solved', st(Ls)); console.log('ms of all 9-10-card decl leads', st(msAll)); console.log('ms of checked leads', st(ms));
