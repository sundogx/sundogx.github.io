// (round 19 perf13) Warm-up for the robots' code, run once when the server's isolate starts (src/worker.js, global
// scope: the startup time, not a request's CPU time). In a new isolate the first endgame searches and claim checks run
// cold, several times slower (a first robot card at 7 cards left took 30-40 ms of CPU in a cold Node process, against
// the free plan's ~10 ms a request). This plays a fixed board with the heuristic, then runs the claim check and
// the endgame search at their 7- and 6-card positions, so the code is compiled before the first request.
// (round 23 warm23) It also plays the leads after the first trick with 8-12 cards left by botPlay, so its rollouts
// (botRollout, rollPick and the heuristic's play-outs) are compiled too: 4 boards' leads (~20 rollouts) at full budget
// with ROLL_WARMUP set (js/bots.js: the try is not counted in botRollStats and no stats change). With that, rollouts
// need no cheap first tries (ROLL_WARM, ROLL_RAMP 0). Bidding: the boards' auctions (it was already warm: first calls
// after the warm-up p95 ~0.6 ms against ~2.4 ms in a cold process, tests/r23-bidcpu.mjs).
// Cost: ~150 ms of CPU in Node (all threads), ~85-120 ms in workerd (npx wrangler check startup; 1 board before: ~35-50).
// It leaves no state that changes a robot's choice: the heuristic, robotClaimCount, the endgame search and the
// rollouts are pure apart from caches of pure results and the solver's scratch tables; the knobs it sets (END_NODES,
// ROLL_WARMUP) are restored in finally. tests/perfsim.mjs WARM=n checks that the decisions stay the same (also with
// ROLL_WARM / ROLL_RAMP set: the rollout try count is untouched).
// (round 30 load30) The warm-up's rollouts use budgets of 150 / 200 cards (2 layouts) instead of 300 / 500: the same
// code paths run (layout pool, play-outs, DD finish) with fewer layouts; leads where fewer than 2 layouts fit the budget are skipped (bots.js ~281), so about 11 of the 20 rollouts run. With wrangler.jsonc keep_names off (same round):
// warm-up 148 -> 81 ms of main-thread CPU in Node, and an isolate's first 30 rollout leads p95 5.8 -> 5.0 ms, max 7.6 ->
// 6.2 (tests/r23-warmcmp.mjs CPU=thread, 6 seeds x 3; HANDOFF-r30-load30.md). Startup (workerd, npx wrangler check
// startup): see the same note.
// (round 32 warm34) The deploy's reported startup rose 160 -> 597 ms over round 32, but the work did not grow: workerd
// startup (npx wrangler check startup on each merge's bundle) stayed ~115-170 ms total, warm-up ~85-110 ms, from af68a43 to
// b5f10ea; the deploy figure is Cloudflare's and swings for the same work. Still cheaper now: rollout leads on 2 boards
// (roll 4 -> 2) and the warm-up's endgame / claim nodes 25000 -> 15000; and dummy's card at trick 1 (round 32 dec32's
// rollouts) runs through botPlay on those 2 boards within ROLL_CARDS1 = card1 (250 cards: 2-3 layouts), so its code is
// warm too. workerd startup, 6 paired runs, median total 137 -> 109 ms (warm-up 98 -> 73). Isolate's first rollout leads
// (tests/r23-warmcmp.mjs CPU=thread ORD=1, seeds c7-c12): first 30 p95 3.98 -> 3.66 ms, max 4.57 -> 4.63; endgame cards
// (ORD=end) unchanged; first trick-1 dummy decision of an isolate (tests/r32-alarmcpu.mjs, ac1 / ac2) 4.62 / 7.95 ->
// 4.49 / 6.61 ms. Decisions identical (tests/perfsim.mjs WARM=1 hashes). HANDOFF-r32-warm34.md.
// (round 44 cold44) Each move is made on a structuredClone of the table, as the server's apply() does
// (src/table-room.js): a clone's objects have other hidden classes (maps) than newTable's object literals, so a warm-up
// on the literal table left type feedback for maps the real tables never have, and the first real board's searches
// deoptimised ("wrong map": remainingHand, currentTrick, applyPlay, trickWinner, bpVoids...). With js/bots.js endPen
// (same round), tests/r32-alarmcpu.mjs ACPU_FIRST, an isolate's first board: quiet machine (load ~3, 40 boards x 3 runs,
// 3 reps) total -1.5 to -2%, slowest alarm -0.25 to -0.3 ms, all 40 boards -1.5 to -2%, p99 -2 to -3%; loaded machine
// (load 6-9, 6 boards, min of 7 runs, 4 seeds x 4 reps) first board -14 to -19%, slowest alarm -0.9 to -1.6 ms. Cost:
// warm-up +~3 ms in Node (55 -> 58 ms with the bundle's load; cloning only before searches costs the same).
// Decisions identical (tests/perfsim.mjs WARM=1 hashes). HANDOFF-r44-cold44.md.
export function warmRobots(G, boards = 1, nodes = 15000, auctions = 1, roll = 2, cards = [150, 200], dummy1 = 2, card1 = 250) {
  // boards: played boards with claim checks and endgame searches; roll: played boards with rollout leads (the first
  // `boards` of them do both; the others stop at 7 cards left); auctions: at least this many robot auctions
  // (passed-out deals count as auctions, not as played boards); dummy1: played boards whose trick-1 dummy card runs botPlay
  // (its follow rollouts, budget card1 cards)
  // (round 32 warm34: back to 15000, see above) (round 31: 15000 -> 25000 with the server's END_NODES) (round 24: nodes 1500 -> 15000, the server's END_NODES (at 20000: the first endgame decisions in a new isolate
  // max ~8.4 -> ~6.4 ms of main-thread CPU, tests/r23-warmcmp.mjs ORD=end WARMN); startup +~30-60 ms in Node; END_NODES is botEndgame's harness knob)
  const g = globalThis, keep = {};
  for (const k of ['END_NODES', 'ROLL_WARMUP', 'ROLL_CARDS', 'ROLL_CARDSD', 'ROLL_CARDS1']) keep[k] = [k in g, g[k]];
  g.END_NODES = nodes; g.ROLL_WARMUP = 1;
  if (cards) { g.ROLL_CARDS = cards[0]; g.ROLL_CARDSD = cards[1]; }
  if (card1) g.ROLL_CARDS1 = card1;
  try {
    let t = G.newTable({ name: 'warm', priv: false, local: false });
    for (const s of G.SEATS) t.seats[s] = { kind: 'robot' };
    t.seed = 'warm-up';
    const need = Math.max(boards, roll);
    for (let b = 0, played = 0; b < need + auctions + 6 && (played < need || b < auctions); b++) {
      G.startBoard(t);
      for (let k = 0; t.phase === 'auction' && k < 60; k++) { t = structuredClone(t); const s = G.turnSeat(t); const r = G.botCall(t.hands[s], s, t.dealer, t.auction, t.vul); G.A.call(t, s, r.call, r.alert); }
      if (t.phase !== 'play' || played >= need) continue;
      const end = played < boards, rl = played < roll, d1 = played < dummy1;
      played++;
      for (let i = 0; i < (end ? 32 : 24) && t.phase === 'play'; i++) {
        t = structuredClone(t); // (each move on a copy, as the server's apply(): see round 44 above)
        const s = G.turnSeat(t), left = 13 - Math.floor(i / 4);
        if (end && i % 4 === 0 && left <= 8) G.robotClaimCount(t, G.controllerOf(t, s), nodes);
        // leads after the first trick with 8-12 cards left: botPlay's rollouts (ROLL_WARMUP: not counted; budget: cards)
        G.A.card(t, s, left <= 7 || (rl && i % 4 === 0 && i >= 4) || (d1 && i === 1) ? G.botPlay(t, s) : G.botPlayH(t, s));
      }
    }
  } finally { for (const k in keep) if (keep[k][0]) g[k] = keep[k][1]; else delete g[k]; }
}
