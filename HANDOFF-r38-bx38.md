# r38 bx38: explorer.js and bidpractice.js on the first-tap loader

## What changed
- New `js/bx.js` (always loaded, in place of explorer.js's tag): the bx* helpers from explorer.js (screens, hands, calls,
  bidding box, grid, example hands) and the explorer/flashcards keydown listener. 2.8 KB gzipped.
- `js/explorer.js` and `js/bidpractice.js` left the page's script tags; they are on the perf15 loader after leadtrainer
  (LATER stays 8, so they load after the load event, or at once on a tap). Both stay in sw.js CORE; bx.js added to CORE.
- perf15 loader: a tap now asks for every file whose selector matches (Conventions = bidpractice.js + conventions.js) and
  opens the last match's screen when all of them have run.
- `js/conventions.js`: the bidpractice wrappers (startBidPractice, bpNext, bpFinish and their listeners) are in
  `Conv.hookBP()`, run at its load and by bidpractice.js at its end; whichever file runs second wraps (once, `Conv.hooked`).
- tests: flashcards.js loads bx.js; lazyload.pw.mjs has early-tap checks for Bidding practice and the explorer, and
  Conventions with bidpractice.js held back 3 s more.

## Measurements
load36, HTTP/2 (self-signed TLS), 5 runs, medians, main d470883 -> this branch:
- cold: app 2619 -> 2565 ms, board 2653 -> 2599 ms, fcp 720 -> 728, jsKB by app 582 -> 564, files 37 -> 36, no long tasks.
- warm (SW): app 136 -> 143, board 147 -> 157, load 180 -> 171 ms (run-to-run noise is about 30 ms).
- gzipped: explorer.js 5.1 KB was eager; now bx.js 2.8 KB eager, explorer.js 2.7 KB + bidpractice.js 4.5 KB deferred.

## Open
- Your progress' "practise" links call window[fn]; if bidpractice.js has not run yet (both load after the load event) the
  link does nothing. Not seen in practice: progress.js loads in the same batch.

## Verified
npm test -- 2 (sim errors 0, long 0), build --check, lazyload (45/45), bidpractice.pw, conventions.pw (96/96), screens.pw,
dealgen.pw, tests/flashcards.js, walk33 (13/13), errs35 phone ok; errs35 desk failed once on "playOn budget at what-if
from review" (a timing budget while the machine was loaded), then passed on a rerun (3/3).
