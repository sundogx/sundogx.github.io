# Round 17 bidding17

## Resume here
- 13:30 HKT: baseline tests/fixtures/basebid17.js (= main bidding.js, 6a7a25e). Two switches added in bridge/js/bidding.js:
  gq4 (quantitative 4NT in a quiet 2/1 GF auction with no fit, fourNTMeaning + natural()), xfln/xfls (judgeX HCP floor:
  no penalty double of NT with 0-5 HCP, of a suit with 0-3). Measuring now.
- Runner: scratchpad r17/run.sh "<args>" seeds (bidddsim vs basebid17). Fresh DD caches f17a-f being built.
- xfls (suit floor, <4 HCP) with card play (tests/bidsim.js, heuristic robots' play, 100k trials a seed): -0.001 (41 changed),
  -0.002 (46 changed), seeds 171/172: removed. xfln (NT floor <6 HCP): +0.001 ± 0.001 on both (328 / 322 changed); more seeds running.
- gq4 v1 (any no-fit GF auction): h16b-h -14+31... flat; found a loss: 1S 2D 2H 4N was RKCB for hearts before (responder's
  fit is unknown to opener), so v2 (knob gq4m, on) keeps 4NT key card when partner's last suit is a major. Measuring v2.
- Next: finish gq4 / xfl measurements (bidddsim held out + fresh, bidsim card play, bidhuman fresh), keep only wins, commit.
