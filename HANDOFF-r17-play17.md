# Round 17: play17 (robot card play: js/bots.js botPlay and endgame, js/leads.js, js/ddplay.js)

## Resume here
- 13:20 HKT. Doing: measuring (1) endLimits0 with the penalty-double readings (js/ddplay.js ddEndXpen) and (2) seatShown
  skipping the final penalty double (js/bots.js, knob BOT_OFF 'shownXpen').
- Harness: tests/heurstim.js got XONLY=1 (only doubled boards). Bases: js/_basebots.js (main's bots.js), js/_base2.js
  (bots.js with (1) only). These copies are scratch files, never commit them.
- Commands: (1) `XONLY=1 BASE=js/_basebots.js NEWEXP=end OLDEXP=end node tests/heurstim.js 80000 cmp r17xa 12`
  (2) `XONLY=1 BASE=js/_base2.js NEWEXP=end OLDEXP=end node tests/heurstim.js 80000 cmp r17xb 12`
- Result so far (1), seed r17xa, 80,000 boards, 10,630 doubled boards played: decl +0.035 +- 0.015, def +0.040 +- 0.011
  IMPs per doubled board (323 / 186 boards changed). Confirmation running on r17xc (NEW=js/_base2.js vs main), and (2)
  on r17xb (NEW=bots.js vs js/_base2.js), 7 workers each; outputs in the session scratchpad r17/end2.txt, shown1.txt.
- Next: read those, commit what wins (js/bots.js, js/ddplay.js, js/min, tests/heurstim.js, this note).
