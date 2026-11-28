# Round 17, perf11: bidding check off the main thread; style.css minified

## Resume here
- Branch r17-perf11, worktree .claude/worktrees/r17-perf11. bridge/node_modules is an untracked symlink; never add it.
- Done and committed: change 1 (bidding check worker), change 2 (style.min.css). Now: looking for a third first-load win; then final handoff.
- Next: (1) measurements section complete; (2) look at first-load/render items; (3) final commit + report.
- Harness: scratchpad perf11/bidchk.js <bridgeRoot> <cpuRate> [boards] [seed] (ONLY=b1,b2 env keeps those boards),
  perf11/slow.js (node, per-board drBidExtract time); perf10/serve.js, load.js reused.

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
