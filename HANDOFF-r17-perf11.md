# Round 17, perf11: bidding check off the main thread; style.css minified

## Resume here
- Branch r17-perf11, worktree .claude/worktrees/r17-perf11. bridge/node_modules is an untracked symlink; never add it.
- Done and committed: change 1 (bidding check worker). Now doing: change 2 (style.css -> css/min in build.mjs).
- Next: (1) build.mjs writes min css, index.html + sw.js CORE use it; (2) measure first-visit bytes with perf10/load.js; (3) final handoff.
- Harness: scratchpad perf11/bidchk.js <bridgeRoot> <cpuRate> [boards] [seed] (ONLY=b1,b2 env keeps those boards),
  perf11/slow.js (node, per-board drBidExtract time); perf10/serve.js, load.js reused.

## Changes
1. "Your mistakes" bidding check in a worker (js/drbid-worker.js, new; js/drills.js drBidStep, drBidWorker, drBidPost, drBidDrop).
   The worker importScripts min/engine.js, min/bidding.js, min/drills.js and runs the same drBidExtract. All ready boards are
   sent at once; replies merge in order (one worker, FIFO). Without Worker (Node tests) or after a worker error the old
   main-thread path runs (12 ms budget per step). A board whose message can't be built is checked on the main thread
   (same try/catch, marked checked). Worker dropped on leaveDrills and after 30 s idle. sw.js CORE gains js/drbid-worker.js
   (own line at the end, like drills).
