# Review: r30-qa30 (388fdfd) against main (1cb9d55)

## Verdict: MERGE WITH FIXES

There is one CSS regression to fix before merging: an online table on a large phone held sideways. The fix is one line. The identity change logic, the test fixes and the merge are sound.

## How it was checked
- Merged main into a scratch worktree. The only conflict was the generated sw.js HASH line (main added solver.js to CORE). I took main's side and ran `node build.mjs`.
  - `node build.mjs --check` passes.
  - `npm test -- 2` passes in 61 s (sim errors 0, long 0).
  - The temporary worktrees are removed. The branch is not changed.
- On the merged copy (wrangler, TEST_TIME_SCALE 0.0167): topbar30 36/36, keylink30 4/4, lobbypoll 6/6, online-dupmark 3/3, walkonline30 44/44, twopage30 13/13, walk30 56/56, online-fuzz seed 3 (20 rounds) passes.
- Screenshots and metrics of main and the merged branch, each on its own wrangler. Viewports: 360x780, 390x844 and 768x1024 phone; 1024x768, 1280x800 and 900x800 desktop; 844x390 and 932x430 phone landscape. Screens: home, Solver, practice table (auction and play), online table (auction, Undo shown, play). Script and images:
  - `/private/tmp/claude-501/-Users-admin/c95d256f-4c77-4778-9fcf-01deefc13883/scratchpad/rv30q/shots.mjs`
  - `/private/tmp/claude-501/-Users-admin/c95d256f-4c77-4778-9fcf-01deefc13883/scratchpad/rv30q/s-main/`
  - `/private/tmp/claude-501/-Users-admin/c95d256f-4c77-4778-9fcf-01deefc13883/scratchpad/rv30q/s-br/`

## Findings

### 1. MUST FIX: an online table on a large phone held sideways loses 29 px of height
**Where:** bridge/style.css:433-435, the new `@media (min-width: 861px) and (max-width: 1100px)` block.

**Problem:** Unlike the other top-bar blocks (style.css:397, 426), this block does not exclude `(orientation: landscape) and (max-height: 520px)`. Large phones held sideways are 861-1100 px wide (932x430, 926x428, 915x412), so the block applies to them. There, an online table's title takes its own row.

**Effect at 932x430:**
- Bar height goes from 40 to 69 px. Table top goes from 48 to 77 px.
- The South name plate is pushed below the screen bottom (compare s-main/ and s-br/ `932x430-online-play.png`).
- Main already had a constant table top (48) at this size, so this is a pure loss.

**Fix (checked by patching the rule in the page at 932x430, where the table top stays 48 throughout the board):**
```css
@media (min-width: 861px) and (max-width: 1100px) and (not ((orientation: landscape) and (max-height: 520px))) {
```
Also add 932x430 (phone) to topbar30's viewport list. It covers only 844x390, which is below 861.

### 2. Expected trade-offs (documented, accepted)
**Phones, 360 and 390 px:** online table top stays at 90 for the whole board. On main it jumped 90 -> 135 when Undo showed. This is the intended fix. "Code XXXXX" is cut to 40-70 px with "..." while Undo and Claim show.

**768x1024 phone, online:** the bar is always 3 rows (table top 140; main had 94 constant). More sits alone on row 3. The code shows as "Code ..." (cut to 50 px) all the time, because the reserved space for the hidden Last trick, Undo and Claim leaves it no room. This is the cost the handoff names, but showing the code as "..." at 768 means you cannot read it. Optional fix: let the code keep its width in the 561-860 block, so the hidden buttons wrap instead.

**900-1100 px desktop, online:** the bar is always 2 rows (table top 84). On main it was 49 in the auction and 86 in play. In this range the handoff only says the title gets its own row.
- At 1024x768 the taller bar makes the page scroll about 20 px during the auction, so the bidding box fits. The title then sits half off the top of the screen (s-br/1024x768-online-auction.png).
- The owner's choice "the table keeps one height in auction and play" is now met. It was not met on main.

