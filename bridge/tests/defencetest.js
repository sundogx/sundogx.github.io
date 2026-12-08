// Defence practice (js/defence.js): problems from robot-played deals, checked independently.
// node tests/defencetest.js [n]   (default 30 problems)
// For each problem: South declares and the auction is the robots' (turned deal: same calls, seats renamed,
// vulnerability swapped on a quarter turn); the tricks so far are legal and in turn; you defend as East or West after
// the opening lead; the legal cards are the rules' legal cards; the double-dummy result of every legal card is
// re-solved on a separate solver instance; some natural card costs a trick; the right cards beat every wrong card on
// the sampled layouts by the margin; each line of play is legal and double-dummy best (played out to the end with
// best play it gives the defence exactly the tricks its first card was rated at); the kind matches the position; the count's HCP and show-outs are real; the menu's groups give only their kinds.
const E = require('../js/engine.js');
Object.assign(globalThis, E);
Object.assign(globalThis, require('../js/leads.js'));
const B = require('../js/bots.js');
globalThis.botCall = B.botCall; globalThis.botPlay = B.botPlay;
const D = require('../js/ddplay.js');
Object.assign(globalThis, D); globalThis.DD_TRUMP = { S: 0, H: 1, D: 2, C: 3, N: 4 };
const F = require('../js/defence.js');
const fs = require('fs'), path = require('path');
const wasmDir = path.join(__dirname, '..', 'js', 'wasm');
let fails = 0;
const ok = (c, m) => { if (!c) { if (fails < 20) console.log('FAIL', m); fails++; process.exitCode = 1; } };

