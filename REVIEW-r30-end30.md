# Review: branch r30-end30 (endgame search candidate dedupe)

## Verdict: MERGE

The new rule is correct. It never merges two cards that are not equal. It is slightly conservative, so a few extra candidates cost search nodes. The node budget still caps the cost. With END_GONEOLD=1 the robots play exactly as on main. My own runs agree with the handoff's numbers.

## Correctness of the rule (bridge/js/bots.js:518-524)

New `gone` = cards of completed tricks + cards of the trick in progress that are neither the led suit nor trumps. The old `gone` was every card played, so the new set is always a subset of the old one. Cards are merged only when every rank between them is in `gone`, so the new code merges only where the old code also merged. It can add candidates but never drop them.

Is every merge it still makes sound? Take own cards x < y in suit S, with every rank between them either in a completed trick or a discard on the table:
- S is neither led nor trumps: x and y are both discards and both lose. After the trick every rank between them is out of play. They are equal.
- S is the led suit or trumps: the cards between x and y are all out of play, so no card on the table and no card still to come lies between them. x wins exactly when y wins. They are equal.
- Opening lead (no tricks) and own lead after a full trick (`cards.length === 4`): every card counts as gone, as before. Correct.
- NT: strain is `'N'` (engine.js:125), which never matches a card suit. Correct.

The cases you asked about:
- **Led-suit cards on the table below the current winner** (e.g. Q winning, 9 also played, own T and 8): the rule keeps the 9 in play, so T and 8 stay distinct although both lose. Conservative: only extra nodes.
- **Trumps on the table in a suit contract:** a ruff that is winning correctly splits own trumps (overruff vs underruff). A trump already overruffed (beaten) is conservative, as above.
- **Led-suit cards after a ruff:** none of them can win any more, but the rule keeps them in play. Conservative.
- **Partner's card currently winning** (e.g. partner's 9, own T and 8): this correctly stays split, because overtaking changes who leads next.

The exact rule would be: every card of the trick in progress is gone except the current winning card. The branch rule keeps more cards in play than that, so it only costs nodes in rare positions. This is optional and not needed for merge.

Minor (cosmetic): the comment at bots.js:519 says a card on the table "splits a run when it can still win the trick (led suit or trump)". In fact every led-suit or trump card splits a run, including ones that are already beaten. Suggested wording: "a led-suit or trump card on the table splits a run (conservative: only the current winner has to)".

Real fixes seen in my identity run (examples where main played a card that loses to the card on the table):
- HQ H7 on table, hand HK HJ: main HJ, branch HK.
- CQ C9 on table, hand CK CT: main CT, branch CK.
- CK C4 on table, hand CA CQ CT (NT): main CT, branch CA.

## Node budget / CPU (bots.js:550-616)

- Each solve gets `Math.max(1, budget - nodes)`, and the layout loop stops at `nodes >= budget`, as before. More candidates mean more solves per layout, so fewer layouts fit in the budget. The total cost is still capped by END_NODES.
- If fewer than 4 layouts fit, the search returns null (`n < 4`) and the heuristic card is played. That is a safe fallback.
- New calls appear where there used to be 1 candidate and now there are 2. These are capped by the same budget. There can be no blow-up.

## Identity with END_GONEOLD=1 (bots.js:521-522)

With the knob set, `gone = playedCards(play)` and the new loop is skipped. `tcur` is still computed but not used, which is harmless. This is the same as main by inspection.

Measured with a scratch script (main bots.js vs. branch bots.js, separate module instances, robots in all seats, 1500 boards, seed `rvid`): 41,664 endgame decisions. Branch with END_GONEOLD=1 vs main: **0 differences**. Branch without the knob vs main: 36 differences (0.09%).

## My measurements

- `node build.mjs --check`: up to date. `npm test -- 2`: exit 0, 0 failures (sim: errors 0, long 0).
- r19-stim: `NEWEXP=end OLDEXP=end BASE=<main bots.js> SIDE=decl|def node tests/r19-stim.js 3000 cmp rv30 3`, branch vs main.

| side | IMPs/board | tricks/board | boards changed |
|---|---|---|---|
| decl | +0.037 ± 0.010 | +0.010 ± 0.002 | 25/2985 |
| def | +0.034 ± 0.011 | +0.008 ± 0.002 | 24/2985 |

  Both sides are positive at about 3.5 SE. This agrees with the handoff (+0.02, slightly larger here).
- perfsim: `WARM=1 CPU=thread node tests/perfsim.mjs <bundle> rv30 300`. Both bundles were built from the same tree, and the two runs ran in parallel on a loaded machine (load average about 8).

| bundle | p99 | max | over 10 ms | total |
|---|---|---|---|---|
| main | 3.44 ms | 6.1 ms | 0 | 7672 ms |
| branch | 3.41 ms | 7.4 ms | 0 | 7558 ms |

  The difference is within noise.

## Other notes

- bridge/sw.js and js/min/bots.js: the only change is the regenerated hash for bots.js. That is consistent with the change, and `--check` passes.
- bridge/tests/r30-endgone.js is a measurement harness only, not a test with asserts. That is fine.
- I agree with the handoff's open findings (ddplay.js:417-432 is low risk; isMaster's reading is intended).
