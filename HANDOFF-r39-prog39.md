# r39 prog39: Practise links through the first-tap loader

## Done
- index.html (perf15 loader): new `window.lazyOpen('startX')`. If the screen's files have run, it calls startX now. Otherwise it asks for the same files a tap on the screen's button asks for (entries up to the target whose selectors share a token: Conventions also waits for bidpractice.js) and calls startX once they have run. The request is cancelled like a tap's (another button, Escape, popstate). The shared request code is now `ask(hit)`; `takeRequest` accepts a request with no button.
- js/progress.js: the Practise links close the window, then call `lazyOpen(name)` (falls back to a direct call if the loader is missing).
- tests/lazyload.pw.mjs: for each of the 9 Practise targets (bidpractice, conventions, flashcards, leadtrainer, counting, defence, declarer, scoring, handeval), the test holds the file back until after the tap, taps Practise and checks that the screen opens once the file has run. One more check: Escape cancels a Practise request. Against the old progress.js, 27 checks fail.

## Audit of other direct calls into lazy files
I grepped each lazy file's top-level names across js/ and index.html. The only unguarded calls into a lazy start* function were progress.js's Practise links. All the others are typeof-guarded state checks (BP/LT leave in app.js, drills.js and bx.js; BidReview in app.js; LeadTrainer.render in render.js; bpAnalysisUpdated in analysis.js; bpHandHTML/bpCallHTML in drills.js), or they sit inside lazy files that load together. The remaining entry points are data-* buttons, which the loader already catches.

## Open
- errs35 failed once with "desk: playOn budget at what-if from review", a 60 s timing budget, while other runs were going in parallel. A rerun on its own passed. walk33, lazyload (91 checks), npm test and sim (errors 0, long 0) all pass.
