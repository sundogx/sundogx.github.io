// f2: how often a robot's actual card (rollouts/endgame on) differs from its heuristic card, by cards left and position
Object.assign(globalThis, require('../js/engine.js'));
const B = require('../js/bots.js');
const N = +process.argv[2] || 200, seed = process.argv[3] || 'f2diag';
const acc = {}; const add = (k, x) => { const a = acc[k] || (acc[k] = [0, 0]); a[0]++; a[1] += x; };
for (let g = 0; g < N; g++) {
  const rand = seededRand(seed + ':' + g);
  const hands = deal(rand), dealer = boardDealer(g + 1), vul = boardVul(g + 1), auction = [];
  while (!auctionOver(auction)) { const s = auctionTurn(dealer, auction); const r = B.botCall(hands[s], s, dealer, auction, vul); auction.push(r.alert ? { call: r.call, by: s, alert: r.alert } : { call: r.call, by: s }); }
  const ct = finalContract(auction); if (!ct) continue;
  const t = { hands, auction, contract: ct, vul, play: { tricks: [] } };
  for (let i = 0; i < 52; i++) {
    const s = playTurn(t.play, ct);
    globalThis.BOT_EXP = ['end']; globalThis.BOT_OFF = undefined;
    const card = B.botPlay(t, s), why = B.botWhyLast();
    globalThis.BOT_OFF = ['end'];
    const h = B.botPlay(t, s);
    const legal = legalPlays(hands, t.play, ct, s);
    const tr = currentTrick(t.play), pos = tr ? tr.cards.length : 0, left = 13 - t.play.tricks.length + (pos ? 1 : 0);
    if (legal.length > 1) {
      const side = sameSide(s, ct.declarer) ? 'decl' : 'def';
      const kind = pos === 0 ? 'lead' : legal[0][0] === tr.cards[0].card[0] ? 'fol' + pos : 'disc' + pos;
      add(`${side} L${left > 8 ? (left >= 12 ? left : '9-11') : '<=8'} ${kind}`, card !== h ? 1 : 0);
      add(`${side} L${left > 8 ? '>8' : '<=8'}`, card !== h ? 1 : 0);
    }
    applyPlay(t.play, ct, s, card);
  }
}
for (const k of Object.keys(acc).sort()) console.log(k.padEnd(28), acc[k][0], (100 * acc[k][1] / acc[k][0]).toFixed(1) + '%');
