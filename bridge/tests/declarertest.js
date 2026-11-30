// Declarer play practice (js/declarer.js): problems from robot-played deals, checked independently.
// node tests/declarertest.js [n]   (default 30 problems)
// For each problem: South declares and the auction is the robots' (re-bid on the turned deal); the tricks so far are
// legal and in turn; you play from South or dummy (North) after the opening lead; the legal cards are the rules' legal
// cards; the double-dummy result of every legal card is re-solved on a separate solver instance; some natural card
// costs a trick; the right cards beat every wrong card on the sampled layouts by the margin; each line of play is
// legal and double-dummy best (played out to the end with best play it gives declarer exactly the tricks its first
// card was rated at); the kind matches the position; the count (HCP, show-outs, trumps out, top winners) is real;
// the menu's groups give only their kinds. Also made-up positions for the kinds (finesse, rise, hold-up, unblock, draw).
const E = require('../js/engine.js');
Object.assign(globalThis, E);
Object.assign(globalThis, require('../js/leads.js'));
const B = require('../js/bots.js');
globalThis.botCall = B.botCall; globalThis.botPlay = B.botPlay;
const D = require('../js/ddplay.js');
Object.assign(globalThis, D); globalThis.DD_TRUMP = { S: 0, H: 1, D: 2, C: 3, N: 4 };
const F = require('../js/declarer.js');
const fs = require('fs'), path = require('path');
const wasmDir = path.join(__dirname, '..', 'js', 'wasm');
let fails = 0;
const ok = (c, m) => { if (!c) { if (fails < 20) console.log('FAIL', m); fails++; process.exitCode = 1; } };

