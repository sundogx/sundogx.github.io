// Round 18 (play18): recomputes the features of dumped decisions (tests/r18-hfdump.js) with another copy of bots.js
// (new features in dlF / swF), keeping the targets: replays each board with the dump's own robots (the play is the
// same while only the feature code differs).
// Usage: NEW=js/_variant.js node tests/r18-refeat.js in.jsonl out.jsonl [seed]
const fs = require('fs'), path = require('path');
Object.assign(globalThis, require('../js/engine.js'));
const OLD = require('../js/bots.js');
const NEWB = require(path.resolve(process.env.NEW));
const [inF, outF, seed] = process.argv.slice(2);
const byG = new Map();
for (const line of fs.readFileSync(inF, 'utf8').split('\n')) { if (!line) continue; const r = JSON.parse(line); if (!byG.has(r.g)) byG.set(r.g, []); byG.get(r.g).push(r); }
const out = fs.openSync(outF, 'w');
let n = 0, bad = 0;
for (const [g, recs] of byG) {
  const want = new Map(recs.map(r => [r.i + ':' + r.kind, r]));
  const rand = seededRand(seed + ':' + g);
  const hands = deal(rand), dealer = boardDealer(g + 1), vul = boardVul(g + 1), auction = [];
  while (!auctionOver(auction)) { const s = auctionTurn(dealer, auction); const r = OLD.botCall(hands[s], s, dealer, auction, vul); auction.push(r.alert ? { call: r.call, by: s, alert: r.alert } : { call: r.call, by: s }); }
  const ct = finalContract(auction);
  const t = { hands, auction, contract: ct, vul, play: { tricks: [] } };
  const maxI = Math.max(...recs.map(r => r.i));
  for (let i = 0; i <= maxI; i++) {
    const s = playTurn(t.play, ct);
    for (const kind of (process.env.KINDS || 'lead,switch,discard,follow').split(',')) {
      const r = want.get(i + ':' + kind); if (!r) continue;
      const F = NEWB.botFeatures(t, s, kind);
      if (!F || F.opts.length !== r.opts.length) { bad++; continue; }
      F.opts.forEach((o, j) => { if (o.card !== r.opts[j].card) bad++; r.opts[j].f = o.f; });
      fs.writeSync(out, JSON.stringify(r) + '\n'); n++;
    }
    applyPlay(t.play, ct, s, OLD.botPlay(t, s));
  }
}
fs.closeSync(out);
console.error(`${n} decisions, ${bad} mismatches`);
