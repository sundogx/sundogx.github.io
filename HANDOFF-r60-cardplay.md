# Round 60 card play: defence and robot CPU

**What ships:** the server robots' endgame search starts at 8 cards left instead of 7, for defenders (`END_TRICKSD`) and declarer (`END_TRICKSC`). `END_TRICKS` 7 still marks where the rollouts stop; the page's practice robots keep `END_TRICKS_PAGE` 7. Test knobs: `ROLL_ENDD` (the defenders' depth); `BOT_OFF` `endd8` / `endc8` (back to 7, for tests/r19-vsdd.js).

All runs: `tests/r32-stim.js` SIDE=def (or decl) NEWEXP=end OLDEXP=end, BASE=js/bots.js with the knob set for the new side only (`OLDROLL_*`), 20,000 boards a seed unless noted; IMPs and tricks a board for the side that changed, ± one standard error.

## Shipped

| Defenders' endgame depth 8 | IMPs/board | tricks/board |
|---|---|---|
| seed r60s1 | +0.019 ± 0.009 | +0.009 ± 0.002 |
| seed r60s2 | +0.025 ± 0.010 | +0.012 ± 0.002 |
| seed r60s3 | +0.030 ± 0.009 | +0.010 ± 0.002 |

CPU goes down, because at 8 cards the search is cheaper than the rollouts it replaces. `tests/r32-alarmcpu.mjs . ac1 40 3`, two runs each: depth 7 p95 4.52 / 4.24 ms, max 8.48 / 7.18; depth 8 p95 4.07 / 4.01, max 6.44 / 6.45, total about 7% lower. In the stim harness: 3.75 against 4.24 ms a card (r60s1).

| Declarer's endgame depth 8 (defenders at 8 on both sides) | IMPs/board | tricks/board |
|---|---|---|
| seed r60s4 | +0.011 ± 0.009 | +0.006 ± 0.002 |
| seed r60s5 | +0.025 ± 0.010 | +0.009 ± 0.002 |
| seed r60s6 | +0.050 ± 0.009 | +0.013 ± 0.002 |
| r60s1 (base from the depth-7 cache) | +0.014 ± 0.009 | +0.006 ± 0.002 |

Against double-dummy-sampling opponents (`tests/r19-vsdd.js 6000 side r60v 12 16`, `OLDOFF=endc8` / `endd8`): declarer +0.029 ± 0.015 IMPs (tricks +0.010 ± 0.004); defenders −0.001 ± 0.013 (tricks +0.006 ± 0.004), flat.

Declarer depth CPU (`tests/r32-alarmcpu.mjs . ac1 40 3`, two runs each, defenders at 8): depth 7 p95 4.40 / 4.36 ms, p99 6.15 / 5.97, max 12.1 / 12.9; depth 8 p95 4.23 / 4.40, p99 6.53 / 6.61, max 10.6 / 10.6; total within 2%. In the stim harness 5.4-6.5 ms a card against about 4.4.

## Measured and not shipped

- **Depth 9** for defenders: +0.015 ± 0.011, tricks +0.010 ± 0.003, and about 45% more CPU a card than depth 8 (5.4 against 3.8 ms in the harness, max 36 ms). No better than 8.
- **Rollout knobs, defenders** (r60s1): `ROLL_NCD` 4 switch candidates −0.019 ± 0.013; `ROLL_MFD` 1.0 +0.002 ± 0.006; fourth-hand follow rollouts (`ROLL_FPOS` 13) +0.007 ± 0.008; `ROLL_M3` 1.0 −0.004 ± 0.007; switch prior 1.0 (`ROLL_PRN`/`ROLL_PRS`) +0.007 ± 0.011. All flat: the defenders' rollout budgets and margins are tuned out, as rounds 31 and 42 found.
- **Play check** (layouts on which the heuristic would not have played a hidden hand's latest card, not the opening lead, cost 2 misfit points; the best 48 layouts checked): rollouts −0.002 ± 0.021, rollouts and endgame +0.008 ± 0.022 (10,000 boards), at 6-7 times the CPU a card. The robots' real cards mostly come from the rollouts and the search, not the heuristic, so the check marks true layouts as misfits. Code removed.
- **Endgame scored in IMPs** against the heuristic's card per layout (as the rollouts score) instead of total points: defenders −0.001 ± 0.003 (101 boards changed), declarer +0.003 ± 0.003. Code removed.
- **Transposition table kept between solves** (one generation per trump suit and side; a position's bounds hold whatever deal it came from; npm test passes with it on): play almost unchanged (45 boards changed for the defenders, −0.001 ± 0.001), `tests/r32-alarmcpu.mjs` total −4% (2074 → 1989 ms, p95/p99/max unchanged). Not shipped: the gain is small and robot play would depend on what the isolate solved before. With depth 8 it adds nothing (+0.021 ± 0.009 against +0.019). Code removed.

## Where the defenders still lose (leak report)

`NEWEXP=end node tests/r32-stim.js 2000 leak r60leakE`: shipped robots lose 0.95 double-dummy tricks a board on defence (the heuristic alone 1.19). About a quarter is the opening lead (0.245: suits 17% wrong, notrump 26%), which has no rollout: opening-lead rollouts lost twice (rounds 19 and 31), and a sampled lead needs 13-card solves the server can't afford. Switches the heuristic chose 0.243, switches the rollouts chose 0.196, follows about 0.17, discards and the endgame about 0.13.

## Speed

`tests/perfsim.mjs` CPU profile (20 boards): rollouts 59% of robot CPU, the endgame search 26%; the claim/endgame solver's `trick()` 24% self time, spread evenly over lines earlier rounds already tuned. No identical-play speedup found this round beyond the kept table above.
