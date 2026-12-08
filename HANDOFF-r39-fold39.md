# r39 fold39: card-play code concision (robot play identical)

js/bots.js 2119 -> 1931 lines (-188), js/leads.js 287 -> 283 (-4). Commits on branch r39-fold39.

## Done
- Folded always-on BOT_OFF knobs (no test used them, all before round 35): endXpen, ett, evs, unbl2, ruff, ruff2, mkvoid,
  leaveT, leaveT2, dtSolid, dev, plan, unblock, dlfit, swfit, dsfit, flfit, fit162, artsw, trX, thirdBeatDummy, ovt, ovtS,
  ovtNoEntry, p2low, p2void, set2, third, p3void, 3safe, finDrop, finAuc, p3fin, p3eq, r2over, r2part, r2dm, dmast.
- Removed experiments measured as no gain and left off: BOT_DEFAULT_OFF (trlead, holdup: the hold-up rule and the old
  hand-scored switch scoreSuit, dead since swfit), BOT_EXP sigrel, sigfol, p2fin/p2finS, d23n/d23s, eqBeatAll, flr38,
  rollpage; rollout knobs ROLL_FDISC/ROLL_FDISCD (discard rollouts), ROLL_DCAND, ROLL_DDREL, ROLL_U; leads.js 'lwb'.
- botPlayOld (old heuristic, shipped but used only by tests/leadsim.js) left js/bots.js; leadsim reads it from
  tests/fixtures/basebots.js (identical copy).
- Merged helpers: endLimits0 into endLimits; defToSet() for the defenders' tricks to set (3 copies); nFree() counts a
  suit's unseen / outstanding ranks (replaced unseenAbove, unseenN, oppTrumpsLeft's loop and 5 inline loops).
- Kept (tests or rounds 35-38 use them): end, roll, rolldecl, rolldef, rollfol, eauc, eqBeat, eqBeatDecl, ovtrun, ovtReach,
  drop9, fin, second, setcash (defsim), SW_REFIT37, FL_REFIT38, ROLL_PMIN, ROLL_LIMX, END_MINL, END_ROLLFB, END_GONEOLD, the
  ROLL_*/END_* tuning knobs, leads.js artrd, lw24, lruffvoid.
- Tests: BOT_OFF lists no longer name trlead/holdup (r19-vsdd, r19-ddacc, r29-rollan, r32-stim, r36-entleak, r24-leadver,
  r28-artlead, endbench, r22-rollcpu, defsim, bidsim). bidsim BOTOFF=old / bidsim18 can no longer turn the hold-up rule on.

## Proof play is identical
- perfsim p 60 (server path, endgame + rollouts): main 9fa83334b485, branch 9fa83334b485 (e51e6596ae82 was round 36's).
  CPU the same (CPU=thread total ~1.9 s both).
- tests/sim.js with seeded Math.random (mulberry32): output md5 00c6f92a... on both.
- Seeded 10,000-board call+card+rule-name hash (heuristic): 4dde6b0cba22 on both; 300 boards with BOT_EXP end
  (endgame search + rollouts on every card): 743e5949e657 on both.
- claimtest: all ok. npm test -- 2: ok.
