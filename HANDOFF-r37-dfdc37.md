# r37-dfdc37: code concision (defence / declarer / counting)

- New js/trainer.js (feature: trainer, 98 lines): the helpers defence.js and declarer.js had word for word
  (auction, turn, try, table, copy tricks, won, solver job, equal-card classes, natural cards, robot wrong,
  missed id/due, el, card, sort, n, HCP/RANKS/MARGIN/KEEP_OVER/IDLE_MS) as trX, plus trDescs (the worker's call
  descriptions, was in all three files) and trSuit (red suit span: ctSuit, dcSy, sy).
- Loaded by the index.html loader before counting.js (LATER 6 -> 7), sw.js CORE, each worker's importScripts,
  and `require` in Node (one guarded line at the top of each of the three files). module.exports keep the old
  dfX / dcX names (mapped to trX), so tests are unchanged.
- Net -65 source lines (299 removed, 234 added incl. trainer.js); gzip of the four min files 345 bytes less.
- Element ids dfTable/dfAuction (dc too) kept; tests/missed.pw.mjs now calls trMissId. Verified: npm test, node trainer tests, errs35, walk33, defence/declarer/counting/missed/lazyload/menucls pw.
- Not shared (left as is): functions that read DF/DC state or DF_MISS/DC_MISS (missed-problem add/grade/text,
  stats, drop, next, click...). Next step could pass the state/MISS object as a parameter to share those too.
