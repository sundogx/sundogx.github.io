# Round 17, feat19: Counting practice (count the hand as declarer)

## Resume here
- State: review fixes (coordinator, "merge with fixes") done, tested, committed. Nothing half done.
- Next steps if continuing: 1) at merge bump CACHE in sw.js (not bumped here); 2) add `['countingtest.js']` to `TESTS` in `tests/all.js`; 3) optional ideas under "Not done".
- Key numbers: a problem ~6-12 ms average in Node; a single try has a tail past 100 ms, so dealing runs in a worker; Playwright: no long task over 50 ms on the screen at 390 or 1280 px (4 runs in a row all ok).

## Review fixes (2026-11-28 evening)
1. Dark mode: `.ct-c` (the trick's white cards) now `color: #000`, seat letters #555/#000 (were the dark theme's light ink on white). Playwright: dark colour scheme, card text computed `rgb(0, 0, 0)`; screenshot `*-counting-dark.png`.
2. Phones: `ctFocus` calls `scrollIntoView({ block: 'nearest' })` in the ask and done phases, so the pad and Next deal are visible. Playwright: both inside the viewport at 390 px.
3. Typed answers are no longer clamped to the pad's top (15 with a 0-13 pad was taken as 13, a possibly "right" answer). Playwright types top+1 when the pad goes past 9 and checks it is kept.
4. Stray Enter: the ask phase focuses the pad group (`tabindex="-1"`), not its 0 button, and repeated keydowns (held keys) are ignored on the screen. Playwright: Enter on the pad records nothing.
5. "1 point" singular in the HCP explanation; the trick-row winner class renamed `ct-w` -> `ct-won` (it shared a name with the compass's West cell).
- Test-only: the dark-mode check runs after the long-task check (switching the colour scheme restyles the whole page, an 56-86 ms task caused by the test itself).

## What and why
Research (BBO, Funbridge, NeuralPlay, Shark, IntoBridge, Bridge Baron, Jack; app-store pages and reviews): the app already has nearly every practice mode those apps list (play/bid-only practice, lead trainer, bidding quizzes, deal generator, own-mistake drills, hints, DD review, rubber/Chicago, MiniBridge, system card, played cards). What none of the big apps has as a quick drill is **counting**: Bridge Master-style problems and counting lessons (rfrick.info "Counting", Bridge Trainer's Declarer Room) teach it, and it is the skill most club players name as their weakness. It fits the app's existing screen style (lead practice / Your mistakes) and needs no server.

`bridge/js/counting.js`: the robots bid a random deal until N-S declare (turned 180 degrees if North declares), the heuristic robots play 3-5 / 5-8 / 8-11 tricks for all four hands, you watch one trick at a time (dummy and your hand shrink as tricks go; earlier tricks hidden unless "Earlier tricks" is ticked), then answer 2-3 questions: trumps still out, how many of a suit a defender started with (only after partner showed out), cards of a suit still out, HCP a defender has shown. Each answer is explained with the count. Score in localStorage `bridge-ct`.

Hooks (all small): index.html home button + More-menu button + script tag; `sw.js` one `CORE.push('js/min/counting.js')` line; a style.css block placed before `/* feature: playfrom */` (not at the end); README section + file table row. No app.js change: the screen closes when a table or home opens by wrapping `bxHideScreens` (as dealgen.js does) and opens with `bxOpenScreen` (Leave returns to the table if opened from one).

## Owner's UI choices kept
Auction box via the shared `auctionGridHTML` (white, W/N/E/S headers, vulnerable side red, Pass green, red suits red, tap for meanings); every red suit symbol red (♥/♦ spans everywhere, including question text and explanations); no new table chrome (name plates, trick counter, highlights, pace untouched: the feature is its own screen). Phone 390 and desktop 1280 checked without sideways scroll.

## Tests
- `node tests/countingtest.js [n]` (150 default): 150 problems, 449 questions (trumps 84, started-with 78, still-out 182, HCP 105), every card legal and in turn, every trick winner, every answer recomputed independently from the hands, show-outs real. ok.
- `NODE_PATH=<playwright-core dir> node tests/counting.pw.mjs --shots=<dir>`: 390 and 1280 px, all ok: worker dealing, focus (Next trick, pad, Next deal, back to the home button), tap / ArrowRight / N stepping, Earlier tricks, right and wrong answers by tap and by typed digit, explanation text, score, the tricks and the deal, tap a call for its meaning and Escape closes it first, length menu deals again, no long task > 50 ms, Escape to home (worker closed), More menu at a practice table and Leave back to the table, no page errors.
- `npm test` passes; `node tests/sim.js | head -1`: errors 0, long 0.
- Screenshots: `screenshots/r17-feat19/` (390/1280 watch, ask, done; 1280 table top bar).

## Tried / found
- First version dealt on the main thread in 30 ms slices (as lead practice does). Measured in Node over 1,500 deals: auction p50 0.4 ms, p99 35 ms, max 150 ms; 11 tricks of heuristic play p50 0.6 ms, p99 58 ms, max 139 ms. A single try can exceed 50 ms, so dealing moved to a worker (same file, `importScripts` of the robots' scripts); the slices stay as the fallback.
- Typed answers: after ticking the checkbox the keys were swallowed (input filter); checkboxes now pass. "0" answers at once.

## Open findings (other files)
- The desktop practice top bar already wraps to two rows at 1280 px on main (Options … Deal setup fill row 1; Played cards, Sound, Leave go to row 2). The new More item joins row 2; no new row. Worth a tidy-up by the UI owner (`style.css` `.topbar .more { display: contents; }`, ~line 381).
- `js/leadtrainer.js` ltFind deals on the main thread in 40 ms slices, but a single auction can take 150 ms (same tail as above), so lead practice can make long tasks; the worker pattern here would fix it.

## Not done
- Defender's counting (you defend, count declarer's hand from the auction and play); questions about declarer's shape/HCP from the auction ("how many HCP has East got left?") need inference that isn't exact.
