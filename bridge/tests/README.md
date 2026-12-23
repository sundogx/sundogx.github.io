# bridge/tests: index

Every script here runs from `bridge/` (`cd bridge`). Each file's header comment has its full usage and options; this page
says what each one is for, how long it takes and which one to use.

- **npm test** (`node tests/all.js`) runs the scripts marked **npm** in parallel (about 40 s wall with 4 jobs on this machine;
  the slowest are `dealgentest` and `ddtest`), after checking `js/min/` is fresh (`node build.mjs --check`).
- **Playwright** (`.pw.mjs`, `.pw.js`): real Chrome through playwright-core, `channel: 'chrome'`. Install playwright-core in a
  scratch folder (`npm i playwright-core`) and run `NODE_PATH=<that folder>/node_modules node tests/x.pw.mjs`. They serve
  `bridge/` themselves (no server needed) unless marked *needs wrangler*.
- **Online** (`*.test.mjs`): need a running Worker: `node build.mjs && npx wrangler dev --port 8787 --var TEST_TIME_SCALE:0.0167`,
  then `BRIDGE_URL=http://localhost:8787 node tests/online.test.mjs`. Run them after any `src/` change.
- **Harnesses** measure robot strength. They are deterministic for a seed; use a fresh seed for a confirmation run, and
  enough boards to beat the standard error they print. Most take `workers` (keep to 4 or fewer on the shared machine).
- **Benches** measure speed. Most also print a hash or dump of every decision: compare it before/after to prove a speed
  change did not change play.
- Times below are wall time on this machine (Apple silicon, shared with other jobs) at the arguments shown; "~" = estimate
  from the file's notes or a short run.

## Which harness to use

| Question | Canonical | Notes |
|---|---|---|
| Does a bidding change gain? (card play) | `bidsim.js` | Paired, BID_OFF key or `k:knob=value`; heuristic card play. Deals `seededRand('bidsim-'+seed)`. Since round 29 each call is read with its maker's side's knobs (`BID_SIDES`), in bidding and play; `OLDREAD=1` = the old caller-knob reading (also bidslam19, r28-bidsimdec). |
| Does a bidding change gain? (double dummy) | `bidslam19.js` | Owner rule (2026-12-01): judge slam bidding by double dummy. Solves only deals whose auction changed, so 100,000s of deals are cheap. |
| Where does the bidding lose? | `bidpar.js`, `bidloss.js` | Need the DD cache from `bidddsim.js` for the seed first. |
| Where do strong / slam auctions lose? (double dummy) | `slamleak26.js` | Uncontested auctions after 2C, 2NT or 29+ HCP, grouped by auction prefix vs the best making contract; solves its own DD cache (300,000 deals ~25 min). |
| Robots partnering people | `bidhuman.js`, `bidoverbid.js` | Need the `bidddsim.js` DD cache. For a rare deviation, `bidhuman.js 300000 seed --types=q4n --lazy` solves only the deals where it fires (round 27). |
| Heuristic card play (bots.js botPlay) | `heurstim.js` | Against the frozen previous heuristic (`fixtures/basebots5.js`) or `BASE=`; `END=1` for the server's endgame search + rollouts; `leak` mode. |
| A defence feature (BOT_OFF key) | `defsim.js` | Paired, declarer = shipped robot. |
| Rollouts (bots.js botRollout) | `r19-stim.js` (vs heuristic), `r19-vsdd.js` (vs double-dummy-sampling opponents) | Round 19-22 copies of heurstim with ROLL_* knobs. `r29-rollan.js`: DD loss at rollout leads. `r30-defprobe.js`: DD loss of the server robots by side, phase, action and trick. |
| Page robot (double-dummy sampling, ddplay.js) | `ddacc.js` (per decision, cheap), `playsim.js` (whole boards) | `simcache.js` keeps solver results on disk. |
| Opening leads | `leadsim.js` | gen once, then score/fit. |
| Server CPU per robot step | `perfsim.mjs` (one bundle, decision hash), `perfsimab.mjs` (in-process A/B), `heurab.mjs` (botPlayH alone: identity + µs a call) | Cold-process rollout CPU: `r22-rollcpu.mjs`, compared across configs by `r23-warmcmp.mjs`. Bidding cold CPU: `r23-bidcpu.mjs`. |
| Worker (src/worker.js) CPU and storage | `serverbench.mjs` | Old commit vs working tree in Node. |
| Page load / memory / layout | `loadperf.pw.mjs` (slow phone start-up), `memsoak.pw.mjs` (heap growth), `layout.pw.mjs` (no forced layouts), `menucls.pw.mjs` (layout shift) | |
| Does a style.css refactor render the same? | `cssab42.pw.mjs --old=<old style.min.css>` | Computed styles of every element and screenshots under the new and the old CSS in the same page, at 6 sizes, light, dark and high contrast; ~5 min a size. |
| Robot bidding speed | `bidbench.js` | Prints every call too: `cmp` the out file between versions. |
| Solver / endgame speed | `solverbench.mjs`, `endbench.mjs`, `perfend.mjs`, `perfab.mjs` | Node-count dumps for identical-decision checks. |

## Shared helpers: tests/lib/

New tests should use these instead of copying the code again.

