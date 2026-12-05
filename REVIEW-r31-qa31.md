# Review: r31-qa31 (bridge)

**Verdict: MERGE WITH FIXES.** All eight fixes are correct and tested. The four-whole-suits DD table is correct. One small
defect in the per-deal fail logic: on machines with 2 DD workers, the "three deals in a row" threshold is really two
deals. Fix it in a follow-up. It does not block merging. Nothing found would hide a systemic worker failure for long.

## Runs (worktree, branch head 3dd9cc5)
- `node build.mjs --check && npm test -- 2`: exit 0. alerttest 387 key-card calls, none alerted. syscardtest 306 claims,
  0 mismatches. convtest all good.
- ddfail31 8/8, heenter31 6/6, hedeck31 3/3, handeval.pw 97/97.
- With wrangler dev on 8877: connstate31 18/18, topbar30 38/38.
- My own top-bar sweep, main CSS against branch CSS, practice and online tables at 360/390/561/768/1024/1280: the bar
  height and every button position are identical. The only differences are the #tCode/#tName widths, and these come from
  the random table codes and names. No regression.

## (8) DD table for four whole suits — correct
`js/dds-worker.js:45-46`. The table is defined as tricks for declarer by seat and strain. The opening leader is always
declarer's LHO, a defender.
- **Notrump:** every leader is a defender. He holds 13 cards of one suit, so he cashes all 13 tricks and the others
  discard. Declarer takes 0 for every seat. The NT result depends on who is on lead, not on who holds which suit. Because
  the lead is always the defence's, 0 for every declarer is right (the defence would also take 13 in NT).
- **Suit, trumps with declarer's side:** the defender on lead must lead his own suit. The trump holder is void in it,
  ruffs, and then runs 12 more trumps. Declarer takes 13.
- **Suit, trumps with the defence:** if the trump holder is on lead, he runs 13 trumps. If his partner is on lead, the
  trump holder ruffs the first trick and runs the rest. Declarer takes 0.
- The code does this: `one.indexOf(st)` finds the seat that holds the trump suit, and `sameSide(...)` then gives 13 or
  0. `st !== 'N'` gives 0 in NT. The `length === 13` guard keeps it to full hands. The table the test prints matches.
  The shortcut posts `done`, so `strainsDone` and `badRun` behave as normal.

## (8) Per-deal failure (`js/analysis.js:60-80`)
- **F1 (minor, fix later), analysis.js:68 and :74-79:** `badRun` counts jobs that failed twice, not deals. With 2
  workers (`ddCores() > 4`), the first two strain jobs of one bad deal run at the same time, both fail twice, and each
  one calls `ddDealFail(k)` for the same deal. I confirmed this with a variant of ddfail31 on this Mac (15 cores): after
  one bad deal `DD.badRun` = 2, and a second bad deal right after sets `DD.failed`. The comment (analysis.js:72-73) and
  HANDOFF say three deals. The failed deal's in-flight job is also retried, which wastes a worker run. Fix: at the top of
  `onerror`, if `DD.cache.get(j.k)?.failed`, drop the job without retrying or counting. Or count distinct keys.
- **Systemic failure:** not hidden. A missing wasm or a broken worker makes every job fail. The first one or two deals
  then say "isn't available for this deal", which is the wrong message. After that `ddFail` turns analysis off globally,
  as before. Any successful `done` resets `badRun`. Also: the four-suits shortcut posts `done` without touching DDS, so
  it resets `badRun` (negligible). `ddFail` deletes all `!done` entries, including the failed ones, so a retry after 2
  minutes tries those deals again. Good.
- **Guards:** solver.js:270, bidpractice.js:93/137 and ddHTML (analysis.js:140) are correct. The svSide guard returns
  before it re-arms its poll, which is fine because a failed entry is final.
- **F2 (minor, already in HANDOFF), js/drills.js:495-503:** a failed entry is `!done`. It uses up one of the two `asked`
  slots on every step and is never marked scanned. So two failed records early in `drBidToScan()` stop the bidding-drill
  scan for every board after them. This is rare now that the four-suit deal is solved. Fix: `if (en && en.failed) { s.bscanned[r.id] = DR.BV; continue; }`.

## (4) Alerts — matches the system card
`js/render.js:290`. The one added alternative is `[0-9], [0-9] or [0-9] key cards`. It is anchored, so it matches only
the "0, 3 or 5 key cards" replies (RKCB 5D, Kickback step, and the bidding.js:1814/1819/1827 kcask-free replies). The
control-ask direct replies start with "Control in ..." and do not match it. The system card (card.js:68) marks the RKCB
row '' and the Kickback (card.js:70) and hearts queen-ask (card.js:69) rows 'a'. alerttest checks that the Kickback asks
(4D/4H/4S) and the 5S queen ask stay alerted. The "1 or 4" reply was already not alerted, so the change makes the two
replies consistent. Nothing that should be alerted loses its alert.

## (1) Top bar — no regression
style.css:403 and :452 are now a selector list for `.tt` plus `#tCode`, and `#tCode` alone. See the sweep and
connstate31/topbar30 above.

## (5) Handeval keyboard
handeval.js:332-337 works as described, and heenter31 and handeval.pw pass.
- **F3 (nit), handeval.js:337:** after any handled key (a digit, B/S/U, P, a level or a suit), any Enter within 1 s is
  ignored. That includes Tab to another button and then Enter. The user just presses Enter again. Acceptable.
- Space on the focused "0" button after a typed answer still answers it (the keyboard click has `detail` 0). This is
  outside the scope of the fix.

## Others
- (2) conventions.js:25 is correct. The convtest run deals Kickback auctions.
- (3) app.js:327 is correct: `T && !T.local && Net.code`. replaceState does not fire hashchange.
- (6) bidding.js:2026: `SSYM.N` = 'NT', so 4N steps read "4NT". I checked the outputs for clubs (4D), diamonds (4H) and
  the 4S variant.
- (7) The handeval `s-X` classes are correct (hedeck31).
- The worktree was left clean. Wrangler's build changed nothing.
