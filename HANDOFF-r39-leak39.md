# Round 39 leak39: where server-strength robots lose tricks against double dummy

## Summary

- **What:** a map of the tricks the robots lose against double dummy (DD) at server strength (endgame search and rollouts on), and which losses a single-dummy (SD) player could avoid.
- **Why:** earlier leak numbers came from heuristic-only runs. At server strength, rollouts or the endgame search pick almost every card.
- **How:** new script `bridge/tests/r39-leakmap.js`, run on 2,000 boards (seed leak39) and 1,500 boards (seed leak39b, with a comparison of the rollout's card against the heuristic's own card).

Main results:

1. Total loss: **2.03 tricks/board** (declarer side 0.96, defenders 1.07). 4.7% of decisions lose a trick.
2. **85% of the loss is in the rollout zone (13-8 cards left): 1.73 tricks/board**, with 7.3% of decisions wrong. The endgame zone (7 or fewer) loses only 0.30 tricks/board, 1.6% of decisions wrong, and almost all of that is DD hindsight (0.03 tricks/board SD-avoidable).
3. Of the full 2.03 tricks/board, about **0.49 tricks/board is SD-avoidable** (sdLoss 0.5 or more), 0.90 at sdLoss 0.25 or more, and 0.15 at sdLoss 1 or more.
4. **The rollouts' own changes lose DD tricks.** When a rollout replaces the heuristic's card, the new card is wrong in 22% of decisions (6% when the rollout keeps the heuristic's card). Against the heuristic's card, rollout changes cost **-0.103 DD tricks/board for declarer** and -0.016 for defenders (seed leak39b). But in real play against the robot defenders, the same changes gain: a higher margin (ROLL_M 1.5) lost -0.067 ± 0.024 tricks/board (-0.25 ± 0.11 IMPs) in a paired test. So the rollouts win tricks because the robot defenders misdefend in the play-outs and at the table. They do not win tricks because they play better single dummy. Against stronger defenders these changes probably cost tricks.

## The script

`node tests/r39-leakmap.js [boards=1000] [seed=leak39] [workers=3]` (from `bridge/`).

- Plays each board with js/bots.js in all four seats, with BOT_EXP 'end' always on and server budgets (no t.local). At every decision with more than one distinct card, it solves the real position DD.
- Each decision is one record with these fields:
  - side, strain and cards left
  - zone: roll (13-8 cards left) or end (7 or fewer)
  - decision type: olead, lead, follow, discard or ruff
  - position in the trick
  - rule: botWhyLast
  - engine: `end*` (endgame search changed the card), `end=` (search ran and kept the heuristic's card), `roll*` and `roll=` (the same for a rollout), or `heur` (neither ran)
  - loss in DD tricks
- SD check: for every decision that lost a trick, and for every rollout change, the script deals SD=20 layouts of the cards the chooser cannot see. It keeps the hand lengths and the voids already shown, but uses no auction inference. It solves each layout DD. sdLoss is the chosen card's mean tricks below the best card's mean. A loss with sdLoss of 0.5 or more (SDFIX) counts as fixable. The rest counts as DD hindsight.
- For a rollout change it also records the heuristic's card (BOT_OFF roll) and that card's DD and SD loss.
- Env:
  - OUT=f.jsonl: save every record. REPORT=f.jsonl: report from saved records, with no play.
  - BY=field: an extra slice.
  - G=a,b with DUMP=regex (and DUMPSD=x): print the positions of matching lost decisions.
  - NEWEXP / NEWOFF / ROLL_* / END_* work as in r32-stim.
- Speed: about 2.3 boards/s with 3 workers. 2,000 boards take 15 minutes.

## Ranked buckets (seed leak39, 1,988 boards played)

Columns: tricks lost per board, SD-avoidable tricks per board, fraction of decisions wrong, mean sdLoss of the wrong decisions.

| # | Bucket | lost/bd | fixable/bd | wrong | sdLoss | Verdict |
|---|---|---|---|---|---|---|
| 1 | decl leads, rollout zone (all rules) | 0.484 | 0.192 | 12.7% | 0.43 | **Largest fixable bucket.** Its core is the rollout's changes (row 2). |
| 2 | decl, roll* (rollout changed the card; leads and follows) | 0.312 | 0.173 | 22.1% | 0.57 | **Fixable as SD play**, but see main result 4. NT leads: 0.101 lost, 0.066 fixable, 27.8% wrong, sdLoss 0.73. Suit leads: 0.127 / 0.057. Suit follows: 0.048 / 0.027. NT follows: 0.036 / 0.022. |
| 3 | def switches (defSwitch, rollout kept it), suit + NT | 0.148 + 0.109 | 0.015 + 0.023 | 15-20% | 0.16-0.26 | Mostly DD hindsight (with no auction inference: an upper bound on the hindsight). |
| 4 | opening leads (L48), suit + NT | 0.140 + 0.137 | 0.001 + 0.024 | 17% / 30% | 0.09 / 0.21 | DD hindsight. Some NT leads are SD-visible (0.024). |
| 5 | def, roll* (rollout changed the switch or follow) | 0.167 | 0.037 | 21.4% | 0.32 | Mostly hindsight. Net DD effect of the changes is -0.016/bd. |
| 6 | def follows, rollout zone, heuristic only (L183, L201, L162, flFit) | ~0.09 | ~0.03 | 3-6% | 0.2-0.8 | flFit in NT and suit follows (2nd hand) is SD-visible: 0.008 + 0.007 fixable. |
| 7 | decl rollout-zone discards and ruffs (heuristic discFit, L206: no rollout covers them) | 0.031 + 0.031 + 0.011 | 0.015 + 0.013 + 0.004 | 4-8% | 0.36-0.50 | **Fixable but small.** Seen: discarding from dummy's long running suit, unguarding a king, discarding instead of ruffing. |
| 8 | decl 3rd-hand follows (3rdTop, 3rdFin) | ~0.08 | ~0.01 | 6-14% | 0.04-0.24 | Hindsight. |
| 9 | endgame zone, all (end= and end*) | 0.299 | 0.031 | 1.6% | 0.11-0.19 | **Hindsight.** The endgame search is close to SD-optimal. Nothing to gain here. |

By cards left, the declarer side's loss is flat from 12 to 8 cards (0.12-0.17 per card count). It drops at 7 cards, where the endgame search takes over. The defenders lose 0.32 at 13 cards (the opening lead), then 0.10-0.14 per card count down to 8.

## Rollout changes against the heuristic's card (seed leak39b, 1,488 boards)

| Decision | changes | DD gain/bd | better / worse | SD gain per change |
|---|---|---|---|---|
| decl suit lead | 707 | -0.044 | 79 / 131 | -0.051 |
| decl NT lead | 328 | -0.025 | 39 / 62 | -0.138 |
| decl suit follow | 373 | -0.011 | 52 / 63 | +0.027 |
| decl NT follow | 173 | -0.023 | 24 / 50 | -0.113 |
| def suit lead | 602 | -0.013 | 91 / 102 | -0.005 |
| def NT lead | 126 | +0.011 | 35 / 20 | +0.049 |
| def suit follow | 183 | -0.005 | 26 / 32 | -0.117 |
| def NT follow | 85 | -0.009 | 10 / 20 | -0.005 |

Typical case (board 61 of seed leak39):
- In 3NT, declarer holds DAK932 opposite DQJ764 and CAK976 opposite CJ53, with 11 top tricks once SA wins trick 1. The rollout leads H5 instead of DA. It scores H5 at +5.8 IMPs a layout, because in 4 of 5 layouts its heuristic play-out after DA goes down. After H5, the heuristic defenders do not unblock the spades.
- At the table this cost 1 trick (10 instead of 11). Against DD it cost 5.
- On board 43 (4♠X), the rollout leads SQ into SK instead of running AKJxx of clubs: 4 tricks lost. Same cause: noisy, robot-model play-outs with 5-10 layouts.

## Experiments (paired, tests/r32-stim.js, NEWEXP=end OLDEXP=end, SIDE=decl, BASE=js/bots.js)

- ROLL_M 1.5 against 0.5 (fewer rollout changes): -0.253 ± 0.105 IMPs/board, -0.067 ± 0.024 tricks/board (500 boards). Worse against robot defenders. Stopped early.
- New knob **ROLL_PRD** (js/bots.js, default 0, off): the defenders' fitted-weight prior (ROLL_PRIOR, round 32) for declarer's lead rollouts.
  - PRD 1, seed m39b, 2,000 boards: +0.074 ± 0.053 IMPs/board, -0.002 ± 0.014 tricks/board.
  - PRD 2, seed m39d: -0.085 ± 0.021 tricks/board at 1,000 boards. Stopped.
- The knob stays off. Robot play is unchanged. npm test passes. tests/sim.js: errors 0, long 0.

Results, 6,000 boards each:
- PRD 1 (m39c): -0.021 ± 0.031 IMPs/board, **-0.022 ± 0.008 tricks/board**.
- PRD 0.5 (m39e): -0.024 ± 0.023 IMPs/board, **-0.026 ± 0.007 tricks/board**.

Both lose tricks against the robot defenders. A prior that pulls declarer's rollouts back toward the fitted lead weights is not the fix. The knob stays off.

## Open findings / next steps

1. The biggest SD-fixable loss is the rollout's own changes (0.17 tricks/board for declarer). They still help against the robot defenders, because the robots misdefend in the same way as the play-outs that the rollout uses. Before this is "fixed", measure against stronger defenders (tests/r19-vsdd.js, DD-sampling defenders), where these changes should hurt. Options:
   - more layouts per decision (CPU bound)
   - DD play-outs for the defenders inside the rollout
   - a veto when the heuristic's card is a top winner and the visible top tricks already make the contract
2. The endgame search (7 or fewer cards) and the opening leads are DD hindsight. Do not spend rounds on them.
3. Declarer's discards and ruffs in the rollout zone (heuristic discFit, L206) are SD-visible errors with no rollout coverage. They are small (about 0.03 tricks/board fixable) but cheap to target.
4. The SD check uses no auction inference. Some of what it calls hindsight (defender switches, opening leads) could be SD-fixable with the auction.
