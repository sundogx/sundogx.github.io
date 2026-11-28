# Round 17 bidding17

## Resume here
- 13:30 HKT: baseline tests/fixtures/basebid17.js (= main bidding.js, 6a7a25e). Two switches added in bridge/js/bidding.js:
  gq4 (quantitative 4NT in a quiet 2/1 GF auction with no fit, fourNTMeaning + natural()), xfln/xfls (judgeX HCP floor:
  no penalty double of NT with 0-5 HCP, of a suit with 0-3). Measuring now.
- Runner: scratchpad r17/run.sh "<args>" seeds (bidddsim vs basebid17). Fresh DD caches f17a-f being built.
- Next: finish gq4 / xfl measurements (bidddsim held out + fresh, bidsim card play, bidhuman fresh), keep only wins, commit.
