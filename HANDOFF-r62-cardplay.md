# Round 62 card play: faster solver, equal-card check, research (19 Dec, overnight)

**What ships:** a faster double-dummy solver (`claimSolver`, js/bots.js). It returns the same values (benchmark hash 73431bf7 on 1,136 real 7-8 card positions) with 39% fewer nodes. Node units now count work closer to CPU, so the same `END_NODES` budget solves more layouts. Cache bridge-v240.

Changes: partition search (per suit, the lowest rank that mattered, as in DDS) with 16-entry TT sets; the last two tricks solved directly; trump-contract lead ordering (partner can ruff +, opponent can ruff -); a killer lead per (tricks left, seat); TT gen-wrap clearing.

| Measure | Old | New |
|---|---|---|
| nodebench nodes | 9,207,695 | 5,626,478 |
| r32-alarmcpu ac2 total / p95 / p99 (2 runs each) | 4559-4890 / 7.9-8.6 / 12.8 ms | 3825-3886 / 6.8-6.9 / 10.1-10.3 ms |
| Layouts solved on decisions that hit the budget (endbench, server) | 1,418 | 2,156 |

Strength (r32-stim, new vs old, 20,000-board seeds unless noted): declarer r62a2h +0.040 ± 0.010, r62a2f (6k) +0.026 ± 0.018, r62a2c (8k) −0.005 ± 0.016, r62m1 (10.4k, stopped) +0.025 ± 0.014; defenders r62a2g +0.023 ± 0.013, r62a2i (12k) +0.034 ± 0.015, r62a2d (8k) +0.005 ± 0.019, r62m2 (10.4k, stopped) +0.010 ± 0.018. No r19-vsdd run (no knob; the values are identical, only more layouts are solved). **To do:** r32-alarmcpu on an idle machine; maybe raise `END_NODES` with the CPU saved.

## Built, default off: equal-card check (`ROLL_EQPEN`, js/bots.js endPool)

Layouts get misfit points (`ROLL_EQPEN`, 0 = off; measured at 3) when a hidden hand that won a trick would have held the equal card just below the one it played. `ROLL_EQSEEN` 'pd' reads partner and declarer, 'p' partner only. BOT_OFF `eqchk`. Idea from GIB's Bayesian reweighting and BEN's play-consistency penalty (ideas only).

| ROLL_EQPEN 3 | Seed, boards | IMPs/board | tricks/board |
|---|---|---|---|
| pd | a1c1, 20,000 | +0.063 ± 0.012 | +0.013 ± 0.003 |
| pd | a1c2, 20,000 | +0.024 ± 0.012 | +0.006 ± 0.003 |
| p | a1c1, 20,000 | +0.018 ± 0.009 | +0.004 ± 0.002 |
| pd vs DD-sampling declarers | a1v1, 2,500 | +0.007 ± 0.031 | +0.007 ± 0.007 |
| p vs DD-sampling declarers | a1v2, 2,100 | −0.018 ± 0.024 | +0.003 ± 0.005 |

