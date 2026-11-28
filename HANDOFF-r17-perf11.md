# Round 17, perf11: bidding check off the main thread; style.css minified

## Resume here
- Branch r17-perf11, worktree .claude/worktrees/r17-perf11. bridge/node_modules is an untracked symlink; never add it.
- Status: done, including the review fixes (section "Review fixes"). Nothing half done.
- If someone continues: the one remaining long task when Your mistakes opens is the first drNext (first problem drawn,
  61-73 ms at 4-6x CPU, same on main); see Open.
- Harness (scratchpad, may be cleared): perf11/bidchk.js <bridgeRoot> <cpuRate> [boards] [seed] (ONLY=b1,b2 keeps those
  boards; seeds History, reloads the page, throttles, opens Your mistakes, logs drStep times, 10 ms heartbeat gaps, rAF
  frames, drNext time, and writes the problems found to items-*.json), perf11/slow.js (node, per-board drBidExtract time),
  perf11/csscmp.js (CSSOM compare), perf11/offdr.js (offline worker repro); perf10/serve.js and load.js reused.

## Review fixes (MERGE WITH FIXES)
1. Boards in flight were re-posted every step: drBidStep tested DR.bpend.has(r.id), but bpend is keyed by message number.
   Now DR.bids (Set of record ids) is added in drBidPost, deleted in onmessage, cleared in drBidDrop, and tested.
   bidchk.js 200 boards x4: 200 postMessage calls for 200 boards, 1 worker (review saw 306); problems still identical to main.
2. The worker is made only when a board's DD table is ready (inside the loop), not at every step, so the 30 s idle drop
   holds and no worker starts when nothing needs checking.
3. README.md:13 mentions style.min.css.
Check added to tests/drillbid.pw.mjs (Worker wrapped by an init script): 16 boards -> 16 posts; reopening Your mistakes
when all boards are checked makes no bidding worker. The old code fails the second check at both widths (the first passes
there: with 16 boards each DD table arrives in a different step).

## Changes
1. "Your mistakes" bidding check in a worker (js/drbid-worker.js, new; js/drills.js drBidStep, drBidWorker, drBidPost, drBidDrop).
   The worker importScripts min/engine.js, min/bidding.js, min/drills.js and runs the same drBidExtract. All ready boards are
   sent at once; replies merge in order (one worker, FIFO). Without Worker (Node tests) or after a worker error the old
   main-thread path runs (12 ms budget per step). A board whose message can't be built is checked on the main thread
   (same try/catch, marked checked). Worker dropped on leaveDrills and after 30 s idle. sw.js CORE gains js/drbid-worker.js
   (own line at the end, like drills).
2. style.min.css: build.mjs writes it from style.css with esbuild `minifyWhitespace` only (no rule merging or reordering);
   `node build.mjs --check` (tests/all.js) also fails when it is stale. index.html links style.min.css, sw.js CORE precaches
   it instead of style.css. tests/swupdate.pw.js:49 version probe now fetches style.min.css (it was the raw file, which is no
   longer in CORE; same reason as perf10's probe fix). Rerun: all ok.
   Same rules: both sheets parsed by Chrome (CSSStyleSheet.replaceSync): 550 rules each, identical cssText except spaces
   after commas inside values that use var() (Chrome keeps those as written; insignificant). Custom properties JS reads
   (--cw, --ch, --tk, --handW) keep their exact text.
3. Your mistakes' play solver worker (js/drills.js drWorker) imported raw js/engine.js and js/ddplay.js, which perf10 took
   out of sw.js CORE. Repro (scratchpad perf11/offdr.js): first visit, go offline, reload, start drWorker and solve a
   position: main -> "worker failed"; branch (imports min/engine.js, min/ddplay.js, as the other blob workers) -> solved.
   Also no extra raw download online on first use. The bidding worker also loads offline (same script).

## Measurements
Bidding check, 200 seeded History boards, page reloaded (cold), Chrome CPU throttling, real DD tables solved live
(bidchk.js; the time to finish is bound by DD solving, about 41-48 s either way):
| | main x4 | branch x4 | main x6 | branch x6 |
|---|---|---|---|---|
| longest drStep (main thread) | 75 ms | 5 ms | 85 ms | 9 ms |
| drStep total main-thread time | 748 ms | 31 ms | 1054 ms | 38 ms |
| worst 10 ms-heartbeat gap | 82 ms | 70 ms | 98 ms | 82 ms |
| problems / sum of losses | 124 / 1081 | 124 / 1081 | 124 / 1081 | 124 / 1081 |
The problems found are byte-identical (k, calls, alerts, kept auctions, loss, DD) in all four runs, and for the 8 slowest
boards (ONLY=273,493,644,1263,2106,2488,2538,3299; 4 problems, 33 IMPs) at x1/x4/x6. With DD tables ready (warm), 200
boards: main needs 9.4 s at x4 (12 ms of work per 300 ms step), branch 0.4 s. Caveat: CDP CPU throttling slows the page's
main thread only, not the worker, so worker times are desktop speed. The remaining worst gap (61-73 ms) is the first
drNext (drawing the first problem), the same on main and branch.

First visit (perf10/load.js, gzip, every byte incl. the service worker install):
| | main | branch |
|---|---|---|
| page bytes before the install (render-blocking CSS included) | 225,294 | 221,816 (-3.5 kB) |
| stylesheet | style.css 14,295 | style.min.css 10,369 (-3.9 kB, -27%) |
| total first visit | 353,171 (45 req) | 350,140 (46 req; +447 B js/drbid-worker.js) |
| repeat visit | 0 | 0 |
Offline reload after the first visit: DD table solved, same as main.

Tests: node build.mjs && npm test pass; sim errors 0, long 0; drillbid.pw (21 checks x2) all ok, drills.pw all ok,
swupdate.pw all ok (after the probe fix in change 2). No server code changed.

## Tried, not shipped
- esbuild CSS `minify: true` (rule merging): 10,281 vs 10,369 B gzip, 88 B more saved but rules may be rewritten; kept
  whitespace-only.
- drBidChoose still works out at most one robot auction on the main thread (an answer that is neither the robots' call nor
  the table's). Warm it is a few ms; making the answer asynchronous was not worth the extra code.

## Open
- README.md:13 lists `style.css` only; could mention style.min.css (generated). Not my file.
- First drNext when Your mistakes opens: 61-73 ms at 4-6x CPU on both (cold auctionGridHTML / describeCall plus drSave).
- ben/ben-worker.js still imports raw ../js/*.js (perf10's note).
