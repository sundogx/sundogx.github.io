# Round 17: play17 (robot card play: js/bots.js botPlay and endgame, js/leads.js, js/ddplay.js)

## Resume here
- 21:20 HKT: work complete, all committed. Nothing half done. Shipped: (1) endgame penalty-double readings, (3) dtSolid.
  Dropped: (2) seatShown xpen skip, devSolid. Bases for heurstim (js/_basebots.js, js/_base2.js) are scratch copies.

## Summary
| change | file | measurement (tests/heurstim.js, paired, server budget unless noted) |
|---|---|---|
| endgame reads a defender's penalty double like ddView (no trump/HCP minimum from it) | js/ddplay.js ddEndXpen, js/bots.js endLimits0 | doubled boards, pooled r17xa+r17xc (21,301): decl +0.017 +- 0.010, def +0.040 +- 0.008 IMPs/doubled board |
| drawTrumpLow leads the lowest trump that tops a sequence instead of the lowest | js/bots.js ~469 (BOT_OFF 'dtSolid') | fresh r17dt2 20,000 boards: decl +0.009 +- 0.004 IMPs/board, +0.003 +- 0.001 tricks; page budgets (LOCAL=1) r17dtL2 20,000: +0.008 +- 0.004 |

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

## 3. Declarer trump leads (shipped) and other tries
- Leak scan (server mode, `NEWEXP=end node tests/heurstim.js 1500 leak r17lk 13`): tricks lost per board decl 1.07,
  def 1.00; biggest: decl suit leads 0.41 (dlFit 0.13, drawTrump 0.09), def switches (defSwitch) 0.27 suit / 0.16 NT,
  opening leads 0.13 NT / 0.12 suit; drawTrumpLow wrong 23% of 99 decisions, devLow (NT) 42% of 48.
- dtSolid: in 'drawTrumpLow' (declarer draws trumps, no master, no sequence at the top), lead the lowest trump x other
  than the lowest card with solid(x) (x touches a lower card of ours), e.g. KJT874 (low lost to the 9; the J forces),
  KJT9542 vs A8 / Q63. Exploratory r17dt 3,000: +0.014 +- 0.009. Pre-registered confirmation r17dt2 (20,000 boards):
  decl +0.009 +- 0.004 IMPs/board (205 boards changed), tricks +0.003 +- 0.001. Page budgets r17dtL2 20,000: +0.008 +-
  0.004 (202 changed). Cost: one filter in a rare branch.
- Not shipped: the same rule for 'devLow' (developing a side suit; devSolid), r17dv 8,000 boards on top of dtSolid:
  decl -0.012 +- 0.007. Dropped.

## Open findings
- js/bidding.js:181 still reads a penalty double as 3+ trumps and 10+ HCP; ddplay (sampler and now the endgame) works
  around it; botPlay's oppShare keeps it (removing it measured flat/negative, section 2); leads.js is unaffected.
- Biggest remaining botPlay leaks are the fitted lead/switch choices (dlFit, defSwitch); a refit with tests/heurfit.js
  is the obvious next lever.
