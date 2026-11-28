# Round 17: play17 (robot card play: js/bots.js botPlay and endgame, js/leads.js, js/ddplay.js)

## Resume here
- 13:35 HKT. Shipped and committed: (1) endgame limits read the penalty double as ddView does. (2) dropped (flat/negative).
  (3) not started at this commit; next: a leak scan or other botPlay idea, only if it can be measured by 14:30.
- Harness: tests/heurstim.js XONLY=1 (only doubled boards). Bases used: copies of js/bots.js in js/_basebots.js (main) and
  js/_base2.js (with (1)); scratch, never commit them. Recreate with `git show main:bridge/js/bots.js > js/_basebots.js`.

## 1. Endgame (botEndgame, endLimits0) reads a penalty double like the DD sampler (shipped)
- js/ddplay.js ddEndXpen(auction, seat, vul, k): applies DD_XPEN / DD_XPENH (ddXpenLimit, ddXpenHcp via ddFinalPenX) to
  one hidden seat's limits; js/bots.js endLimits0 calls it (BOT_OFF 'endXpen' switches it off). Only when that seat made
  the defenders' 'xpen' double of the final contract: no trump minimum and no HCP minimum from the double itself.
- Who: heuristic robots' endgame (<= 7 cards): server strangers mode (t.phase play), and the page's heuristic robots.
- Measured: `XONLY=1 BASE=js/_basebots.js NEWEXP=end OLDEXP=end node tests/heurstim.js 80000 cmp SEED 12`, IMPs per
  doubled board (server budget):
  | seed | doubled boards | decl | def |
  |---|---|---|---|
  | r17xa (exploratory) | 10,630 | +0.035 +- 0.015 (323 changed) | +0.040 +- 0.011 (186 changed) |
  | r17xc (confirmation) | 10,671 | -0.001 +- 0.014 (322 changed) | +0.039 +- 0.011 (163 changed) |
  | pooled | 21,301 | +0.017 +- 0.010 | +0.040 +- 0.008 |
  About 13% of boards end doubled, so roughly +0.007 IMPs per board overall (both sides robots).
- Cost: endLimits is cached per (auction, seat); on doubled boards the first call adds ~0.6 ms (one more shown() on the
  auction before the double). No change on undoubled boards.

## 2. shown() penalty-double reading in botPlay (seatShown / oppShare) and leads.js (not shipped)
- js/bots.js seatShown feeds only oppShare (declarer's estimate of each defender's high cards): a variant skipping the
  defenders' final 'xpen' double (no 10+ HCP minimum; trump length is not used there) measured on r17xb (10,624 doubled
  boards, vs bots.js with (1)): decl -0.013 +- 0.017 IMPs, tricks -0.001 +- 0.003. Flat/negative: dropped. Patch kept in
  session scratchpad r17/bots-shownxpen.js only.
- js/leads.js: the double's 3+ trump reading cannot change a lead. leadContext uses pLen only through pSuit (pLen >= 4) and
  oLen only for the declaring side; leadLimits uses shown() only for maxima; the minimums go through ddAuctionLimits and
  ddView relaxes them (DD_XPEN, DD_XPENH) after leadView. No change needed.