**Before turning it on:** finish r19-vsdd (4,000+ boards), r32-alarmcpu on an idle machine (microbench: +0.09 ms per pool call). Risk: human declarers who win with the higher of equals (falsecards); 'p' is the safer mode. Also in the patch, default off and flat: `ROLL_SWPEN` (partner's switch leads follow leadCardIn), a1s1 +0.007 ± 0.019.

## Measured, not shipped

- **Defenders' switches (diagnosis, 7,000 boards):** candidate generation is fine; the loss is the play-out model. Double dummy on the rollout's own layouts would gain about +0.3 IMPs/board against DD truth, but costs 10-50x the CPU. Prior scaling, fitted corrections, `ROLL_DDSTOP`, a larger 6-card budget: each trades gains vs robots for losses vs DD declarers, or is flat. Bug: at exact finish 6 the node cap is hard-coded 16000, so `ROLL_DDTD` has no effect there. Scratch: `ag/a4/` (patch with default-off knobs, tests/a4diag.js).
- **Opening lead:** a NT lead model with auction features (`lnt5`) +0.0095 ± 0.003 vs robots (100k-board seeds) but −0.008 ± 0.007 vs DD-sampling declarers; K from KQxx vs NT gains double dummy (+0.021 on test set e) but −0.002 ± 0.002 played out. Suit leads: nothing beat the shipped model on held-out data. The auction does not recover the hidden-hand information worth +0.26 IMPs. Scratch: `ag/a5/` (patch, fits, and r32-stim-skip.js / r19-vsdd-skip.js, which skip boards whose lead is unchanged: 15x faster lead tests, worth adding to tests/).
- **Endgame layout evaluation (stopped unfinished, against the old solver):** screening mixed (def +0.017 ± 0.009 on 20k, but −0.034 ± 0.017 vs DD-sampling declarers; decl +0.038 ± 0.012 and −0.118 ± 0.033 on different variants). Scratch: `ag/a3/` (patch.diff, lz*.txt, vsdd*.txt). Redo against the new solver.
- **Literature (not built):** αµ and EPIMC cost 4-13x PIMC; lead shortlisting with DD needs 13-card solves; signal inference (attitude) −0.012 ± 0.021.

Patches, logs and scripts from this round are saved in `~/Projects/bridge-r62-work/` (a1 equal-card, a3 endgame, a4 switches, a5 leads, leaddata: the 200,000-board lead files l61a-e.jsonl; outside the repo; a5/w/prep.js rebuilds its *.prep.json). The `ag/aN/` paths above refer to those folders.

## Afternoon (19 Dec, 16:00-17:00)

- **Solver CPU on an idle machine** (`tests/r32-alarmcpu.mjs . ac3 40 3`, old 823570e vs new, alternating old/new/new/old): total 2489 / 2319 / 2353 / 2782 ms, p95 4.42 / 4.35 / 4.39 / 5.10, p99 7.08 / 6.56 / 6.36 / 7.44, max 11.8 / 12.6 / 12.4 / 13.4. New is about 7-15% lower in total, p95 the same or lower, worst request about the same.
- **`END_NODES` 55000 vs 45000 with the new solver** (r32-stim, 14,000 boards): defenders r62n1 +0.012 ± 0.007 IMPs (+0.003 ± 0.002 tricks, 328 boards changed); declarer r62n2 +0.011 ± 0.007 (+0.003 ± 0.002). Pooled about +0.0115 ± 0.005. CPU only measured under load 50-74: total about +5%, p95 similar (too noisy). Second defenders' seed r62n3 (15,400 boards): −0.002 ± 0.006, +0.000 ± 0.001 tricks. **Not shipped**: the first seed's gain did not repeat.
- **Rollout node cap at exact finish 6 is now `ROLL_DDT6`** (was a hard-coded 16000; same value, play identical, perfsim hash 4c5f41e504dc). `ROLL_DDT`/`ROLL_DDTD` apply only to finishes from 5 or fewer cards. 24000 vs 16000 (defenders, seed 6204, 4,000 boards): −0.014 ± 0.023 IMPs, rollout time about 1.5-1.8x and the worst call over 2x: keep 16000.
- **Equal-card check, more evidence** (still default off):
  - vs DD-sampling declarers, 'pd', seed r62c1, 1,400 boards (stopped): +0.029 ± 0.047 IMPs, +0.019 ± 0.011 tricks. With a1v1: no sign of a loss.
  - Weight 6 vs 3 (seed r62c3, 4,974 boards): only 5 boards changed, −0.001 ± 0.002. 3 is enough; more weight needs a different mechanism (drop or reweight violating layouts).
  - Declarer reading the defenders ('o'), seeds r62c2 (4,954) and r62c2b (2,976): +0.009 ± 0.018 and +0.030 ± 0.023 IMPs, pooled about +0.017 ± 0.014 IMPs, +0.008 ± 0.004 tricks. Needs 20,000-board seeds and a run against DD-sampling defenders.
  - **To turn 'pd' on:** r32-alarmcpu on an idle machine. Main risk: human declarers who falsecard (win with the higher of equals); 'p' is the safer mode.
