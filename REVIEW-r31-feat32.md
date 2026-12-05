# Review: r31-feat32 (hand-record image, Solver targets, tablet code label, dark red cards)

**Verdict: MERGE WITH FIXES.** One real drawing bug: in the PNG, text overlaps when players' names are shown and South or West is declarer (F1). This happens on about half of the online records with human players, and names are ticked by default. Everything else works: the tests, share/copy errors, memory, the late analysis, and the code label. Merging also needs the sw.js conflict fixed and a cache bump (F2).

## What I ran (worktree, branch unchanged, `git status` clean afterwards)

- `node build.mjs --check && npm test -- 2`: passes (picturetest 173,235 checks; sim errors 0, long 0).
- `tests/picture.pw.mjs`: 63/63. `tests/solver.pw.mjs`: 129/129 (includes the 3 new r31 checks).
- My own probes (scratchpad): edge-case boards in the real page, overlap scan with the page's own `measureText`, object-URL and toBlob counters, mocked share/clipboard failures, Solver play-through with long suits (main vs branch), and online and practice top bars at 390/561/600/768/820/860/900/844x390/700x400 against `wrangler dev` on port 8877 (main CSS injected for the "main" runs). I stopped wrangler afterwards.

## Findings

**F1 (must fix): texts overlap in the image when names are shown.** `bridge/js/picture.js:116-122` and `:134`.
- A name adds 17 px to a hand's height (`top = y + 39`), but the next hand's place does not move. W/E stay at `y0+120` and S stays at `y0+240`.
- The N/S column starts at x=170, but West's place reaches x=176. A long N/S label ("South (declarer)  10 HCP", about 167 px) reaches past x=300, where East starts.
- Result: East's 4th suit row runs into South's label, and North's 4th suit row runs into West's label. Seen in a render: "10♣HCP".
- Scan with real Chrome text widths, 300 random deals per case, all four seats human-named:

  | Declarer | Boards with overlap |
  |---|---|
  | S | 300/300 |
  | W | 300/300 |
  | N | 4/300 |
  | E | 4/300 |
  | any, no names | 0/300 |

- It shows whenever East has a name and South declares, or North has a name and West declares.
- Fix: move W/E down by 17 when North has a name, and S down by 17 when West or East has one. Or cap the N/S label at about 125 px wide (`maxW`).
- Why the tests missed it: `tests/picturetest.js:78` names only N and S, and the random boards (`:86-95`) have no `players`. Add all-four-names cases with each declarer.

**F2 (merge step): sw.js conflict and cache version.**
- `git merge-tree main r31-feat32`: the only conflict is the generated `HASH` line in `bridge/sw.js:196`. Fix it by running `node build.mjs` again.
- The branch still has `CACHE = 'bridge-v152'` and main is at v154. Bump to v155 to follow the usual practice, then run `npm test` again on the merged tree.

**F3 (minor): the preview is repainted every 700 ms while the analysis runs.** `picture.js:281` and `:300`.
- Each repaint is a full 1440 px canvas plus a PNG encode and a new `src`.
- `PIC.lastDD` is set but never read, so the guard it seems meant for is missing.
- On desktop the analysis took 84 ms (2 encodes). On a phone it takes 1-3 s while the DD workers also use the CPU.
- Fix: poll cheaply and repaint only when `!!picDD(h) !== PIC.lastDD`.
- Each repaint also sets `PIC.blob = null`, so Share pressed mid-repaint says "still being made".

**F4 (minor): a long name can be cut inside a character.** `picture.js:67`. `.slice(0, 20)` cuts UTF-16 units: an emoji family sequence was cut at a ZWJ, and a surrogate pair could be split. Use `Array.from(name).slice(0, 20).join('')`. With a shared deal from an untrusted source this is cosmetic only.

**F5 (minor, Solver at phone widths): more wrapping, so more movement during play.** `solver.js:145` and the 640 px block.
- With 24 px ranks, the W/E columns fit about 3 ranks per line at 360 px and about 4 at 390. A 4-card East suit wraps at 360.
- Play-through with a 7-card heart suit (E), a 6-card club suit (W) and 8 spades (N):

  | Width | Diagram heights during play (main) | Diagram heights during play (branch) |
  |---|---|---|
  | 390 | 390/366 | 414/390 |
  | 360 | 390/366 | 438/414/390 |

- Each change moves the card buttons below by 24 px. Main already had one such shift, so this is not new, only a little worse.
- Heights only go down during play. A `min-height` on `.sv-dia` set when play starts would remove the shifts.
- The 24x24 targets themselves are correct: 0 small targets in every step, and no sideways scroll.

**F6 (note, not this branch): a deal with 13-card suits sets `DD.failed`.** The picture then correctly shows "(not available)". But `DD.failed` stays on for 120 s for every record, so the next board's analysis also waited more than 30 s. This is in analysis.js / dds-worker.js. Look at it separately.

## Checked and fine

- **Canvas correctness.**
  - The page's own layout holds all 52 cards once, and 10 is drawn as "10" in hands, lead and auction.
  - 13-card suits shrink to about 11 px and stay inside the image. Voids show "–".
  - A passed-out board shows "Passed out · N-S 0", the 4 passes, and no lead.
  - Records with hidden cards (`??`) get no button (`picFull`).
  - A Hebrew name draws correctly right-to-left. A 44-character name is cut to 20.
  - `<img onerror>` as a name is only canvas text: it is not in the panel HTML, and the alt text has no names.
- **Owner's UI choices.** The image's auction box uses the app's `.agrid` colours (`#e6ebe7` / `#d32f2f` headers, Pass green, X red, XX blue). The board box uses the same edge colours as `boardBoxHTML`, with D on the dealer's edge. Red suits are red everywhere. None of the table rules is touched.
- **Share/copy.**
  - Share is hidden unless `canShare({files})` works, and Copy is hidden without `ClipboardItem`.
  - A cancelled share (AbortError) shows no message and no toast. A NotAllowedError on share says to use Download.
  - A denied clipboard write gets a status line, not a toast.
  - `clipboard.write` is called before any `await` when the blob is ready, so Safari still sees the tap.
- **Memory.**
  - 30 quick open/close toggles: 20 URLs created, 19 revoked, 1 alive while open.
  - Closing the modal with the panel open: 0 alive, and the timer is cleared.
  - The canvases are local and are garbage-collected. Optional: `cv.width = 0` after `toBlob` helps iOS's canvas memory limit.
- **Analysis arriving after the panel closed.** No `toBlob` after closing and the timer is 0. Opening again draws the table at once, with the tick enabled.
- **Code label.** Online, the code is shown whole on the branch at 561/600/768/820/860:

  | Width | Code width, main | Code width, branch |
  |---|---|---|
  | 561 | 60, cut | 79 |
  | 768 | 50, cut | 79 |
  | 820 | 37, cut | 76 |
  | 860 | 77, cut | 86 |

  - Bar height and felt top are the same as main at every width (120/120/120/74/74/76).
  - Phones (390) and landscape (844x390, 700x400) are the same as main.
  - Practice tables are the same as main at every width (`#tCode` is empty, so `:has()` does not match).
- **Dark-mode play table red (`style.css:473`).** It is limited to non-high-contrast dark mode and is still red.

Screenshots and probe scripts: `/private/tmp/claude-501/-Users-admin/c95d256f-4c77-4778-9fcf-01deefc13883/scratchpad/r31shots/` (`pic-long-full.png` shows F1, `solver-long-360-{main,branch}.png` show F5, `topbar/` has main vs branch).
