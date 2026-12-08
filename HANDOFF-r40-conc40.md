# r40-conc40: shorter app.js, render.js, analysis.js, drills.js (same behaviour)

Branch r40-conc40. Only bridge/js/{app,render,analysis,drills}.js changed (plus the generated js/min/ copies and sw.js HASH). No robot code touched; DR.BV unchanged.

## What changed
- Dead code: `amDriver` (always `t.local`), `plateHTML`'s empty `tag`, `startReplay`'s unused first `step` and alias variables, `robotDDCardStd`'s unused `prefer`.
- Merged duplicates:
  - `reviewFlat` (analysis.js) now also builds the replay's card list (app.js).
  - `ddJobWorkerURL()` (analysis.js) is the one solver-worker source for the play review and Your mistakes (drills.js had a copy).
  - `nPlayed`, `callAction`, `pausedBanner`, `resShort`, `stopRobot` (render.js).
  - `sgn` and `ddKill` (analysis.js).
  - `startLobby`, `askLeave`, `closeDrawer`, `closeMore`, `recentTables` (app.js).
  - `drAnswered`, `drView`, `drCall`, `drKill` (drills.js).
- Simpler code: undo and claim banners as one expression each, one IMP line in `otherLine`, `?.` for buttons that only some windows have.

## Checks
npm test -- 2 passed, and sim.js gave errors 0, long 0. These Playwright tests passed: walk33, errs35 (desk and phone), lazyload, sweep35, defence, declarer, counting.

## Open
- Not changed on purpose: the Prefs migrations (`autoPlayOff`, the old `bridge-contrast` key) and the old single-key practice save format. Removing them would change what returning users get.
- bx.js, bidpractice.js and leadtrainer.js still repeat the lobby restart that `startLobby()` now does. They could call it.
- claimrest.js and net.js still count played cards themselves (`nPlayed` would do).
