// Round 28: botLead with artificial calls read by meaning vs BOT_OFF KN (default artrd, the old reading) on a tests/leadsim.js gen file: DD IMPs, and played out (play=1).
// node tests/r28-artlead.js file.jsonl [play]
const R = process.env.R || require('path').join(__dirname, '../js/');
Object.assign(globalThis, require(R + 'engine.js')); const B = require(R + 'bots.js'); globalThis.shown = B.shown;
Object.assign(globalThis, require(R + 'ddplay.js')); const L = require(R + 'leads.js');
const fs = require('fs'); const recs = fs.readFileSync(process.argv[2], 'utf8').split('\n').filter(Boolean).map(JSON.parse).filter(r => r.ct);
const play = +process.argv[3] || 0, KN = process.env.KN || 'artrd';
const offDef = ['trlead', 'holdup'];
let n = 0, s = 0, s2 = 0, ch = 0, p = 0, p2 = 0; const slice = {};
function playOut(r, card) { const t = { hands: r.hands, auction: r.auction, contract: r.ct, vul: r.vul, play: { tricks: [] }, phase: 'play' };
  applyPlay(t.play, r.ct, r.leader, card); for (let i = 1; i < 52; i++) { const se = playTurn(t.play, r.ct); applyPlay(t.play, r.ct, se, B.botPlay(t, se)); } return tricksWon(t.play, r.ct).decl; }
for (const r of recs) {
  globalThis.BOT_OFF = offDef; const a = L.botLead(r.hand, r.auction, r.ct, r.leader, r.vul);
  globalThis.BOT_OFF = offDef.concat([KN]); const b = L.botLead(r.hand, r.auction, r.ct, r.leader, r.vul);
  globalThis.BOT_OFF = offDef;
  const d = toImps(Math.round(-scoreContract(r.ct, 13 - r.actual[a], r.vul) + scoreContract(r.ct, 13 - r.actual[b], r.vul)));
  n++; s += d; s2 += d * d;
  if (a !== b) { ch++; const k = (r.ct.strain === 'N' ? 'NT' : 'suit') + (r.ct.level >= 6 ? ' slam' : ''); const o = slice[k] || (slice[k] = [0, 0, 0]); o[0]++; o[1] += d; o[2] += d * d;
    if (play) { const q = toImps(scoreContract(r.ct, playOut(r, b), r.vul) - scoreContract(r.ct, playOut(r, a), r.vul)); p += q; p2 += q * q; } }
}
const f = (s, s2) => { const m = s / n; return `${m.toFixed(4)} ± ${Math.sqrt(Math.max(0, s2 / n - m * m) / n).toFixed(4)} (sum ${s} ± ${Math.sqrt(s2).toFixed(0)})`; };
console.log(`boards ${n} changed ${ch}  DD IMPs ${f(s, s2)}  played out ${f(p, p2)}`);
for (const k in slice) console.log('  ', k, slice[k][0], 'sum', slice[k][1], '±', Math.sqrt(slice[k][2]).toFixed(0));
