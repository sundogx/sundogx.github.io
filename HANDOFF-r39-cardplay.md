# Round 36 card-play agents: shared brief

Several agents improve robot card play at once, each in a single area. Robot play code: js/bots.js (heuristics plus rollouts), js/declarer.js, js/defence.js and js/ddplay.js (double-dummy, DD).

- Read HANDOFF-r39-common.md first. Deadline: commit by 03:05 PST.
- Stay in your area. Put every change behind a knob (a constant or flag in js/bots.js; follow how the existing ROLL_* and other knobs are defined) and keep edits local. The other nine agents edit the same files, so do not reformat, move or rename shared code.
- Measure with the paired harnesses: tests/r32-stim.js (heuristic defenders) and tests/r19-vsdd.js (DD-sampling defenders, SIDE=decl|def, K=12). Look in tests/ for others, such as tricks-lost-vs-DD tools and r2x/r3x play scripts. First find how much your area loses against DD, then fix the worst pattern you find.
- Keep a change only if it is a clear gain: positive against at least one defender type, not negative against the other, IMPs/board and tricks/board each with ± SE, on enough boards (thousands). Otherwise leave the knob off and report the numbers.
- CPU: tests/r32-alarmcpu.mjs p95 and max must not get meaningfully worse.
- Run npm test and tests/sim.js (errors 0, long 0). If robot play changes, mention it in the report. There is no DR.BV bump for play.
- Write HANDOFF-r39-<name>.md in your worktree root.
- IMPORTANT (round 38 finding): at server strength, robots pick almost every card with rollouts (8-13 cards left) or the endgame search (7 or fewer). tests/r32-stim.js runs neither unless you pass NEWEXP=end OLDEXP=end (and OLDEND_X / OLDROLL_X to pin the old side). Always measure with them on. Heuristic-only numbers overstate what rule changes gain.
