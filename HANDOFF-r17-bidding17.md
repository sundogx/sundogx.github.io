# Round 17 bidding17: judgeX notrump floor shipped; 2/1 quantitative 4NT opt-in; NT slam group analysed

## Resume here
- 21:05 HKT: DONE. One change shipped (xfln), one opt-in knob (gq4), baseline tests/fixtures/basebid17.js (= main 6a7a25e).
  npm test passes; sim.js errors 0, long 0.

## Shipped
**xfln** (bridge/js/bidding.js, judgeX, after the pxl check): no penalty double of a notrump contract with 0-5 HCP
(knob xfln = floor, default 6). Not alertable (it only removes doubles; the double's meaning is unchanged).
- Card play (tests/bidsim.js logic, heuristic robots bid and play, both directions; copy with more digits at
  scratchpad r17/bidsim2.js), 100,000 trials a seed, sum of IMPs over changed auctions ± SE:
  seeds 171-181: +96, +78, +138, -7, +207, +74, +153, +77, +159, +49, +214 (each ±~125).
  **Total +1238 ± 415 over 1.1M trials = +0.0011 ± 0.0004 a board (3.0 SE; 10 of 11 seeds positive)**, ~0.33% of auctions changed.
- bidhuman (robot partner of a human, new vs basebid17), fresh seeds f17a-f: +54, +26, +3, +37, +21, +40 = +181 (each ±~25).
- Double dummy disagrees: bidddsim vs basebid17 h16a-l -184, rv16a-e -42, fresh f17a-c +57 = -169 / 80,000 (±~140).
  Perfect defence beats contracts that a 0-5 HCP double bets on (e.g. 1C X P 1H P 3N X by the 5-count); real play does not.
  Shipped on the card-play measure, as the coordinator asked (bidding16's -198 was double dummy and included a suit floor).

## Tried, not shipped
- xfls (no penalty double of a suit contract with 0-3 HCP): card play -0.001 (41 changed) and -0.002 (46 changed) on seeds
  171/172. Removed.
- **gq4** (target 2): 4NT jumped to in a quiet game-forcing auction with no fit is quantitative (fourNTMeaning via gfNoFit,
  js/bidding.js ~185-199; natural() bids it with slam-zone balanced values, ~1811). Opener answers with the existing quant
  table (6NT with the middle of his range). Versions:
  v1 (any no-fit GF auction): lost 1S 2D 2H 4N (was key card for hearts). v2 (knob gq4m: not when partner's last suit is a
  major). v3 (also 3+ natural suit calls on our side, so 1D 2C 4N stays key card): h16a-l +73, rv16a-e -34, f17a-c +11 =
  +50 / 80,000 (±~72); bidhuman f17a/b +6, +13. Not a measured win. Left opt-in: --k=gq4:1 (default off).
  Remaining losses: responder with a fit for partner's new minor jumped to 4NT as key card (1S 2H 3D 4N, rv16a board 839).
- Target 1 (NT slam-loss group): bidloss on h16a-f with --cat="best slam" --minhcp=31 shows the misses are 31-32 HCP
  with flat hands opposite a minimum (1N 3N with 15+16, 2N 3C 3D 4N P with 20+11, 2C 2D 2N 3N with 24+7) or 5-4 minor fits
  on 26-30 HCP. The existing quant structure (ntq 31: 1N-4N 16-17, 2N-4N 11-12, 2C-2D-2N-4N 9-10, after Stayman and
  transfers too) is the standard one; ntq 30 lost in round 16. Gerber adds nothing: the robots' direct 6NT needs 33+
  combined, so two missing aces cannot happen. No sound route left to add; did not change.

## Open findings
- bridge/tests/bidsim.js prints 3 decimals: too coarse for rare features (use scratchpad r17/bidsim2.js: sum and SE over
  changed auctions). Not my file.
- tests/bidddsim.js usage line could list basebid16/basebid17 (not my file).
- Double dummy and card play disagree on penalty doubles of NT; other judgeX tuning should be checked with bidsim.
