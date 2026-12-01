// (round 19 perf13) Warm-up for the robots' code, run once when the server's isolate starts (src/worker.js, global
// scope: the startup time, not a request's CPU time). In a new isolate the first endgame searches and claim checks run
// cold, several times slower (a first robot card at 7 cards left took 30-40 ms of CPU in a cold Node process, against
// the free plan's ~10 ms a request). This plays a fixed board with the heuristic, then runs the claim check and
// the endgame search at their 7- and 6-card positions, so the code is compiled before the first request.
// It leaves no state that changes a robot's choice: the heuristic, robotClaimCount and the endgame search are pure
// apart from caches of pure results and the solver's scratch tables; botPlay is called only with 7 or fewer cards
// left, where botRollout returns before it counts a try (its first tries in an isolate are warm-ups of its own).
// tests/perfsim.mjs WARM=n checks that the decisions stay the same.
export function warmRobots(G, boards = 1, nodes = 1500) { // boards: played boards (passed-out deals don't count)
  // (smaller node budgets than a real decision: enough to compile the search; END_NODES is botEndgame's harness knob)
  const g = globalThis, had = 'END_NODES' in g, old = g.END_NODES;
  g.END_NODES = nodes;
  try {
    const t = G.newTable({ name: 'warm', priv: false, local: false });
    for (const s of G.SEATS) t.seats[s] = { kind: 'robot' };
    t.seed = 'warm-up';
    for (let b = 0, played = 0; b < 6 && played < boards; b++) {
      G.startBoard(t);
      for (let k = 0; t.phase === 'auction' && k < 60; k++) { const s = G.turnSeat(t); const r = G.botCall(t.hands[s], s, t.dealer, t.auction, t.vul); G.A.call(t, s, r.call, r.alert); }
      if (t.phase !== 'play') continue;
      played++;
      for (let i = 0; i < 32 && t.phase === 'play'; i++) {
        const s = G.turnSeat(t), left = 13 - Math.floor(i / 4);
        if (i % 4 === 0 && left <= 8) G.robotClaimCount(t, G.controllerOf(t, s), nodes);
        G.A.card(t, s, left <= 7 ? G.botPlay(t, s) : G.botPlayH(t, s));
      }
    }
  } finally { if (had) g.END_NODES = old; else delete g.END_NODES; }
}