(async () => {
  const create = require(path.join(wasmDir, 'compiled.js'));
  const mod = await WebAssembly.compile(fs.readFileSync(path.join(wasmDir, 'compiled.wasm')));
  const solve = D.ddSolver(create, mod), check = D.ddSolver(create, mod); // check: a separate instance
  {
    const a = [{ by: 'W', call: '1S' }, { by: 'N', call: 'P' }, { by: 'E', call: '4S' }, { by: 'S', call: 'P' }, { by: 'W', call: 'P' }, { by: 'N', call: 'P' }];
    const hands = E.deal(E.seededRand('turn'));
    const d = F.dcTurn({ dealer: 'W', vul: 'EW', hands, auction: a, contract: E.finalContract(a) });
    ok(d.contract.declarer === 'S' && d.dealer === 'S' && d.vul === 'NS' && d.hands.S === hands.W && d.auction[2].by === 'N', 'quarter turn');
  }
  // kinds on made-up positions
  {
    const H = { S: [], N: [], E: [], W: [] };
    const kindAt = (strain, tricks, seat, legal, best, hands = H) => F.dcKind({ hands, contract: { level: 3, strain, declarer: 'S' }, play: { tricks } }, seat, legal, best).id;
    const t1 = { leader: 'W', cards: [{ seat: 'W', card: 'C2' }, { seat: 'N', card: 'C3' }, { seat: 'E', card: 'C4' }, { seat: 'S', card: 'C5' }] };
    const fin = [t1, { leader: 'S', cards: [{ seat: 'S', card: 'S2' }, { seat: 'W', card: 'S3' }] }];
    ok(kindAt('N', fin, 'N', ['SA', 'SQ'], ['SQ']) === 'finesse', 'Q from AQ over West\'s low card: finesse');
    ok(kindAt('N', fin, 'N', ['SA', 'SQ'], ['SA']) === 'rise', 'A from AQ: play high');
    const hu = [{ leader: 'W', cards: [{ seat: 'W', card: 'SK' }, { seat: 'N', card: 'S2' }, { seat: 'E', card: 'S3' }] }];
    ok(kindAt('N', hu, 'S', ['SA', 'S4'], ['S4']) === 'holdup', 'duck the king at trick one: hold up');
    ok(kindAt('N', hu, 'S', ['SA', 'S4'], ['SA']) === 'win', 'win the king at trick one');
    const ub = [t1, { leader: 'N', cards: [{ seat: 'N', card: 'HA' }, { seat: 'E', card: 'H2' }] }];
    ok(kindAt('N', ub, 'S', ['HK', 'H3'], ['HK']) === 'unblock', 'king under dummy\'s ace: unblock');
    const hands = { S: ['HK', 'H3', 'S2', 'S5'], N: ['HA', 'H4', 'H5', 'H6', 'S3'], E: [], W: [] };
    ok(kindAt('N', [t1], 'S', ['HK', 'H3', 'S2', 'S5'], ['HK'], hands) === 'unblock-lead', 'king from the short hand first');
    const tr = { S: ['SA', 'SK', 'H2'], N: ['S3', 'H4'], E: [], W: [] };
    ok(kindAt('S', [t1], 'S', ['SA', 'SK', 'H2'], ['SA', 'SK'], tr) === 'draw', 'draw trumps');
    ok(kindAt('S', [t1], 'S', ['SA', 'SK', 'H2'], ['H2'], tr) === 'nodraw', 'not yet');
    // review fixes: no finesse when the led ace already wins the trick; fourth-hand unblock only under the other hand's higher card
    const ace = [t1, { leader: 'S', cards: [{ seat: 'S', card: 'SA' }, { seat: 'W', card: 'S3' }] }];
    const k1 = kindAt('N', ace, 'N', ['SQ', 'S2'], ['S2'], { S: [], N: ['SQ', 'S2'], E: [], W: [] });
    ok(k1 !== 'finesse' && k1 !== 'rise', 'low under your own ace is not a finesse (' + k1 + ')');
    ok(kindAt('N', fin, 'N', ['SA', 'SQ'], ['SQ'], { S: ['S2'], N: ['SA', 'SQ'], E: [], W: [] }) === 'finesse', 'finesse still a finesse with the king unseen');
    const f4 = (n, sHand, best) => kindAt('N', [t1, { leader: 'W', cards: [{ seat: 'W', card: 'S2' }, { seat: 'N', card: n }, { seat: 'E', card: 'S3' }] }], 'S', sHand, best);
    ok(f4('SA', ['SK', 'S4'], ['SK']) === 'unblock', 'fourth hand: king under dummy\'s ace is an unblock');
    ok(f4('S9', ['SQ', 'S4'], ['SQ']) !== 'unblock', 'fourth hand: queen over dummy\'s nine is not an unblock (' + f4('S9', ['SQ', 'S4'], ['SQ']) + ')');
    ok(/second hand \(the defender who has just played\)/.test(F.DC_LESSON.finesse) && !/on your left/.test(F.DC_LESSON.finesse), 'finesse wording: no fixed side');
    // top winners: your ace in the trick in progress is gone, so K Q J are winners
    const cnt = F.dcCount({ hands: { S: ['SA', 'SQ', 'S2'], N: ['SK', 'SJ', 'S3'], W: ['S4', 'S5', 'H2'], E: ['S6', 'S7', 'H3'] }, auction: [], vul: 'None', contract: { level: 3, strain: 'N', declarer: 'S' }, play: { tricks: [{ leader: 'S', cards: [{ seat: 'S', card: 'SA' }, { seat: 'W', card: 'S4' }] }] } });
    ok(cnt.sure.S === 3, 'top winners count cards in the trick in progress as gone (' + cnt.sure.S + ')');
    const lh = { S: ['DK', 'DQ', 'D4', 'H2'], N: ['D3', 'D5', 'H5', 'H4'], E: [], W: [] };
    ok(kindAt('N', [t1], 'S', lh.S, ['DK', 'DQ', 'H2'], lh) === 'lead-high', 'the wrong cards all low in one suit: lead high (' + kindAt('N', [t1], 'S', lh.S, ['DK', 'DQ', 'H2'], lh) + ')');
  }
  const N = +process.argv[2] || 30, rand = E.seededRand('declarertest'), kinds = {}, stats = {};
  let made = 0, ms = 0, lines = 0, robotWrong = 0, crosses = 0;
  for (let i = 0; i < N * 3 && made < N; i++) {
    const t0 = Date.now(), p = await F.dcMake(solve, rand, 1, stats); ms += Date.now() - t0;
    if (!p) continue;
    made++; kinds[p.kind.id] = (kinds[p.kind.id] || 0) + 1; if (F.dcRobotWrong(p)) robotWrong++; if (p.crosses) crosses++;
    const c = p.contract;
    ok(c.declarer === 'S' && E.finalContract(p.auction).declarer === 'S', 'South declares');
    const re = F.dcAuction(p.hands, p.dealer, p.vul);
    ok(re.length === p.auction.length && re.every((x, j) => x.call === p.auction[j].call && x.by === p.auction[j].by), 'auction is the robots\'');
    ok(p.seat === 'S' || p.seat === 'N', 'you play declarer\'s or dummy\'s card');
    const play = { tricks: [] };
    for (const t of p.tricks) for (const { seat, card } of t.cards) {
      ok(E.playTurn(play, c) === seat, 'in turn');
      ok(E.legalPlays(p.hands, play, c, seat).includes(card), 'legal ' + card);
      E.applyPlay(play, c, seat, card);
    }
    ok(E.playTurn(play, c) === p.seat, 'your turn');
    ok(p.tricks.reduce((n, t) => n + t.cards.length, 0) >= 1, 'after the opening lead');
    const legal = E.legalPlays(p.hands, play, c, p.seat);
    ok(JSON.stringify(legal.slice().sort()) === JSON.stringify(p.legal.slice().sort()), 'legal cards');
    const t = { hands: p.hands, auction: p.auction, contract: c, vul: p.vul, play };
    const dd = await check(F.dcJob(t, p.seat));
    ok(legal.every(x => dd[x] === p.dd[x]), 'DD re-solved on another instance');
    const hi = Math.max(...legal.map(x => dd[x]));
    ok(p.best.length && p.best.every(x => dd[x] === hi) && legal.filter(x => dd[x] === hi).length === p.best.length, 'best cards');
    ok(F.dcNatural(t, legal).some(x => dd[x] < hi), 'a natural card costs a trick');
    const wrong = legal.filter(x => dd[x] < hi);
    ok(Math.min(...p.best.map(x => p.samp.avg[x])) >= Math.max(...wrong.map(x => p.samp.avg[x])) + F.DC_MARGIN - 1e-9 && p.samp.n >= F.DC_OPTS.minK, 'sampled check margin');
    const won = F.dcWon(play.tricks, c.strain);
    ok(won.def === p.won.def && won.decl === p.won.decl, 'tricks won');
    ok(p.lines.length >= 2 && legal.every(x => p.lines.filter(l => l.cards.includes(x)).length === 1), 'one line per group of equal cards');
    for (const L of p.lines) {
      ok(L.cards.every(x => dd[x] === dd[L.cards[0]]), 'equal cards rate the same');
      const pl = { tricks: play.tricks.map(x => ({ leader: x.leader, cards: x.cards.slice() })) }, tt = { ...t, play: pl };
      for (const e of L.line) { ok(E.playTurn(pl, c) === e.seat && E.legalPlays(p.hands, pl, c, e.seat).includes(e.card), 'line legal'); E.applyPlay(pl, c, e.seat, e.card); }
      while (E.completedTricks(pl).length < 13) {
        const s = E.playTurn(pl, c), lg = E.legalPlays(p.hands, pl, c, s);
        const r = lg.length > 1 ? await check(F.dcJob(tt, s)) : { [lg[0]]: 0 };
        E.applyPlay(pl, c, s, lg.reduce((a, b) => (r[b] > r[a] ? b : a)));
      }
      const end = F.dcWon(pl.tricks, c.strain);
      ok(end.decl - p.won.decl === dd[L.line[0].card], `line gives the rated tricks (${end.decl - p.won.decl} vs ${dd[L.line[0].card]})`);
      lines++;
    }
    // the count: HCP seen, show-outs real, trumps out real, top winners really held from the top
    const P = { A: 4, K: 3, Q: 2, J: 1 }, hp = cs => cs.reduce((n, x) => n + (P[x[1]] || 0), 0), K = p.count;
    ok(K && K.you === hp(p.hands.S) && K.dummy === hp(p.hands.N), 'count: HCP seen');
    for (const o of K.outs) {
      const tr = p.tricks[o.trick - 1], pc = tr.cards.find(x => x.seat === o.seat);
      const before = p.tricks.slice(0, o.trick - 1).flatMap(x => x.cards.filter(y => y.seat === o.seat).map(y => y.card));
      ok((o.seat === 'E' || o.seat === 'W') && tr.cards[0].card[0] === o.suit && pc.card[0] !== o.suit && !p.hands[o.seat].some(x => x[0] === o.suit && !before.includes(x)), 'count: show-out real');
    }
    if (c.strain !== 'N') { const st = c.strain, n = ['E', 'W'].reduce((m, s) => m + E.remainingHand(p.hands, play, s).filter(x => x[0] === st).length, 0); ok(K.trumpsOut === n, `count: trumps out ${K.trumpsOut} vs ${n}`); }
    for (const su of E.SUITS) {
      const ns = E.remainingHand(p.hands, play, 'S').concat(E.remainingHand(p.hands, play, 'N')).filter(x => x[0] === su);
      const ew = E.remainingHand(p.hands, play, 'E').concat(E.remainingHand(p.hands, play, 'W')).filter(x => x[0] === su);
      const above = ns.filter(x => ew.every(y => E.rankOf(x) > E.rankOf(y))).length; // NS cards above every defender's card
      ok(K.sure[su] <= above || K.sure[su] === 0, `count: top winners in ${su} really top (${K.sure[su]} vs ${above})`);
    }
    const k = F.dcKind(t, p.seat, legal, p.best);
    ok(k.id === p.kind.id && F.DC_LESSON[k.id], 'kind ' + k.id);
    const cur = play.tricks.length && play.tricks[play.tricks.length - 1].cards.length < 4 ? play.tricks[play.tricks.length - 1].cards : [];
    if (k.id.startsWith('second')) ok(cur.length === 1, 'second hand kind at second hand');
    if (['finesse', 'rise', 'duck', 'cover', 'third'].includes(k.id)) ok(cur.length === 2, 'third hand kind at third hand');
    if (['win', 'holdup', 'keep', 'fourth'].includes(k.id)) ok(cur.length === 3, 'fourth');
    if (F.dcGroupOf(k.id, 'lead')) ok(cur.length === 0, 'lead kind on lead');
    if (['draw', 'nodraw'].includes(k.id)) ok(c.strain !== 'N' && K.trumpsOut > 0, 'trumps out when drawing');
    if (['ruff', 'noruff', 'discard'].includes(k.id)) ok(cur.length && !legal.some(x => x[0] === cur[0].card[0]), 'void in the led suit');
  }
  ok(made >= N * 0.9, `made ${made} of ${N}`);
  const grp = {};
  for (const g of ['lead', 'void', 'follow']) {
    grp[g] = 0;
    for (let i = 0; i < 40 && grp[g] < 3; i++) {
      const p = await F.dcMake(solve, rand, 1, null, g); if (!p) continue;
      grp[g]++;
      ok(F.dcGroupOf(p.kind.id, g) && !F.dcGroupOf(p.kind.id, g === 'lead' ? 'void' : 'lead'), `group ${g}: ${p.kind.id}`);
    }
    ok(grp[g] >= 2, `group ${g}: found ${grp[g]}`);
  }
  console.log(`declarer: ${made} problems, ${lines} lines checked, ${Math.round(ms / Math.max(1, made))} ms per problem (Node), decide the contract ${crosses}, robot declarer wrong ${robotWrong}, kinds ${JSON.stringify(kinds)}, by group ${JSON.stringify(grp)}, tries ${JSON.stringify(stats)}${fails ? '' : ', ok'}`);
})();
