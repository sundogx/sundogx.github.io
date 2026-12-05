# Review: r31-polish31 (bridge)

**Verdict: MERGE WITH FIXES.** Fix F1 (a one-line change in the svDirect trick winner) before merge. Everything else is fine to merge as it is.

## Summary
- **What:** an independent review of the 4 commits on r31-polish31 (`git diff main...r31-polish31`, 19 files).
- **Why "with fixes":** `svDirect` gives wrong numbers on the **last trick of ordinary deals**, not only on the four-whole-suits deal. When two cards of the led suit are already in the trick, it gives the trick to the leader (or to the first trump) and ignores rank. On main, DDS solved those positions correctly, so this is a regression on the Solver screen.
- **How checked:** I read the code. I ran all the tests. I wrote a random brute-force check of svDirect, and I compared bidbench output between main and the branch.

## Findings

### F1 (must fix): svDirect assumes nobody followed suit in the trick already in progress. bridge/js/solver.js:104-105
The guard at solver.js:98 rejects a trick card only if *someone still holds* its suit. On the last trick, two players can follow the led suit and then hold no cards, so the guard passes. Line 104 then takes the leader, or the first trump after the lead, as the winner. It does not compare ranks.

Repro (svDirect returns 1 for the mover's side; the true value is 0):
- `{trump:4, first:0, trick:['S2','SK'], hands:{N:[],E:[],S:['HA'],W:['CA']}, mover:'S'}`: East's SK wins, not North.
- `{trump:1, first:0, trick:['SA','H2','HA'], hands:{N:[],E:[],S:[],W:['CA']}, mover:'W'}`: South overruffs East.

Random brute-force check (scratchpad/svrand.js): random 1-3-card endings, random trump, 0-3 cards already in the trick. svDirect answered 93,446 positions and gave 2,268 wrong per-card values. **Every wrong value was a last trick** with two or more cards of the same suit already played.

How users see it: in the Solver, on **any** deal, the third or fourth hand on the last trick sees a number that is wrong by one trick. Example: N leads ♠2, E plays ♠K, S and W hold one card each in two other suits. svPump (solver.js:437) now answers these positions itself, so DDS no longer computes them.

The fix I tested: compare real cards for the trick in progress. Cards pushed later are bare suit letters, so they rank lowest:
```js
let w = 0; for (let k = 1; k < 4; k++) { const a = cards[w], b = cards[k]; if (b[0] === a[0] ? RANKS.indexOf(b[1] || '2') > RANKS.indexOf(a[1] || '2') : b[0] === tr) w = k; }
leader = SEATS[(SEATS.indexOf(leader) + w) & 3]; cards = [];
```
With this fix, the same random check gives 0 wrong values in 93,458 positions. Also add one of the repros above to tests/solvertest.js. The 50-random-deals check there only tests full 13-card deals, so it cannot find this.

On the reviewer's other questions:
- The trump holder leading: correct. The `k > 0` test lets the leader's trump lead win, and no second trump holder can exist.
- NT: correct, the leader wins.
- A real deal mid-play (not the last trick): svDirect returns null as it should. In a non-final trick, cards are left in every hand, and the guard's distinct-suit rule then means nobody can have followed suit.

### F2 (minor): the More row "Code ABCDE" adds a row on a host's table at 360 and 390 px. bridge/js/ux.js:50, bridge/style.css (`.topbar.open #moreCode`)
I measured with wrangler dev, a host's table, and Last trick, Undo and Claim showing. `#moreCode` sits before Copy invite link and pushes **Leave table** onto an 8th row. The open More area grows by 46 px, and the table under it moves down 46 px further than on main when More opens.
- There is no horizontal scroll at 320, 360 or 390 px. At 320 px the number of rows does not change.
- The closed bar is unchanged: its height is 69.6 px with or without the change, and there is no layout shift.

This is acceptable. If the owner wants the old height, put the line first (before Options) or let it replace a short item.

### F3 (nit): the cut code is tap-only. bridge/js/ux.js:53, style.css `#tCode:not(:empty){cursor:pointer}`
- `#tCode` is a plain span (tabIndex -1), so a keyboard user cannot open the toast.
- Screen readers are not affected: the span holds the full text, and the ellipsis is visual only.
- Keyboard users can still read the code in the More row, which they can reach by keyboard.
- `toast()` announces through `srQueue`, so the toast is spoken.
- axe finds no violations on the top bar with More open.
- `cursor:pointer` shows even when the code is not cut. It is harmless.

## Checked and fine
- **share.js:255 `m.recordDeal = h`:**
  - `m` is `#modalRoot.firstChild` (app.js `modal()`), and `modal()` resets `openRecord`, so a stale table board can't take priority.
  - The property goes away with the element when the window closes. There is no leak.
  - Copy link, Copy PBN, Play this deal and the replay are unchanged.
  - solver.js:516 and picture.js:237 fall back to it only when there is no table or History board.
  - picture.js anchors on `#shPbn`, which only the share window has.
- **bidding.js:1983/1995 (cSym), text only:**
  - I ran bidbench with 20,000 deals, main's bidding.js against the branch's: 199,119 calls in each. With the alerts removed, the calls are **byte-identical**.
  - The full dumps differ in 32 lines, and all 32 are the "Asks for a control" text ("4NT" stays "4NT"; 5♣, 5♦, 5♥, 4♠ etc.).
  - No code parses that text, and red suit symbols get coloured by render.js `redSym`.
  - The syscardtest pins were updated to match.
- **Tests (in the worktree):**
  - `node build.mjs --check && npm test -- 2`: exit 0 (syscardtest 306 claims, 0 mismatches; sim errors 0, long 0).
  - polish31.pw: 9/9. solver.pw: 133/133. picture.pw: 63/63. tcode31.pw (wrangler dev on port 8877): 9/9.
  - The worktree has no changes after the runs.
