# Review r30-slam30 (kh5, kbs, q5k)

**Verdict: MERGE WITH FIXES.** The fixes are small: bump DR.BV and correct two lines of text. The logic is correct and
legal, and the DD gain is positive on a fresh seed. No blocking issue.

## Measurements (independent)
- DD, all three on vs all off, fresh seed rv30q, 200k deals, MINHCP=22:
  `MINHCP=22 node tests/bidslam19.js 200000 k:kbs=1,k:q5k=1,b:kbs=0,b:q5k=0,+kh5 rv30q 2 2`
  617 auctions changed, **+210 ± 88 IMPs** (2.4 SE). The claimed rate is +964/600k = +321/200k. My result is lower but
  inside 1.3 SE of it.
- bidfuzz 3000: 16832 robot calls, 0 problems.
- Merge with main in a scratch worktree: the only conflict was bridge/sw.js (took main's, then rebuilt). drills.js
  merged clean. `node build.mjs --check` is up to date. `npm test -- 2` exit 0: syscardtest 305 claims with 0
  mismatches, convtest all good, sim errors 0 and long 0. Scratch worktree removed.
- BID_SIDES: a reader with kh5/kbs/q5k off reads the N-S calls 5H ("2 key cards (the queen not shown)"), 5S (queen ask)
  and 4S (Kickback for diamonds) by the bidder's knobs. This is correct.

## Correctness and legality (checked by code reading and by botCall/_describe probes)
- kh5 answers (js/bidding.js:1802-1806): 5C and 5D catch 0/1/3/4/5 key cards, so the 5H `() => true` row catches
  exactly 2. Robots never reach the 5S row. A human's standard 5S answer reads as `kc [2], q: true`, and the robot asker
  then places the contract as before (missing 0: 7H or 5NT or 6H; missing 2: 6H, the same as the old forced 6H).
- Asker after 5H (rkcbPlace, :1871, :1893): missing 2 = pass 5H. Missing 1 = 6H (qaskCall gives null above 5H).
  Missing 0 = the 5S queen ask only when the queen is not known and tot >= g5. With the queen known, the old 5NT/7H path
  is used. Probes confirm: 1 kc + 5H = P, 2 kc + 5H = 6H.
- The robot asker never bids the queen ask, or the 7 after 5NT (:1837, g7 points), with a key card missing. The q5
  ask requires `missing === 0`.
- Legality: rkcbTable runs only when RHO passed and partner made the last bid (:1797). So 5S/5H (ask), 5NT/6x/7x
  (answers) and 7x/6x (after qr5) are always legal. q5 is null when the answer carries a queen flag
  (old 4-step Kickback 5D, the human's 5S) or a multi-option kc. So it does not fire on 4NT-RKCB-diamonds 5D (0/3/5),
  the kcask direct 5D, or the 4-step Kickback.
- kbs (kbMeaning :2007-2016, kbAsk :2021): 4S is Kickback only for diamonds, with hearts ours or 4H illegal, and spades
  not ours. It never applies when 4H Kickback is available. In natMean, kbMeaning comes before kcAskMeaning (:508-509).
  So in those auctions 4S as a spade control ask is replaced by Kickback, and kcAsk/kbAsk/describe agree on this. The
  DD measurement covers this trade-off. The 3-step answers and the places after them are correct: 4NT 1/4 then 5D with 2
  missing or 5C queen ask; 5C 0/3/5 then 5D; 5D 2 then pass with 2 missing, or 5H queen ask with all key cards.
- No clash with other 5S/5H meanings: after 4N-5H, rkcbPlace has no other 5S row (no exclusion, and qaskCall above 5H
  is null). After 4S-5D, 5H has no other row.

## Human partner
- Robot 5H: hover "2 key cards (the queen not shown)". Robot asker's 5S: "All key cards are held; asks for the hearts
  queen: 5NT with it, 6♥ without". Human 4S for diamonds: read and explained as Kickback, with the steps listed.
  Robot 5D answer: "2 key cards". The card has a new Slams row (js/card.js:68) and an extended Kickback row (:69).
  conventions.js:26 has the hearts and 4S exceptions. syscardtest covers these (tests/syscardtest.js:174-178, 387).
- When a human answers 5S (standard 2+Q), the robot reads it correctly (see above).

## Findings
1. **(fix, merge) DR.BV not bumped.** js/drills.js:20 is still `BV: 14` on the branch and after the merge, but the
   robots' calls change (the handoff says so itself). Bump it at merge.
2. **(fix, text) The 7-answer explanation is garbled.** js/bidding.js:1836 reads "Has the hearts queen and a side king
   with extra trump length, or two side kings". The rule is: queen (or 5+ trumps) and two side kings, or one side king
   and 5+ trumps. Suggested: "Has the {suit} queen (or 5+ trumps) and two side kings, or one side king and 5+ trumps".
   The queen-ask alert (:1903) lists only 5NT and 6x. Add "7x with it and the kings", as on the card.
3. **(low, text) The generic RKCB card row and the hearts exception.** js/card.js:67 and conventions.js:26 still say
   first "5{H} 2 no queen, 5{S} 2 with it" and add the hearts exception afterwards. This is acceptable because the next
   row is explicit. Optional: write "(with hearts trumps, see below)" in row 1.
4. **(low, human risk) A human asker who bids 5S after 5H with a key card missing can get 7H.** The responder trusts
   "all key cards held" (:1836). Probe: 1H P 3H P 4N P 5H P 5S P with SK6 HKQ52 DK765 C832 gives 7H. The card says
   "holding all key cards", but card row 1 says "next step asks for the queen", which invites this misuse. Clarify the
   text. No code change needed.
5. **(info, not a fix) 5+ trumps count as the queen for the 7 answer.** The three largest losers on rv30q were 7H
   doubled in a 9-card fit missing the queen (boards 185591, 17076, 135944). I measured a variant where the 7 answer
   needs the real queen (scratch only, same seed): 5 auctions changed, -7 ± 31 (flat). Keep it as it is.
6. **(info) Open items from the handoff are still open.** These are diamonds with neither 4H nor 4S available, and the
   5C-read-as-4 misses.