(async () => {
  const create = require(path.join(wasmDir, 'compiled.js'));
  const mod = await WebAssembly.compile(fs.readFileSync(path.join(wasmDir, 'compiled.wasm')));
  const solve = D.ddSolver(create, mod), check = D.ddSolver(create, mod); // check: a separate instance
  // South is void in spades on trick five. Dummy plays last and can overruff the H8 or H9 with the HJ.
  {
    const hands = E.deal(E.seededRand('defender-third-ruff:1896'));
    const auction = '1S P 1N P 2S P P X P 3H X P P P'.split(' ').map((call, i) => ({ call, by: E.SEATS[i % 4] }));
    const contract = E.finalContract(auction);
    const play = { tricks: [] };
    const history = ['S4 ST SA S5', 'S2 S7 H2 SQ', 'DA D5 D2 D4', 'D3 D9 H4 DT', 'S3 SK'];
    for (const cards of history) for (const card of cards.split(' ')) {
      const seat = E.playTurn(play, contract);
      ok(E.legalPlays(hands, play, contract, seat).includes(card), 'third-hand ruff fixture: legal ' + card);
      E.applyPlay(play, contract, seat, card);
    }
    const seat = E.playTurn(play, contract);
    const t = { hands, auction, contract, vul: 'EW', phase: 'play', play };
    const dd = await solve(F.dfJob(t, seat));
    const aceOnly = Object.entries(dd).every(([card, tricks]) => card === 'HA' || tricks < dd.HA);
    ok(seat === 'S' && dd.HA === 3 && dd.H8 === 2 && dd.H9 === 2 && aceOnly, 'third-hand ruff fixture: only the ace gains a trick');
    const card = B.botPlay(t, seat);
    ok(card === 'HA', 'third-hand ruff above dummy: expected HA, played ' + card);
  }
  // The queen wins over declarer's jack and dummy's seven, leaving the ace to catch declarer's king.
  {
    const hands = E.deal(E.seededRand('pass2-def-tune:32'));
    const auction = '2S X P 3N P P P'.split(' ').map((call, i) => ({ call, by: E.SEATS[i % 4] }));
    const contract = E.finalContract(auction);
    const play = { tricks: [] };
    const history = ['S6 S3 S8 S9', 'HK HJ H3 H4', 'H2 D2 HA H6', 'H7 H9 H5 S2', 'S4 SJ'];
    for (const cards of history) for (const card of cards.split(' ')) {
      const seat = E.playTurn(play, contract);
      ok(E.legalPlays(hands, play, contract, seat).includes(card), 'third hand against dummy: legal ' + card);
      E.applyPlay(play, contract, seat, card);
    }
    const seat = E.playTurn(play, contract);
    const t = { hands, auction, contract, vul: 'None', phase: 'play', play };
    const dd = await solve(F.dfJob(t, seat));
    ok(seat === 'N' && dd.SQ === 4 && dd.SA === 1 && dd.ST === 1 && dd.S5 === 1, 'third hand against dummy: only the queen preserves four tricks');
    const card = B.botPlay(t, seat);
    ok(card === 'SQ', 'third hand against dummy: expected SQ, played ' + card);
  }
  // the turn: a deal West declares, turned a quarter (W -> S), keeps the calls and swaps the vulnerability
  {
    const a = [{ by: 'W', call: '1S' }, { by: 'N', call: 'P' }, { by: 'E', call: '4S' }, { by: 'S', call: 'P' }, { by: 'W', call: 'P' }, { by: 'N', call: 'P' }];
    const hands = E.deal(E.seededRand('turn'));
    const d = F.dfTurn({ dealer: 'W', vul: 'EW', hands, auction: a, contract: E.finalContract(a) });
    ok(d.contract.declarer === 'S' && d.dealer === 'S' && d.vul === 'NS' && d.hands.S === hands.W && d.hands.W === hands.N && d.auction[2].by === 'N', 'quarter turn');
    const d2 = F.dfTurn({ dealer: 'N', vul: 'Both', hands, auction: a.map(x => ({ ...x, by: E.partnerOf(x.by) })), contract: E.finalContract(a.map(x => ({ ...x, by: E.partnerOf(x.by) }))) });
    ok(d2.contract.declarer === 'S' && d2.vul === 'Both' && d2.hands.S === hands.E, 'half turn from East');
  }
  // kinds on made-up positions: unblock only under partner's winning card (not third hand high over a spot card)
  {
    const kindAt = (w, n, eHand, best) => {
      const t = { contract: { level: 3, strain: 'N', declarer: 'S' }, play: { tricks: [{ leader: 'W', cards: [{ seat: 'W', card: w }, { seat: 'N', card: n }] }] } };
      return F.dfKind(t, 'E', eHand, best).id;
    };
    ok(kindAt('SA', 'S2', ['SK', 'S3'], ['SK']) === 'unblock', 'unblock the king under partner\'s ace');
    ok(kindAt('S9', 'S2', ['SQ', 'S3'], ['SQ']) === 'third-high', 'queen over partner\'s nine is third hand high, not unblock (' + kindAt('S9', 'S2', ['SQ', 'S3'], ['SQ']) + ')');
    ok(kindAt('S2', 'S3', ['SK', 'S4'], ['SK']) === 'third-high', 'dummy winning: third hand high');
  }
  const N = +process.argv[2] || 30, rand = E.seededRand('defencetest'), kinds = {}, stats = {};
  let made = 0, ms = 0, lines = 0; const inRange = { n: 0, in: 0 };
  for (let i = 0; i < N * 3 && made < N; i++) {
    const t0 = Date.now(), p = await F.dfMake(solve, rand, 1, stats); ms += Date.now() - t0;
    if (!p) continue;
    made++; kinds[p.kind.id] = (kinds[p.kind.id] || 0) + 1;
    const c = p.contract;
    ok(c.declarer === 'S' && E.finalContract(p.auction).declarer === 'S', 'South declares');
    // the auction is the robots' for these hands (the turn renames seats; bidding depends on the seat only through dealer/vul)
    const re = F.dfAuction(p.hands, p.dealer, p.vul);
    ok(re.length === p.auction.length && re.every((x, j) => x.call === p.auction[j].call && x.by === p.auction[j].by), 'auction is the robots\' (re-bid on the turned deal)');
    ok(p.seat === 'E' || p.seat === 'W', 'you defend');
    const play = { tricks: [] };
    for (const t of p.tricks) for (const { seat, card } of t.cards) {
      ok(E.playTurn(play, c) === seat, 'in turn');
      ok(E.legalPlays(p.hands, play, c, seat).includes(card), 'legal ' + card);
      E.applyPlay(play, c, seat, card);
    }
    ok(E.playTurn(play, c) === p.seat, 'your turn');
    const flat = p.tricks.reduce((n, t) => n + t.cards.length, 0);
    ok(flat >= 1 && !(flat === 1), 'after the opening lead (and dummy is down)');
    const legal = E.legalPlays(p.hands, play, c, p.seat);
    ok(JSON.stringify(legal.slice().sort()) === JSON.stringify(p.legal.slice().sort()), 'legal cards');
    const t = { hands: p.hands, auction: p.auction, contract: c, vul: p.vul, play };
    const dd = await check(F.dfJob(t, p.seat));
    ok(legal.every(x => dd[x] === p.dd[x]), 'DD re-solved on another instance');
    const hi = Math.max(...legal.map(x => dd[x]));
    ok(p.best.length && p.best.every(x => dd[x] === hi) && legal.filter(x => dd[x] === hi).length === p.best.length, 'best cards');
    ok(F.dfNatural(t, legal).some(x => dd[x] < hi), 'a natural card costs a trick');
    const wrong = legal.filter(x => dd[x] < hi);
    ok(Math.min(...p.best.map(x => p.samp.avg[x])) >= Math.max(...wrong.map(x => p.samp.avg[x])) + F.DF_MARGIN - 1e-9 && p.samp.n >= F.DF_OPTS.minK, 'sampled check margin');
    const won = F.dfWon(play.tricks, c.strain);
    ok(won.def === p.won.def && won.decl === p.won.decl && won.def + won.decl === play.tricks.filter(x => x.cards.length === 4).length, 'tricks won');
    // each line: legal, and best: played out with best play it gives the defence exactly dd[first card]
    ok(p.lines.length >= 2 && legal.every(x => p.lines.filter(l => l.cards.includes(x)).length === 1), 'one line per group of equal cards');
    for (const L of p.lines) {
      ok(L.cards.every(x => dd[x] === dd[L.cards[0]]), 'equal cards rate the same ' + JSON.stringify(L.cards) + JSON.stringify(dd) + JSON.stringify(p.tricks));
      const pl = { tricks: play.tricks.map(x => ({ leader: x.leader, cards: x.cards.slice() })) }, tt = { ...t, play: pl };
      for (const e of L.line) { ok(E.playTurn(pl, c) === e.seat && E.legalPlays(p.hands, pl, c, e.seat).includes(e.card), 'line legal'); E.applyPlay(pl, c, e.seat, e.card); }
      while (E.completedTricks(pl).length < 13) {
        const s = E.playTurn(pl, c), lg = E.legalPlays(p.hands, pl, c, s);
        const r = lg.length > 1 ? await check(F.dfJob(tt, s)) : { [lg[0]]: 0 };
        const best = lg.reduce((a, b) => (r[b] > r[a] ? b : a));
        E.applyPlay(pl, c, s, best);
      }
      const end = F.dfWon(pl.tricks, c.strain);
      ok(end.def - p.won.def === dd[L.line[0].card], `line gives the rated tricks (${end.def - p.won.def} vs ${dd[L.line[0].card]})`);
      lines++;
    }
    // the count: HCP seen, declarer's range, show-outs real (no card of the suit left in that hand)
    const P = { A: 4, K: 3, Q: 2, J: 1 }, hp = cs => cs.reduce((n, x) => n + (P[x[1]] || 0), 0), K = p.count;
    ok(K && K.you === hp(p.hands[p.seat]) && K.dummy === hp(p.hands.N), 'count: HCP seen');
    ok(!K.decl || (K.decl.min <= K.decl.max), 'count: declarer range');
    { const r = F.dfRange(K), h = hp(p.hands.S); if (r.dlo <= r.dhi) { inRange.n++; if (h >= r.dlo && h <= r.dhi) inRange.in++; } }
    for (const o of K.outs) {
      const tr = p.tricks[o.trick - 1], pc = tr.cards.find(x => x.seat === o.seat);
      const before = p.tricks.slice(0, o.trick - 1).flatMap(x => x.cards.filter(y => y.seat === o.seat).map(y => y.card));
      ok(tr.cards[0].card[0] === o.suit && pc.card[0] !== o.suit && !p.hands[o.seat].some(x => x[0] === o.suit && !before.includes(x)), 'count: show-out real');
      ok(o.seat === 'S' || o.seat === E.partnerOf(p.seat), 'count: declarer or partner');
    }
    const k = F.dfKind(t, p.seat, legal, p.best);
    ok(k.id === p.kind.id && F.DF_LESSON[k.id], 'kind ' + k.id);
    const cur = play.tricks.length && play.tricks[play.tricks.length - 1].cards.length < 4 ? play.tricks[play.tricks.length - 1].cards : [];
    if (k.id.startsWith('second') || k.id.endsWith('cover')) ok(cur.length === 1, 'second hand kind at second hand');
    if (k.id.startsWith('third') || k.id === 'unblock') ok(cur.length === 2, 'third hand kind at third hand');
    if (k.id.startsWith('fourth')) ok(cur.length === 3, 'fourth');
    if (['switch', 'cont', 'trump'].includes(k.id)) ok(cur.length === 0, 'lead kind on lead');
    if (['ruff', 'noruff', 'discard'].includes(k.id)) ok(cur.length && !legal.some(x => x[0] === cur[0].card[0]), 'void in the led suit');
  }
  ok(made >= N * 0.9, `made ${made} of ${N}`);
  ok(inRange.n < 10 || inRange.in >= 0.8 * inRange.n, `declarer's HCP in the shown range ${inRange.in} of ${inRange.n}`);
  // the menu's groups: only moments of that kind
  const grp = {};
  for (const g of ['lead', 'void', 'follow']) {
    grp[g] = 0;
    for (let i = 0; i < 40 && grp[g] < 3; i++) {
      const p = await F.dfMake(solve, rand, 1, null, g); if (!p) continue;
      grp[g]++;
      ok(F.dfGroupOf(p.kind.id, g) && !F.dfGroupOf(p.kind.id, g === 'lead' ? 'void' : 'lead'), `group ${g}: ${p.kind.id}`);
    }
    ok(grp[g] >= 2, `group ${g}: found ${grp[g]}`);
  }
  console.log(`defence: ${made} problems, ${lines} lines checked, ${Math.round(ms / Math.max(1, made))} ms per problem (Node), kinds ${JSON.stringify(kinds)}, by group ${JSON.stringify(grp)}, declarer's HCP in the shown range ${inRange.in} of ${inRange.n}, tries ${JSON.stringify(stats)}${fails ? '' : ', ok'}`);
})();
