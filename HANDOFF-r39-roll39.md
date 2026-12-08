# r39-roll39: rollout and endgame budgets at server strength

All runs: tests/r32-stim.js NEWEXP=end OLDEXP=end BASE=js/bots.js, new knob vs main's value pinned with OLDROLL_X / OLDEND_X,
6 workers. IMPs/board (tricks/board), ± SE. CPU: tests/r32-alarmcpu.mjs ac1/ac2, 40 boards, min of 4 runs, configs interleaved.

## Changed defaults (js/bots.js)
- END_NODES 25000 -> 35000. Declarer +0.022 ± 0.011 / +0.012 ± 0.008 / +0.013 ± 0.010 (s39a 6k, s39b 10k, s39c 10k): pooled ~+0.015 ± 0.005 (tricks +0.006 ± 0.001). Defenders +0.008 ± 0.011 / +0.016 ± 0.008 / +0.017 ± 0.008: pooled ~+0.015 ± 0.005 (tricks +0.004 ± 0.001).
- ROLL_KD 5 -> 7, ROLL_CARDSD 500 -> 700 (defenders' switches). Def +0.032 ± 0.025 / +0.022 ± 0.019 / +0.041 ± 0.018: pooled ~+0.032 ± 0.012 (tricks +0.009 ± 0.002). Declarer unaffected (defender-only knob).
- ROLL_CARDS 600 -> 800 (declarer's leads). Decl +0.033 ± 0.024 / +0.039 ± 0.019 / +0.016 ± 0.019: pooled ~+0.029 ± 0.011 (tricks +0.006 ± 0.003).
- All three together vs main, fresh seed s39d 10k: declarer +0.094 ± 0.021 (+0.016 ± 0.005), defenders +0.030 ± 0.020 (+0.009 ± 0.005).

## Not better
- ROLL_NC 2 + ROLL_K 14 (more layouts, fewer candidates, declarer): -0.030 ± 0.038 (-0.010 ± 0.009).
- ROLL_NCD 2 + ROLL_KD 8 (defenders): -0.010 ± 0.030.
- ROLL_CARDS 1000: +0.022 ± 0.028 (s39a), and CPU max up to 8.3 ms with 1 alarm over 8 ms on a busy machine.
- END_NODES 30000: decl +0.014 ± 0.006, def +0.005 ± 0.005 (2 seeds): less than 35000 for p95 +0.35 ms.
- END_NODES 45000: decl +0.026 ± 0.012, def +0.040 ± 0.012 (s39a) — the largest gain, but p95 +50% and 6-14 alarms over 5 ms (busy machine). Next step if CPU is freed.

## CPU trade-off (r32-alarmcpu, quiet machine, p95 / p99 / max ms)
- main: 1.63-1.83 / 1.9-2.1 / 2.8-3.7
- END_NODES 35000: 2.04-2.14 / 2.4-2.6 / 3.0-3.9
- ROLL_CARDS 800: 1.68-1.72 / 2.1-2.3 / 3.6-3.9
- ROLL_KD 7 / CARDSD 700: 1.67-1.71 / 2.0-2.2 / 2.9-3.9
- all three: 2.09-2.11 / 2.4-2.5 / 3.5-3.9, 0 over 5 ms
- Busy machine (load 100+): main p95 2.7 max 4.5-5.8; END 35000 p95 3.3-3.5; END 45000 p95 4.0, over5 6-14; CARDS 1000 max 7.8-8.3.
- Final paired check, new defaults vs old values pinned by env, busy machine (load ~25-35), 2 reps x ac1/ac2: old p95 2.57-2.80, p99 3.0-3.3, max 4.3-5.9, over5 0-1; new p95 2.90-3.43, p99 3.5-4.2, max 4.9-6.4, over5 0-4; over8 0 for both.
- Fallback if CPU is a concern: END_NODES back to 25000 removes most of the p95 rise (keeps ROLL_KD 7 / CARDSD 700, which is CPU-flat).
- END_NODES drives p95 (most decisions at 2-7 cards); ROLL_CARDS drives the max (first leads of a board).

## Notes
- Harness pitfall: in zsh, `env $cfg` with several VAR=v in one string sets one variable (no word splitting) and the knob silently falls back to default. Use bash or ${=cfg}.
- END_NODES_PAGE (30000) is now below the server's 35000; not changed (page budget, not measured here).
- src/warm.js warms at fixed budgets (15000 nodes, 150/200 cards): unchanged.

## Checks
- npm test -- 2: all pass (tests/ddtest.js 200 failed once under heavy machine load, passed when rerun alone). tests/sim.js: errors 0, long 0 (both runs).
- Robot play changes (larger budgets); no DR.BV bump (play only).
