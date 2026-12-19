# Round 61 card play: research, opening-lead network, endgame budget

**What ships:** the defenders' rollout play-outs are solved double dummy from 6 cards left in each hand (`ROLL_DDD` 6; was `ROLL_DD` 5 since round 29). Declarer is unchanged. `BOT_OFF ddd6`: back to 5.

| Defenders' exact finish from 6 cards | IMPs/board | tricks/board |
|---|---|---|
| r61s4 | +0.020 ± 0.019 | +0.004 ± 0.004 |
| r61s5 | +0.018 ± 0.019 | +0.006 ± 0.004 |
| r61s6 | +0.015 ± 0.019 | +0.006 ± 0.004 |
| r61s7 (`OLDOFF=ddd6`) | +0.027 ± 0.019 | +0.002 ± 0.004 |
| pooled | about +0.020 ± 0.010 | +0.005 ± 0.002 |

Against double-dummy-sampling declarers (`NEWOFF= OLDOFF=ddd6 node tests/r19-vsdd.js 6000 def r61v 12 16`): −0.009 ± 0.030 IMPs, +0.004 ± 0.007 tricks (flat). Exact finish from 4 cards (r61s4): −0.019 ± 0.018, so the trend runs 4 < 5 < 6.

CPU (`tests/r32-alarmcpu.mjs . ac1 40 3`, two runs each): 5 cards p95 4.28 / 4.24 ms, p99 6.56 / 6.69, max 10.5 / 11.5, total 2359 / 2367 ms; 6 cards p95 4.22 / 4.26, p99 6.74 / 6.83, max 11.3 / 12.6, total 2463 / 2475 (+4.5%).

All play runs: `tests/r32-stim.js` NEWEXP=end OLDEXP=end, BASE=js/bots.js, knob set for the new side only (`OLDROLL_*` / `OLDEND_*`), 20,000 boards a seed; IMPs a board for the side that changed, ± one standard error.

## Research (online)

- **BEN** (github.com/lorserker/ben, GPL v3): neural networks trained on human and robot play plus double-dummy sampling. The project already has a JS port under `bridge/ben/` (GPL folder). Its README measures BEN's lead and play against the page robots at +0.28 ± 0.26 and then +0.01 ± 0.24 IMPs a board: no clear edge, and it needs onnxruntime and seconds a decision, far over the server's 10 ms. Nothing copied.
- **αµ** (Cazenave and Ventos 2019, 2021) fixes strategy fusion in sampled double-dummy play; it searches many layouts jointly and costs far more than the server allows.
- **Opening-lead studies** (Pavlicek's leading study, Kidd's Lead Solver) choose leads by double-dummy simulation, as `tests/leadsim.js` does to fit `LEAD_W`.

## Opening lead: network and refit on 200,000 boards (not shipped)

Data: `node tests/leadsim.js gen F 40000 l61X 16 0 0` for X = a..e (true double-dummy result of every lead). Script: scratch `mlp.js` (shared-weight network scoring each suit, inputs: the 40 lead features plus the holding's length, honours and intermediates, the contract, vulnerability; optional auction inputs from `shown()`).

| fit | valid (d) | test (e) |
|---|---|---|
| linear refit, IMP target | +0.010 ± 0.008 | - |
| network, IMP target, 8 hidden | +0.008 ± 0.008 | - |
| linear refit, trick target: notrump | +0.028 ± 0.013 | −0.016 ± 0.014 |
| network, trick target: notrump | +0.032 ± 0.013 | +0.003 ± 0.014 |
| suit contracts, every variant | −0.016 to +0.010 | |

The notrump gain on d did not hold on e. The auction inputs from `shown()` made the linear fit worse (−0.04). The oracle (always the best lead) is +0.68 IMPs a board, so the room is there, but these hand features cannot reach it.

## Endgame search budget

`endstats.js` (scratch): at 8 cards the search hits `END_NODES` on 79-84% of decisions and solves about 7 layouts (18 at 7 cards, 36-40 at 6).

| change | def | decl | note |
|---|---|---|---|
| `END_NODES` 60000 (r61s1) | +0.019 ± 0.007 | +0.009 ± 0.007 | p95 CPU +30%, over-8 ms requests doubled, max over 11 ms: too slow |
| `END_MINL` 4 (r61s2) | −0.002 ± 0.007 | −0.025 ± 0.008 | |
| `END_MINL` 6 (r61s2) | −0.020 ± 0.009 | | a few solved layouts beat the rollouts |
| `END_MINL` 1 (r61s2) | −0.008 ± 0.006 | −0.001 ± 0.006 | 2 stays |
| prune after 3 layouts (r61s3) | −0.048 ± 0.008 | −0.062 ± 0.009 | drop a card never better than the leader so far (cuts nodes 30-50% at 6-7 cards) |
| prune after 5 layouts (r61s3) | −0.038 ± 0.006 | | code removed |

Solver: three follow-suit orders (second hand low; for one side only) used 4-11% more nodes on 1,136 real 7-8 card positions (`nodebench.js`, values identical). Table size 2^14 / 2^18: +11% / −0.6% nodes.

## Where the defenders lose now (leak report, 3,000 boards, depth 8 shipped)

`BASE=js/bots.js SIDE=def NEWEXP=end OLDEXP=end node tests/r32-stim.js 3000 leak r61leak 16`: double-dummy tricks a board. Switches the rule card kept (the rollout agreed or did not run, `why=defSwitch`): suits 0.159, notrump 0.137. The opening lead (`L48`): suits 0.131 (17.5% wrong), notrump 0.112 (26.2%). Switches the rollouts changed (`why=roll`): 0.129 and 0.076. Every follow, discard and endgame group is under 0.05.
