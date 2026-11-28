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
- gq4 v3 (also needs 3+ natural suit calls on our side, so 1D 2C 4N stays key card) vs basebid17, --off=xfln:
  h16a-l +73, rv16a-e -34, f17a-c +11: +50 / 80,000 boards (about ±72): NOT a measured win. Losses: responder with a
  fit for partner's new minor used to jump to 4NT as key card (1S 2H 3D 4N). Now opt-in only (--k=gq4:1), default off.
- 20:55 resumed after usage reset (new deadline 22:15). xfln double-dummy vs basebid17 (gq4 off): h16a-l -184, rv16a-e -42,
  f17a-c +57: -169 / 80,000. Card play (bidsim, sum over changed boards ± SE): seeds 171-175: +96±127, +78±125, +138±122,
  -7±126, +207±128. bidhuman f17a-c +54, +26, +3. Running card-play seeds 176-181 (r17/xfln2.log).
- Next: decide xfln (ship only if card play clearly > 0 and bidhuman >= 0; else make it opt-in), build, test, commit.
