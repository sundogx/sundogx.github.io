# r39 flaky39: test flakiness

## What was wrong
- "calls explained by the worker = callDescriptions" (counting, declarer, defence) and ltdeal "explanations equal the
  page's own" were a real bug, not timing. The workers (trainer.js trDescs, leadtrainer.js ltCallDescs) explained the
  auction with each call's robot alert attached. describeCall returns that alert for a robot's judgement double
  ("Penalty: expects to beat 4H (about 2 down)"). callDescriptions (render.js) strips alerts first ("only system
  readings belong in the cache"). So on ~8% of random auctions (233 of 3000) the cache held a different text. With
  24 deals, ltdeal saw ~2 such auctions per run (22-23 of 24). The trainers saw it only when their deal had a
  judgement double, so it looked random.

## Fix
- trDescs and ltCallDescs strip alerts (by, call only), as callDescriptions does. Robot calls unchanged (no DR.BV bump).
- tests/describe.js (npm test) now checks trDescs and ltCallDescs equal callDescriptions' readings on every auction,
  and counts the auctions with a judgement double.
- tests/errs35.pw.mjs playOn: the budget is for a stall. It restarts at each call or card, with 4x the budget in all.
  A hang still fails; a slow machine does not.
- tests/convtest.js: if a search finds nothing in 2 s, it gets 15 s more. Only nothing at all is a problem; slow
  searches are counted in the "find:" line.

## Open
- None known.
