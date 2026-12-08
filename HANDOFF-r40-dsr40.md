# Round 40 dsr40: declarer's discards and ruffs (8-12 cards left)

## Summary

- **What:** new rollout for declarer's discards (and, behind the knob, ruffs) in the rollout zone. On for NT discards only (ROLL_VOID 1, ROLL_VSEL 'n').
- **Why:** no rollout covered these decisions. The heuristic (discFit, L206) lost ~0.07 tricks/board against DD, ~0.03 SD-visible.
- **Result:** declarer +0.033 ± 0.010 IMPs/board, +0.010 ± 0.002 tricks/board against robot defenders (10,000 boards, 2 seeds). Against DD-sampling defenders: +0.051 ± 0.017 IMPs/board, +0.011 ± 0.004 tricks. CPU unchanged.

## Leak map (tests/r39-leakmap.js, 500 boards, seed leak39)

| bucket | lost/bd | fixable/bd | wrong | sdLoss |
|---|---|---|---|---|
| decl NT discard, heur discFit | 0.036 | 0.018 | 9.0% | 0.64 |
| decl suit ruff, heur L206 | 0.018 | 0.004 | 3.5% | 0.28 |
| decl suit discard, heur discFit | 0.012 | 0.004 | 5.3% | 0.36 |

By position: fourth-hand discards (pos 3) are worst (0.022 lost, 0.014 fixable, sdLoss 0.84). Ruffs are mostly DD hindsight.
Seen in the dumps: dummy discards from its long running suit (#152, #222, #499), a guard or an entry card goes (#24, #206: DK7 opposite DAQ64, discarding the 7 blocks the suit), a stopper is bared (#273).

## The change (js/bots.js botRollout)

- `vd`: declaring side, following (pos 1-3), void in the led suit, 12 or fewer cards left, ROLL_VOID on (or BOT_EXP 'rollvoid'), and the kind is in ROLL_VSEL (n: NT discard, s: suit-contract discard with no trumps, r: suit contract holding a trump).
- Candidates: the heuristic's card, the cheapest winning ruff, the lowest trump, the lowest card of each other suit (not the led suit, not rc's suit), ROLL_NV 4 in all.
- Budget ROLL_CARDSV 600 cards, ROLL_KV 8 layouts, margin ROLL_MV 0.5. BOT_OFF rollfol switches it off too.
- On the dumped boards, the rollout fixes #97, #119, #152, #206, #222. It keeps the heuristic's card on #244, #273, #448, #499 (the robot play-outs do not punish it).

## Measurements

tests/r32-stim.js SIDE=decl, BASE=js/bots.js, NEWEXP=end,rollvoid OLDEXP=end (paired):

| setting | seed | boards | IMPs/board | tricks/board |
|---|---|---|---|---|
| all kinds (nsr), 5 layouts / 400 cards | v40a | 3,000 | +0.011 ± 0.027 | +0.003 ± 0.006 |
| NT discards, 8 / 600 | v40b | 4,000 | +0.038 ± 0.016 | +0.010 ± 0.004 |
| NT discards, 8 / 600 | v40c | 6,000 | +0.030 ± 0.013 | +0.009 ± 0.003 |
| suit discards on top of NT (ns vs n), NEW/BASE copies | v40f | 4,000 | +0.006 ± 0.005 | +0.000 ± 0.001 (18 boards changed) |

tests/r19-vsdd.js decl (DD-sampling defenders, K=12), NEW=knob on, BASE=knob off, NT discards, seed v40e, 2,000 boards: **+0.051 ± 0.017 IMPs/board, +0.011 ± 0.004 tricks/board** (36 boards changed).

tests/r32-alarmcpu.mjs (ac1, 40 boards, 3 runs): off p95 4.26 ms, max 6.98; on p95 4.19, max 7.60; none over 8 ms.

npm test passes. tests/sim.js: errors 0, long 0.

## Open

- Suit discards and ruffs: not on. Ruffs are mostly DD hindsight; the all-kinds run was flat.
- Cases the rollout keeps wrong (#273 3NT: S discards ST from SKT instead of a club) come from robot play-outs that do not punish the bared stopper. A heuristic rule (keep guards of suits the opponents may run; never discard from the side's long running suit in NT) could add to this.