| File | Gives | Used by |
|---|---|---|
| `lib/vmload.js` | `loadPage('bidding.js')`: load a page script with its functions as globals (export line dropped); `pageContext(extra)` for a separate vm context | describe.js, flashcards.js |
| `lib/deal.js` | `robotBoard(rand, n, {botCall, max})` -> `{n, dealer, vul, hands, auction, contract}`; `robotAuction(hands, dealer, vul, botCall, max)`; `handText(hand)`. Seeded dealing itself is `seededRand(str)` + `deal(rand)` in js/engine.js. Keep each harness's seed string when migrating it. | bidshow.js |
| `lib/worker.mjs` | `workerAt(commit)`, `currentWorker(extraSource)`, `bundleWorker(src)`: src/worker.js bundled by esbuild with the `cloudflare:workers` stub and imported; `game()` imports src/game.js; `MockStorage` (Durable Object storage that counts rows read/written and alarms) | robotsplit.mjs, matchsync.mjs, dailypost.mjs, serverbench.mjs |
| `lib/pw.mjs` | `chromium` (playwright-core from NODE_PATH, the current folder or bridge/node_modules), `serve({route, delay, api, realConfig})` static server for bridge/ with `/config.js` stubbed (`realConfig: true`, or a function asked per request, serves the real file: needed for any test where the service worker must install, since sw.js checks config.js's bytes against HASH; then block the real game server with `ctx.route(/workers\.dev/, r => r.abort())`), `args()` for `--k=v` flags, `checks()` ok/FAIL counter with `done()`, `sleep` | ownexpl, lazyload, lobbypoll, qa29, swinstall (fully); serve() only: counting, scoring, dealgen, missed, declarer, defence, drills, drillbid, menucls, memsoak, stab (.pw.mjs) |
| `lib/lagproxy.mjs` | A slow network in front of a local server: a TCP proxy that holds each chunk back `ms` each way (plus jitter, order kept; optional extra handshake round trips), for HTTP and WebSockets alike; `p.drop()` cuts every connection. `node tests/lib/lagproxy.mjs <listenPort> <target> <ms each way> [jitter] [handshakes]` | online-lag.pw.mjs; the online tests through `BRIDGE_URL` |

Other shared code: `simcache.js` (disk cache for solver harnesses), `fixtures/ddcache.js` (the bidding harnesses' DD
cache, bridge-dd-<seed>.json in the OS temp folder), `fixtures/guard.js` (loads a baseline bidding fixture with the test
knobs cleared).

## Unit tests (Node)

| File | Checks | Run | Time | npm |
|---|---|---|---|---|
| `all.js` | Runner for npm test (parallel, output in list order; `sim.js` shows its last line) | `node tests/all.js [jobs]` | ~40 s | (is npm test) |
| `test.js` | Scoring, IMP table, auction legality | `node tests/test.js` | 0.1 s | npm |
| `rubbertest.js` | Rubber and Chicago scoring (js/rubber.js) | `node tests/rubbertest.js` | 0.1 s | npm |
| `minitest.js` | MiniBridge rules and robot play with no auction | `node tests/minitest.js 200` | 0.2 s | npm |
| `ddtest.js` | WebAssembly DD solver vs brute force; reused vs fresh instance; ddView/ddDeals/ddSample | `node tests/ddtest.js 200` | 6 s | npm |
| `bidfuzz.js` | Robots facing random (human) calls: legal, no throw, auctions end | `node tests/bidfuzz.js 1000` | 0.3 s | npm |
| `bid-partner-regression.js` | Three-card preference for opener's second major after a quiet two-over-one | `node tests/bid-partner-regression.js` | <1 s | npm |
| `bid-cue-raise-regression.js` | A two-level cue-bid raise lets an overcaller count shortness for game in a major | `node tests/bid-cue-raise-regression.js` | <1 s | npm |
| `play-heuristic-regression.js` | Positions for sure ruffs in the shorter hand, immediate ruffs, and ruffing high enough to beat dummy | `node tests/play-heuristic-regression.js` | <1 s | npm |
| `eqowntest.js` | The equal-card and replay checks read robots' cards only where robots play by botPlay: not at friends-mode tables, not in the page, not people or stand-ins (js/bots.js bpOwnPlay, robotSeat) | `node tests/eqowntest.js [boards]` | 7 s | npm (from round 65) |
| `cxcalltest.js` | The auction replay check (js/bots.js cxSeats, ROLL_CXPEN): botCallOn makes botCall's calls, reads only suit lengths and A K Q J T, and only robots' calls are read, never a person's, nor at friends-mode tables or in the page. |
| `ddpeopletest.js` | The page robots' auction check (js/ddplay.js ddXcheck, wAU): robots' calls are read, never a person's (ddView's `people`: people, stand-ins, empty seats, robots put in during the board). |
| `seatsincetest.mjs` | A robot put in during a board is marked with the board (`since`), so the other robots do not read the seat's earlier cards as a robot's (js/table.js robotIn, js/bots.js robotSeat) |
| `leadhumtest.js` | The opening lead read (ROLL_LPEN / ROLL_ELPEN) reads the card's details only for a robot leader (robotSeat); a person's lead: ROLL_LHUM (js/bots.js bpLeadHum, bpLeadAny) | `node tests/leadhumtest.js [boards]` | 10 s | npm (from round 66) |
| `describe.js` | Every robot call has a sane explanation (describeCall); fixed auctions: illegal calls, a human's king ask or to-play call after a key-card answer | `node tests/describe.js 500` | 0.4 s | npm |
| `rulesfuzz.js` | Rules vs independent reference implementations (scoring, rotation, legality, par, PBN) | `node tests/rulesfuzz.js 600` | 2.5 s | npm |
| `sharetest.js` | Deal links, PBN and LIN import (js/share.js) | `node tests/sharetest.js` | 0.1 s | npm |
| `dealgentest.js` | Deal setup: parsing, constraints met, PBN | `node tests/dealgentest.js` | 9 s | npm |
| `countingtest.js` | Counting practice answers recomputed from the hands | `node tests/countingtest.js` | 0.4 s | npm |
| `bidreviewtest.js` | Your bidding against the robots' (hand record): rows, robots' calls and continuations re-bid | `node tests/bidreviewtest.js [boards]` | 0.3 s | npm (from round 25) |
| `convtest.js` | Convention practice: every convention found, robots' auctions re-bid, key call, judging | `node tests/convtest.js [n]` | 2.5 s | npm (from round 25) |
| `alerttest.js` | Alert marks (render.js `alertKind`) as the system card has them: RKCB and all key-card replies not alerted, Kickback and the hearts queen ask alerted; Kickback steps in suit symbols | `node tests/alerttest.js [deals]` | 2 s | npm (from round 31) |
| `claimnote32.js` | js/table.js robotClaimNote keeps a table's noted robot-claim answer through 15 later notes of other tables (only the oldest is dropped) | `node tests/claimnote32.js` | <1 s | npm (from round 32) |
| `ddfail31.pw.mjs` | Four one-suit hands, isolated and global solver failures, live results refresh, and persistence of late MiniBridge comparisons | `NODE_PATH=... node tests/ddfail31.pw.mjs` | 15 s | by hand |
| `syscardtest.js` | System card (js/card.js) and Convention practice notes (js/conventions.js) checked against bidding.js: each claim's auction read by auctionMetas / describeCall, and robot hands that make the call; `known` = the system itself looks wrong (printed, not failing) | `node tests/syscardtest.js [hands]` | 10 s | npm (from round 29) |
| `progresstest.js` | Your progress: the practice log, the day's count and goal toast, streaks, calendar, weekly buckets from History boards, trend, 400-day cap | `node tests/progresstest.js` | 0.1 s | npm (from round 27) |
| `solvertest.js` | Double-dummy solver's pure helpers: hand parsing (spaces, dots with voids, letters, symbols, dashes, errors), reading and filling hands, the solve job, declarer's tricks, best cards, replay | `node tests/solvertest.js [n]` | 0.1 s | npm (from round 30) |
| `handevaltest.js` | Hand evaluation's pure helpers: hand-checked counts and explanations, HCP / losers / shape / length points against the robots' `evalHand` and `ltc` on random hands, the dealt hands, the opening against `botCall` | `node tests/handevaltest.js [n]` | 0.2 s | npm (from round 30) |
| `picturetest.js` | The hand-record image's pure helpers: which records qualify, the model (result line, HCP, ranks, auction offset and colours, double-dummy table, par, names, alt text), and the layout on hand-made and n random boards: every card once, every text inside, no overlaps, the board box clear, long suits shrunk | `node tests/picturetest.js [n]` | 0.6 s | npm (from round 31) |
| `challengetest.js` | Challenge a friend (`js/challenge.js`): robot boards (some claimed) to link form and back with the same contract, tricks and score; other seeds, illegal calls, cards and claims refused; damaged links; merging players; IMP scores for two and three players. |
| `match8test.js` | The 8-board match's score (`js/match8.js` `Match8.tally`): IMPs per board against the robot table, the running total and won/lost/tied, a board still waiting for the robot table, replays and boards after the eighth not counted, never at a daily table | `node tests/match8test.js` | <1 s | npm |
| `claimresttest.js` | Claim the rest (`js/claimrest.js`): whenever it says the hand on lead holds only winners (judged from what the player sees), the side really takes every trick left double dummy; a few hand-made cases | `node tests/claimresttest.js [400]` | <1 s at 200 | npm |
| `bidknobs.js` | Every `BID_OFF` / `BID_K` knob `js/bidding.js` reads has one row in its knob registry, and every row is still read (`--write` rewrites the columns, keeping the notes) | `node tests/bidknobs.js` | <1 s | npm |
| `scoringtest.js` | Scoring practice (hand-worked and recomputed scores, IMPs, MPs, LTC) | `node tests/scoringtest.js` | 0.2 s | npm |
| `defencetest.js` | Defence practice problems checked independently | `node tests/defencetest.js 15` | 3.4 s | npm |
| `declarertest.js` | Declarer practice problems checked independently | `node tests/declarertest.js 15` | 5.2 s | npm |
| `missedtest.js` | Missed-problem saves, schedule and choice (defence, declarer) | `node tests/missedtest.js` | 1.7 s | npm |
| `drilltest.js` | "Your mistakes" play problems, Leitner queue | `node tests/drilltest.js` | 0.2 s | npm |
| `drillbidtest.js` | "Your mistakes" bidding problems (drBidExtract) | `node tests/drillbidtest.js` | 0.3 s | npm |
| `workerbuild.js` | src/worker.js bundles (esbuild) | `node tests/workerbuild.js` | 2 s | npm |
| `sim.js` | 3,000 robot boards: no illegal call/card, no endless auction; last line = stats (`"errors":0`, `"long":0`) | `node tests/sim.js` | 1.5 s | npm |
| `flashcards.js` | Flashcards and explorer helpers | `node tests/flashcards.js [n]` | 0.2 s | npm (from round 24) |
| `playfromtest.js` | Play from here / Just declare helpers (js/playfrom.js) | `node tests/playfromtest.js` | 0.2 s | npm (from round 24) |
| `claimthink32.js` | The server's stepped claim answer (js/table.js claimVerdict/claimThink/claimDecide) on the server bundle, 8-11 tricks left: true claims turned down with one search vs with the steps, no false claim accepted, CPU a step (needs `node build.mjs`) | `node tests/claimthink32.js [n]` | ~4 min at 150 | no |
| `dailyclaim35.js` | Daily-deal claim checks in steps (src/daily.js dailyClaimQuick/dailyClaimStep, the page's js/daily.js serverTakes) on the server bundle, 7-11 tricks left: true N-S claims refused before (one 20,000-node search) and now, no false claim accepted, page and server agree, CPU of the quick check and a step (needs `node build.mjs`) | `node tests/dailyclaim35.js [n]` | ~25 s at 30 | no |
| `claimtest.js` | Claim solver vs minimax and DDS, claim CPU, claim flows (needs `node build.mjs`) | `node tests/claimtest.js` | 68 s | no |
| `claimsim.js` | Robots claiming in whole games on the server bundle: claim = DD result | `node tests/claimsim.js [300]` | ~1-2 min | no |
| `leadvul.js` | Round 20 one-off: vulnerability's effect on botLead / shown() | `node tests/leadvul.js` | ~10 s | no (obsolete: finding recorded in REVIEW-r20-playperf20) |

## Server tests in Node (no wrangler)

All need `node build.mjs` first and compare src/worker.js with a base commit (first argument).

| File | Checks | Time |
|---|---|---|
| `serverbench.mjs` | Daily leaderboard, lobby list, robot table: identical answers vs base; CPU and rows read. Canonical Worker bench. | 2 s at `e823147 1000` |
| `robotsplit.mjs` | Robot claim check split from its card (round 21): same play, CPU per alarm | 5 s |
| `matchsync.mjs` | Board chunks and team-match sync (round 22) | 34 s |
| `dailypost.mjs` | Daily results stored as chunks (rounds 21-22), across wakes and rollbacks | 1.5 s |

## Online tests (need wrangler dev)

| File | Checks | Run | Time |
|---|---|---|---|
| `online.test.mjs` | End-to-end table flows with WebSocket clients | `BRIDGE_URL=... node tests/online.test.mjs` (TEST_TIME_SCALE on for time limits) | 263 s |
| `online-multi.test.mjs` | Races, two tabs, reconnects, stand-ins, rate limits | same | ~2 min |
| `online-adv.test.mjs` | Hostile/careless clients | same | ~30 s |
| `online-net.test.mjs` | Sleeping phones, dead connections, claim/undo races | wrangler with `TEST_STALE_MS:3000` and `TEST_TIME_SCALE:0.0167` (without it 5 checks fail: stand-ins, board time, host), then `BRIDGE_URL=... STALE_MS=3000 node tests/online-net.test.mjs` | ~2 min |
| `online-stab.test.mjs` | Sleep through a robot move, floods, table limit | wrangler with `TEST_STALE_MS:3000` and `TEST_TIME_SCALE:0.0167` (the host stand-in checks need it) | ~2 min |
| `online-restart.test.mjs` | Durable Object evicted mid-board (starts its own wrangler on a free port, or `PORT` if given and free) | `node tests/online-restart.test.mjs` | ~1 min |
| `online-claim32.test.mjs` | A hard true and a hard false claim against robots, worked out over several alarms, answered right | wrangler with `--var ROBOT_DELAY_SCALE:0.1`, then `BRIDGE_URL=... node tests/online-claim32.test.mjs` | ~1-3 min |
| `dailyclaim35.test.mjs` | Daily-deal claims checked over several posts (round 32): today's boards claimed at 9-11 tricks left for exactly N-S's double-dummy count (accepted, some after several 202 answers) and one more (refused) | `BRIDGE_URL=... node tests/dailyclaim35.test.mjs` | ~1 min |
| `online-fuzz.test.mjs` | Seeded action fuzzer: two players and robots send sensible moves and junk and drop connections; after each round an onlooker must get a whole, consistent table (use 16+ rounds: the table must move on) | `BRIDGE_URL=... node tests/online-fuzz.test.mjs [--seed=1] [--rounds=20] [--steps=40]` | ~1-2 min |
| `online-lag.pw.mjs` | Playwright, round 32: the page as a player behind `lib/lagproxy.mjs` (about a 2.3 s round trip): a move shows at once and is sent once, two taps on Undo take back one card, no false "Still trying", reconnect after a drop | wrangler, then the proxy in front of it (see the file's header) | ~2 min |
| `keylink31.pw.mjs` | Playwright, round 31: a "Play as me on another device" link opened with an online table open keeps the table's #CODE in the address when cancelled, own or accepted | wrangler with `TEST_TIME_SCALE`, `ROBOT_DELAY_SCALE:0.3` | ~1 min |
| `walkonline30.pw.mjs` | Playwright, round 30: a whole online board by tapping at 390 and 1280 px, light and dark (lobby, robots, chat, hand record, next board, leave and return): errors, overflow, stuck turns, "undefined" text | wrangler | ~2 min |
| `twopage30.pw.mjs` | Playwright, round 30: two real pages at one table (390 px host, 1280 px guest), undo agreed and a claim answered by tapping, three boards | wrangler | ~2 min |
| `daily.test.mjs` | Daily results API: honest boards accepted, refusals | `BRIDGE_URL=... node tests/daily.test.mjs` | ~30 s |
| `chatreturn.pw.mjs` | Playwright: leave an online table with the chat scrolled up, come back: the chat shows its latest line (phone, desktop) | wrangler, then `node tests/chatreturn.pw.mjs http://localhost:<port>/` | 15 s |
| `online-sleep.pw.mjs` | Playwright: page sleeps mid-board, reconnects, takes its seat back | wrangler with `TEST_STALE_MS:30000` | ~1 min |
| `online-client.pw.mjs` | Playwright: the page on flaky networks: offline mid-auction, a silently dead connection mid-play, drops with a claim or undo pending, two tabs, daily results posted after being offline | wrangler with `TEST_STALE_MS:30000`, then `node tests/online-client.pw.mjs http://localhost:<port>/ [--only=offline,dead,pending,tabs,daily]` | ~2 min |
| `net-reconnect-edge.pw.mjs` | A queued bid survives a second silent connection and is applied once. With `--before-state`, the replacement responds to pings but never sends table state. | `node tests/net-reconnect-edge.pw.mjs http://localhost:<port>/ [--before-state]` | 12–20 s |
| `table-reconnect-regression.mjs` | A returning player receives a missed result from the other room in a team match | `node tests/table-reconnect-regression.mjs` (starts Miniflare itself) | |
| `online-bid-hover.pw.mjs` | Bottom bidding-box tooltip with a built-in robot partner on a temporary private table. With `--touch`, the bid list opens without submitting and closes when the auction changes. | `node tests/online-bid-hover.pw.mjs http://localhost:<port>/ [--touch]` | ~5 s |
| `online-dupmark.test.mjs` | A move with a stale progress mark (a late first copy after a resend) is ignored; moves without a mark still work | `BRIDGE_URL=... node tests/online-dupmark.test.mjs` | ~10 s |
| `swonline.pw.js` | Playwright: online table + update reload keeps the seat | `node tests/swonline.pw.js http://localhost:8873/` | ~1 min |

## Playwright page tests (serve bridge/ themselves)

| File | Checks | Time |
|---|---|---|
| `stab.pw.mjs` | Targeted stability: reload mid-board, double taps, ... | 82 s |
| `bidpractice.pw.mjs` | Robot bid previews, confirmation, rotation, keyboard calls, auction announcements, and delayed analysis with stable review focus | |
| `practice-compare.pw.mjs` | Offline robot comparison worker, paired board results, stale and early completion fallback, and comparison timing under 4× Chrome throttling | |
| `bridge-rotation-edge.pw.mjs` | Seven playable cards in one compact Defence practice row remain reachable after rotation | |
| `dds-worker-regression.pw.mjs` | A double-dummy job arriving during warm-up shares the existing WASM initialization | |
| `offline-update-edge.pw.mjs` | A service-worker update rejects stale HTML from a retained release while keeping an older tab working | |
| `table-controls.pw.mjs` | Keyboard control isolation, landscape tabs, auction scroll, and announcements | |
| `syscard.pw.mjs` | Convention search, example worker and fallback, landscape scroll during replacement, and offline generation | |
| `renderplay-perf.pw.mjs` | Seeded cardplay replay, card-back churn and toolbar timing. Accepts baseline renderer and table sources for an A/B comparison. | |
| `ui-stab.pw.mjs` | Round 16 checks: API timeout toast, offline, CLS | ~1 min |
| `soak.pw.mjs` | Long random soak of practice screens (`--mode`, `--vp`) | as long as asked |
| `monkey.pw.mjs` | Seeded random UI fuzzer over every screen (`--seeds`, `--vp=both`, `--replay`/`--shrink` an action log, `--regress` for the bug repros); table invariants, stuck screens, errors | ~25 s per 150-step run |
| `bidreview.pw.mjs`, `conventions.pw.mjs`, `counting.pw.mjs`, `dealgen.pw.mjs`, `declarer.pw.mjs`, `defence.pw.mjs`, `drills.pw.mjs`, `drillbid.pw.mjs`, `scoring.pw.mjs`, `missed.pw.mjs`, `progress.pw.mjs` | One practice screen each at 390 and 1280 px (some light and dark): flow, keys, focus, answers | 8-26 s each (dealgen 26, drills 20) |
| `solver.pw.mjs` | Double-dummy solver at 390 px light/dark and 1280 px: home groups and heights, loaded after the load event, typing and errors, the table and par, card numbers against the table, Best card to the end gives the table's tricks, keys, a pasted link and a hand record with their play, More menu, axe on the play screen (if axe-core is found), an offline pass with the service worker | ~1 min |
| `challenge.pw.mjs` | Challenge a friend at `desk`, `phone` or `land` (1280x800, 390x844, 844x390): start, aids off, 4 or 8 boards, Results, Bob opens the link (same deals, reload mid-board), comparison, a player's board from a cell (titled with their name, Results back), the link back, More menu list, a second challenge started mid-board keeps the first one's board, no page errors. |
| `chalview35.pw.mjs` | Challenge results and a player's board window at 1280x800, 390x844 and 844x390 from a made-up 8-board challenge with a long opponent name: no sideways scroll, the board window named, Results back (round 32, ~15 s) |
| `handeval.pw.mjs` | Hand evaluation at 390 px light/dark and 1280 px: home groups 4/2/6 and Card play's first row unchanged, the button's place and no overlap, loaded after the load event, all five questions by tap and key, marks and explanations, columns, score and record, no layout shift while answering, toggles, N, Escape, the table's More menu, axe, offline | ~30 s |
| `picture.pw.mjs` | Hand-record image at 390 px light/dark and 1280 px: picture.js loaded after the load event, the Image button in the record's Save row, the panel by tap and keyboard, the ticks redraw it, the PNG's size and colours, the analysis filling in, Download PNG, axe on the open record, no sideways scroll, no page layout shift, History's records too; offline (the service worker keeps picture.js) | `NODE_PATH=<dir with playwright-core> node tests/picture.pw.mjs [--shots=dir]` | ~40 s | no |
| `side34.pw.mjs` | Sideways phones: a side dummy (6- and 7-card suits, tens) clears the plates below at 540x300 to 932x430 (by 1 px at 540x300 and 568x320); MiniBridge side names fit next to a two-digit HCP tag at 844x390 and 932x430 | `NODE_PATH=<dir with playwright-core> node tests/side34.pw.mjs` | ~25 s | no |
| `east34.pw.mjs` | Sideways phones, round 34: East's and West's plates and dummy stay inside the table at 568x320, 667x375, 740x360, 844x390; a side dummy with a 6-7 card suit clears South's plate by 1 px; North's plate clears the board box (also as dummy) | `NODE_PATH=<dir with playwright-core> node tests/east34.pw.mjs` (`SHOT=<dir>` saves screenshots) | ~30 s | no |
| `m8back33.pw.mjs` | 8-board match: a board's hand record opened from the summary has "‹ Match" back to it (tap and Enter), a record opened from the table has none, at 390 and 1280 px | `NODE_PATH=<dir with playwright-core> node tests/m8back33.pw.mjs` | ~1 min | no |
| `resultplus.pw.mjs` | The practice result panel: "Double dummy: N" once solved, the robot table's score and swing, Play again (button and A; not in an 8-board match; not in a rubber, nor the hand record's), U for Undo, at 375 and 1280 px | ~20 s |
| `focuspark.pw.mjs` | Keyboard focus between your turns: after a call or card from the keyboard it waits on the bidding box or your hand (no ring), and Pass or a legal card has it again in your next turn; a tap leaves it alone (390 px touch) | ~15 s |
| `dummyroom.pw.mjs` | Dummy's arrival at the opening lead: the backs keep one room on every deal, and the plates move at most 5 px for a 5-card longest suit, 15 px for 4 or 6 (North and East dummy at 768x1024, 1440x900, 740x360) | ~30 s |
| `tneed.pw.mjs` | The play's tricks-needed line ("Need 4 more", the tricks to beat it when defending, Made / Defeated, gone at the end) and the replay's ‹ Costly card / Costly card › (and [ ]), at 375 px light and 1280 px dark; `--shots=dir` | ~40 s |
| `showed.pw.mjs` | What the bidding showed: the button under the auction once it is over and More > Bidding summary, the window (every hand dealer first, each call's meaning, the summary: 1NT then 2♠ = 15-17, balanced, 4+ spades; your 2♣ Stayman), Escape, a person's call shows only its alert, the hand record's folded section and its auction explaining your calls on the board just finished; 375 and 1280 px, light and dark; `--shots=dir` | ~25 s |
| `session.pw.mjs` | The last practice session on the home page: none after one board; after three, the boards, IMPs against the robots, best and worst with links (a deal played again counted once, at its last play); kept on reload; a link opens that hand record at the practice table; looking only keeps it; ✕ dismisses it (focus to Continue practice); a malformed store is ignored; 375 and 1280 px, light and dark; `--shots=dir` | ~25 s |
| `sharesheet.pw.mjs` | Share link on a phone (touch, coarse pointer): the hand record's Share link and a shared deal's Copy link call `navigator.share` (stubbed) with the board's link (decoded back) and "Bridge, board N: 4♠ by North +1"; closing the sheet copies nothing, a refused one copies; on a desktop it copies with the toast | ~10 s |
| `dealpick.pw.mjs` | The practice result's Next deal list: saved, used for the next board, same as Options; under your hand on a phone held upright, in the panel elsewhere; not in an 8-board match or a what-if table; 375, 1280 (dark), 320 and 740x360 px | ~25 s |
| `claimrest.pw.mjs` | Claim the rest: offered at the start of a trick when every card in the hand on lead is a winner; one tap claims them all (`--shots=dir`) | ~30 s |
| `sr33focus.pw.mjs` | Claim the rest is said once per position in `#srLive` and takes no focus; the Challenge results buttons (a board, Results, All challenges, Send link, the table's Results, closing) keep the focus off `<body>` | ~60 s |
| `walk30.pw.mjs` | Round-30 walkthrough: every home screen at 390 and 1280 px, light and dark: page and console errors, failed requests, overflow, layout shift (`--offline`, `--shots=<dir>`) | ~2 min |
| `topbar30.pw.mjs`, `tcode31.pw.mjs`, `connstate31.pw.mjs` | An online table's top bar on phones keeps one row of buttons during a board; the cut table code shows whole on a tap; "Reconnecting…" and "2 watching" stay readable (rounds 30-31; `tcode31` also the 861-1100 px title row) | ~30 s each |
| `keylink30.pw.mjs` | "Play as me on another device" link opened over a practice table: the device takes the other identity and stays seated (round 30) | ~15 s |
| `polish31.pw.mjs` | Round-31 small fixes (a shared deal's record has "Play it out in the solver", and others listed in its header) | ~30 s |
| `hedeck31.pw.mjs`, `heenter31.pw.mjs` | Hand evaluation: four-colour deck colours; a typed number then Enter answers one question, not two (round 31) | ~15 s each |
| `human36.pw.mjs` | Plays practice boards as a person would at 390 and 1280 px (the robots' own call tapped in the bidding box, random legal cards by tap at the fan's visible edge, Claim near the end, Next): every board ends, no page errors, no sideways scroll; `--online=http://localhost:<port>/` does the same at an online table with three robots (wrangler) | `NODE_PATH=<dir with playwright-core> node tests/human36.pw.mjs [--boards=3] [--vp=phone,land,desktop\|both] [--online=url] [--shots=dir]` | ~2 min at 3 boards | no |
| `a11y.pw.mjs` | Accessibility: axe-core (serious/critical fail) on home, every practice screen, the table in auction/play/end, hand record, Options, system card (390/1280, light/dark/high contrast); a keyboard-only practice board (focus, live region, dialogs). Needs `npm i axe-core` next to playwright-core (`--only=axe|kbd`, `--vp`, `--themes`) | kbd ~1 min, axe ~6 min |
| `polish26.pw.mjs` | Round-26 small fixes, no server: a table full of onlookers is tried once (one toast, back home), bidding-box labels "1 heart", four-colour clubs 4.5:1+ in dark mode, banner and dialog titles h2 at the same size | ~2 min |
| `ltdeal.pw.mjs` | Lead practice worker deals = the page's own | ~30 s |
| `ownexpl.pw.mjs` | Own calls show the partner robot's reading | 8 s |
| `humexpl35.pw.mjs` | South's calls after a key-card answer (king ask, to play) and an illegal call show the partner robot's reading in the live auction: title and the bubble on a tap | ~5 s |
| `lazyload.pw.mjs` | Practice files load after the home page, early taps open once, cancelled requests stay closed, and failed requests can be retried | |
| `lobbypoll.pw.mjs` | Lobby polling every 30 s only while visible (fake clock) | 4 s |
| `dailyposted.pw.mjs` | Daily deals: a board's result is posted once, also when Next is pressed while its post is on its way (round 27) | ~20 s |
| `dailypend35.pw.mjs` | Daily deals: a claim the server checks over several posts: the page posts again after each 202 and marks the board posted only on the final answer (round 32) | ~15 s |
| `practicesave.pw.mjs` | Practice save split in two keys; old format loads; save cost | ~30 s |
| `layout.pw.mjs` | Page perf: no forced layouts, observed sizes = measured | ~1 min |
| `loadperf.pw.mjs` | Slow phone startup (4× CPU, Slow 4G), repeat and offline visits, and paired startup experiments with optional local HTTP/2 | ~1 min |
| `memsoak.pw.mjs` | Page perf: heap, DOM nodes, listeners, workers over a long session | 8 min (501 s, 3 in parallel) |
| `statsload.pw.mjs` | Page perf: History's 2,000 boards are read from IndexedDB in chunks (no long task over 120 ms at 4× CPU; one read was ~370 ms), every board in the same order, a new board added once; also 0 and 200 boards | ~40 s |
| `practicetabs.pw.mjs` | Practice open in two tabs (the tab left behind doesn't save over the newer table, and takes it when used again); storage full mid-board | 60 s |
| `qa29.pw.mjs` | Round 29: Convention practice's worker failing (404, no answer, throws), conventions switched mid-search, offline with and without the service worker copy; a slow first visit with early taps on Conventions, Your progress and a hand record, from the table or from History (its bid review comes when bidreview.js does); a late file that failed once loads on the next tap (`--only=fail,hang,throw,switch,practice,slow,offline,latefail`) | ~2 min |
| `swinstall.pw.mjs` | The service worker installs under `serve({ realConfig: true })` and fails under the default stand-in config.js | ~10 s |
| `screens.pw.mjs` | Going home closes every practice screen; leaving lead practice as its worker loads is not a page error (`--root=` for a baseline) | 10 s |
| `menucls.pw.mjs` | Page perf: layout shift when a practice menu changes | 25 s |
| `swupdate.pw.js` | Service worker: versions A-D, safe-moment reload, practice survives (`node tests/swupdate.pw.js .`) | ~1-2 min |
| `swhash.pw.js` | Service worker copies only changed files (by hash) | ~1 min |
| `swprune.pw.js` | Old worker does not prune the installing copy | ~1 min |
| `swrace.pw.js` | Three versions: pins kept across install | ~1 min |

## Bidding harnesses

| File | What | Time |
|---|---|---|
| `bidsim.js` | **Canonical** paired feature test, card play | <1 s for 400 boards (`400 k:ntq=32 orgt24 3`; only boards whose auction changes are played) |
| `bidslam19.js` | **Canonical** paired test scored double dummy (rare/slam features) | 1.2 s for 2,000 deals (9 changed); DD solves dominate |
| `bidddsim.js` | Current bidding vs the pre-2/1 bidding (`fixtures/oldbid.js`) or `--base=basebidN`, DD-scored; also builds the DD cache the next four read | minutes per 1,000 boards (DD solves) |
| `bidpar.js` | Where self-play lands away from par, by kind | fast once the cache exists |
| `bidloss.js` | Uncontested auctions vs best DD contract | fast once the cache exists |
| `bidhuman.js` | Robots partnering a "human" who deviates once a board | fast once the cache exists |
| `bidoverbid.js` | Robots vs a reckless overbidding human | fast once the cache exists |
| `kcleak29.js` | After an RKCB 4NT: the asker's continuation vs the key cards really held, DD (one system for all four seats); `--by=cont|miss|gap|resp|pre|open`, `--where=` filter, `--save/--load` | ~6 min for 300,000 deals (4 workers) |
| `kbleak30.js` | `kcleak29.js` for the Kickback ask (4D clubs / 4H diamonds, tag kback) instead of 4NT | as kcleak29 |
| `kcint32.js` | Round 32: opponents' interference over our key-card asks, forced (the next opponent doubles or bids a 5+ / 6+ suit, or after the answer; `mode` x, bid, bid6, late, mix), the rest bid twice (base / test knobs), DD-scored for the asking side. Robot opponents almost never interfere, so `bidslam19.js` can't measure this | minutes (DD solves of changed deals only) |
| `xpull30.js` | Round 30: where pulling partner's 3+-level penalty double gains or loses at card play (`END=1`), grouped by a feature of the pull | minutes |
| `bidshow.js` | Print auctions with hands (`node tests/bidshow.js 10 1 "^1S P 1N"`) | <1 s |
| `bidwhy.js` | Why one robot call (`node tests/bidwhy.js "K7.JT74.94.AQT87" N N "P P 1D 1S"`) | <1 s |
| `slamtext37.js` | Seeded robot auctions: a hash of every call (robot calls unchanged after a text-only edit) and the generic texts on slam-auction calls (`node tests/slamtext37.js 10000 40`; `ALL=1` lists the slam placement texts instead) | 3 s |
| `bidsim18.js` | Superseded: wrapper reproducing round 18's numbers with bidsim.js | |

## Card play and lead harnesses

Run `node tests/leadruffbench.js 600000 dec-singleton-holdout 4` for the paired opening-lead comparison on voids in trumps. Only changed leads need a double-dummy solve.

`node tests/leadsamplebench.js 350000 lead-void-dec08-c 6 40` compares the sampled opening-lead prior on the audit deal and a seeded holdout. `node tests/ddruffbench.js 300000 sampler-ruff-holdout-b 8` compares the sampled defensive choice with a forced master-trump ruff. Both use fixed samples and score the paired choices with the full deal and double-dummy continuation.

| File | What | Time |
|---|---|---|
| `heurstim.js` | **Canonical** heuristic card play vs previous heuristic (cmp / leak) | 2.3 s for `100 cmp heurstim 2` |
| `defsim.js` | **Canonical** defence feature, paired | ~1 min a 600 boards (est.) |
| `playsim.js` | DD-sampling robot vs heuristic, whole boards (`XONLY=1`: doubled boards only) | slow: ~0.2-0.3 s a decision |
| `ddacc.js` | DD-sampling decisions scored DD (current vs NEW options) | minutes a 200 boards |
| `leadsim.js` | Opening leads: gen data set, then score/fit/tune | gen slow, score fast |
| `heurfit.js` | Fit heuristic suit-choice weights to DD/rollout targets | minutes |
| `r19-stim.js` | Rollouts on/off (ROLL_* knobs) against the heuristic; used by roll22 | as heurstim |
| `r29-rollan.js` | Double-dummy loss at rollout leads (8-12 cards): heuristic card, played card, best of the top-2/top-3 suits; ROLL_* env knobs | ~30 s at 1,500 boards |
| `r32-swdiag.js` | Round 32: why the defenders' switch rollouts miss: DD tricks lost at defenders' leads with 8-12 cards for the heuristic's card, the card played, the best candidate, rollout values by margin, prior combinations and DD of the rollout's own layouts; `COST=1`: solver nodes of a full DD solve after the lead | minutes |
| `r32-stim.js` | Round 32: copy of `r19-stim.js` whose leak report also splits the declaring side by cards left and by rule | as r19-stim |
| `r30-endgone.js` | Round 30: endgame decisions where the old equal-card dedupe (`END_GONEOLD=1`) picks a different card | ~1 min at 300 boards |
| `r24-leadfit.js`, `r24-leadver.js` | Round 24: where `botLead` loses against double dummy by category, a refit of its suit-contract weights, and the check of the new weights against the old (`BOT_OFF lw24`) | minutes |
| `r30-defprobe.js` | Round 30: double-dummy loss (tricks and IMPs) of the server robots at every decision, by side, strain, phase (opening lead / 8-12 cards / endgame), action (lead cont/new, follow 2nd/3rd/4th, discard, ruff), rule and trick; `DUMP=regex` prints positions | ~3 min at 3,000 boards |
| `r19-vsdd.js` | Rollouts against DD-sampling opponents | slow |
| `r19-ddacc.js` | Rollouts' changed decisions scored DD on the real deal | minutes |
| `r26-ddacc-x.js` | Round 26: decisions on page-like play (all seats sampling, as round 24's r24-ddacc-dd.js), `XONLY=1` doubled boards only, `ODD=1` | ~4 s a played board, 4 workers |
| `r28-artlead.js` | Round 28: botLead reading artificial calls by meaning vs `BOT_OFF artrd` on a leadsim gen file (DD IMPs; `play=1` played out) | seconds |
| `r28-bidsimdec.js` | Round 28: bidsim sq4r route split by same/different contract and lead (END=1 play) | ~2 min for 1.2M deals, 4 workers |
| `r26-ddtime.js` | Round 26: page-budget time per decision, current vs NEW, `SLOW=4` phone, `XONLY=1` | minutes for 10 boards |
| `ddacc-lim.js` | Round 13-14 copy of ddacc.js with LVF/LIMF filters (auction limit work) | superseded by ddacc.js except for LIMF |
| `r18-stim.js` | Superseded by r19-stim.js (round 18 copy of heurstim, SIDE=) | |
| `r18-clsacc.js` | Obsolete: round 18 ddClasses fix check (copy of ddacc) | |
| `r18-hfdump.js`, `r18-fit.js`, `r18-refeat.js` | Round 18 offline refit of BOT_DLEAD_W / BOT_SWITCH_W (dump, fit, recompute features) | keep for the next refit |

## Benches

The seeded Chrome cardplay replay in `tests/renderplay-perf.pw.mjs` counts card-back insertions, compares rendered states, and times the rendering and synchronous layout work. In the 11-sample A/B, card-back insertions fell from 1,300 to zero per four-deal replay. Median render and layout time per card fell from 0.383 to 0.316 ms on desktop and from 1.721 to 1.507 ms on an emulated phone with 4× CPU throttling. These timings cover the rendering path on one machine. Device timing and end-to-end input latency remain unmeasured.

For System Card examples, a forced 1.5-second search for an impossible auction produced a median longest frame gap of about 1,483 ms when run synchronously and 17 ms with the background worker or chunked fallback in Chrome. Both searches still ran for roughly the same elapsed time. `tests/syscard.pw.mjs` exercises the user interaction, fallback, and offline worker.

| File | What | Time |
|---|---|---|
| `perfsim.mjs` | **Canonical** server CPU per robot step + decision hash (`[game.mjs] [seed] [boards]`) | 0.2 s for `src/game.js p 5` (default 30 boards) |
| `perfsimab.mjs` | perfsim as in-process A/B of two bundles (`CPU=thread`: main-thread CPU) | minutes |
| `heurab.mjs` | botPlayH (heuristic card choice) A/B of two bundles: identical card, rule and features on recorded table and rollout positions, then µs a call (`a.mjs b.mjs [seeds] [boards] [every] [rounds]`) | ~1 min |
| `leadokeq.mjs` | bpLeadOk (the layout pools' opening-lead check, kept per rank mask) = leadCards(...).includes(card) on every strain, suit, mask and card (`[game.mjs]`) | ~5 s |
| `engineab.js` | js/engine.js A/B of two copies: every helper compared on 200,000 random and odd inputs (bad cards and seats, holes), then ns a call of the hot helpers (`old-engine.js [new=js/engine.js] [cases] [rounds]`) | ~1 min |
| `r22-rollcpu.mjs` | **Canonical** cold-process CPU per robot card (rollout budget) | ~30 s |
| `r23-warmcmp.mjs` | Compares rollcpu configs, min over REP processes | minutes |
| `r32-alarmcpu.mjs` | **Canonical** server CPU per Durable Object invocation: a robot table in Node, one robot move per `alarm()`, bundled with its warm-up as a new isolate; least of `runs` fresh processes (`[bridgeRoot] [seed=ac1] [boards=40] [runs=3]`, `ROLL_*` env knobs) | ~1 min |
| `r23-bidcpu.mjs` | Cold-process CPU per robot call | ~10 s |
| `perfend.mjs`, `perfab.mjs` | Warm endgame / claim cost; A/B of two bundles | ~1 min |
| `endbench.mjs` | botEndgame decisions + node counts (identical-decision check) | ~1 min |
| `solverbench.mjs` | Claim solver node counts + hash (identical-result check) | 1.7 s (600 positions) |
| `bidbench.js` | **Canonical** robot bidding speed + every call (identity) | ~20 s at 20,000 deals |
| `bidsides.js` | Round 29: `BID_SIDES` harness hook (each call read with its side's knobs) works and restores knobs; in npm test | <1 s |
| `drbidbench.js` | drBidExtract speed + identity | ~10 s |
| `serverbench.mjs` | Worker bench (see server tests) | 2 s |

## Other files

- `simcache.js`: library (disk cache for playsim, ddacc, heurstim, heurfit; `NOCACHE=1` off).
- `notes-ben-leads.md`: notes on BEN's opening-lead model (licence, why it is not used).
- `fixtures/`: frozen baselines. `basebidN.js` = js/bidding.js at the start of round N (`basebid.js` before the
  constructive changes), `basebotsN.js` = js/bots.js heuristic baselines (`basebots5.js` is heurstim's default),
  `oldbid.js` = bidding before the 2/1 rewrite, `guard.js`, `ddcache.js` (see above). `fixtures/r16-*.js` are round 16
  one-off analysis scripts (lead fit, limit violations; see HANDOFF-r16-play16.md), not fixtures; `r16-xh.js` is
  referenced nowhere.

## Layout

Files stay flat in tests/ for now: dozens of comments in js/*.js, src/, sw.js and the HANDOFF/REVIEW notes name
`tests/<file>`, and other agents edit these files in parallel. A move into unit/ pw/ online/ harness/ bench/ subfolders
needs those references changed in the same commit.