**1280 and 844x390:** no change.

### 3. No change on practice and daily tables, home, or Solver
- Practice metrics are identical at every viewport: bar height, table top, and the set of tops during a board. Pixel diffs come only from the random deals.
- Daily and practice titles are not cut at 600-1280 px ("Daily deals, board 1 of 4" fits).
- Home and Solver are pixel-identical at every viewport. The one exception, 360 Solver, is an anti-aliasing diff.
- The owner's UI choices (auction box, board box, name plates, trick counter, chat, highlights) are not touched by this CSS.

### 4. The inline first-paint CSS
build.mjs:83-92 copies the minified style.css into `<style id="css">` in index.html. `--check` fails if it is stale. On the merged copy the inline block equals style.min.css without its header comment, and it contains the new rules. Nothing more to do. After merging, take either side of the sw.js HASH conflict and run `node build.mjs`.

### 5. Identity link logic (bridge/js/app.js:330-337): correct, nothing leaks
**Security:**
- The link sets this device's own secret. The server change is nil. To take a seat, the link has to carry that seat's secret, so a crafted link cannot take anyone else's seat.
- The worst a crafted link can do is make the victim play as the attacker's identity. That was already true before this branch, and the confirm dialog guards it when the device already has an identity.
- What the branch adds is a reconnect to the current table with the new secret. This sends the new secret only to the same game server, in hello, as any table join does. The old secret is not sent anywhere.
- `#key=` is removed from the address before the `await`.

**Behaviour measured on the merged copy:**

| Case | Result |
|---|---|
| A. Home, no table | id and name change. Address is clean. Nothing else changes, because `T` is null after goHome (app.js:1006). |
| B. Daily deal, mid-auction | You stay in South, it is still your turn, and the saved `bt:daily` has the new id. |
| C. Online table, seated host, accept | Reconnects as an onlooker. Address keeps `#CODE`, so a reload returns to the table as an onlooker. The old seat goes "away" until its stand-in comes. |
| C. Online table, cancel | Seat kept. The address loses `#CODE`, because `replaceState` at app.js:327 runs before the confirm. This was already so before the branch. Minor: move that line below the confirm, or restore the code on cancel. |
| D. The intended use (device B at the same table opens device A's link) | B gets South and host at once. |

**Minor notes (no fix needed to merge):**
- app.js:336 remaps `T.seats` and `T.chat` but not `T.history[].players`. Earlier boards of a practice or daily session keep the old id, so the per-board "your seat" lookups (stats.js:52) fall back for those boards. Continue practice (app.js:881) behaves the same way, so this is consistent.
- After a link at a daily deal, the remaining boards are posted under the new identity (daily.js:50). This is expected.
- app.js:337: at an online table you were seated at, the old seat stays held until the away timer gives it a stand-in. Optional: a `doAct('standUp')` on the old connection before `Net.reconnect()` would free the seat at once, as Leave does (app.js:1027).
- app.js:337 needs `T` set. If the link arrives while a join is still on its way (`Net.code` set, no state yet), it does not reconnect. The connection usually says hello after the secret has changed anyway. This is an edge case.

### 6. Test changes
- online-dupmark (a human West who also bids) and lobbypoll (waits for the asks it expects) are good, deterministic fixes.
- tests/online-fuzz.test.mjs:90 `boards.size > 2` depends on the number of rounds. With `--rounds=8` it failed for seeds 1 and 3 ("1:auction 1:play"). With the default of 20 it passes. Scale the check with ROUNDS, or note the minimum in the header.
- The new tests are standalone (not in tests/all.js). That fits: they need a browser or wrangler.

## To do before merging
1. style.css:433: add the landscape exclusion (finding 1), and add 932x430 to topbar30.
2. Optional:
   - 768 px, code always "...": let the code keep its width in the 561-860 block.
   - Cancel at an online table loses `#CODE` from the address.
   - Free the old seat at once with standUp before the reconnect.
   - online-fuzz:90 check depends on the number of rounds.
