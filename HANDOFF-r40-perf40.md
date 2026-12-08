# r40 perf40: client performance on a mid-range phone (4x CPU)

## What changed
- js/app.js, the modal28 idle warm-up: it laid out a plain ✕ in body text (weight 400, 15 px). The dialogs' ✕ is in
  `.btn.small` (weight 600, its own size), and the font lookup for a glyph the page font lacks is per weight and size, so
  the first dialog of each visit still paid 25-45 ms at 4x in its forced layout (modal()'s focus). The warm-up now lays
  out the close button itself, the hand record's suit symbols (diagram rows, play table) and the replay's ‹ ›; a second
  idle slot lays out the table's glyphs (hand cards, auction grid, bidding-box cards, name plate, board box). Each is
  added and removed in the same task (inert, aria-hidden, never painted). Rendering is unchanged.
- New probes: tests/perf40.pw.mjs (a played session: tap-to-frame by Event Timing, long tasks on robot turns, at the
  board end and on Review; --loaf, --prof (CPU profile of Review), --trace (layout/style of Review)),
  tests/dialog40.pw.mjs (first dialog layout by part), tests/firsttable40.pw.mjs (first practice table). ROOT=<dir> on
  the last two compares another checkout.

## Measured (4x CPU, 390x844)
- First dialog (dialog40, ms in modal()): main 31-36 -> 8-9; first hand-record diagram 16-17 -> 9-10.
- First Review tap, Layout in the trace: 55.9 -> 22.2 ms (warm Review: 5 ms).
- First practice table (firsttable40, click + layout left after it): main 37+24 / 34+25 -> 22+14 / 33+17 (warm: 12+0).
- perf40 first-board Review long task: 57 ms (main) -> 50-54 ms here (it includes a major GC in some runs).
- During play (perf40, 4-8 boards): tap to next frame median 16-32 ms, max 40; 0 long tasks on robot turns; board-end
  tap frame 16-32 ms, no long tasks after it. Unchanged by this branch (nothing there to fix).
- load36 (HTTP/1.1, Fast 3G, 3 runs): cold app 4590 ms, board 4612, no long tasks; warm (SW) board 131 ms. Network bound.

## Open findings
- The first Review of a visit is still one ~50-55 ms task at 4x (script ~15 ms first run, layout ~22 ms, often a major
  GC). Warm Reviews are ~15-40 ms. The rest of the first-time layout is likely other glyph/style combinations (auction
  grid in the dialog, bid review, dd table) and first-run JS; more warm-up has diminishing returns.
- The first practice table's click is still 35-50 ms at 4x, mostly first-run JS (render, bidding tables).
- tests/end38.pw.mjs is on branch r38-end38 (not in main b097a82); it tests render.js afterPaint, which main lacks.
  I did not port it. The r38 robot opening-lead long task (leadPick on the page) did not reproduce in 12 boards here.
- During review, each DD result redraws the whole play table (at most once per frame); not a long task.

## Verified
build --check, npm test -- 2 (exit 0), sim errors 0 long 0, sweep35 24/24, walk33 13/13, lazyload 91/91. a11y.pw.mjs
did not run: axe-core is not in the shared NODE_PATH.
