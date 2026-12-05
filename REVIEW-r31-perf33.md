# Review: r31-perf33 (bpLeadOk)

**Verdict: MERGE.** The memo is sound and every identity check is clean.

## Key assumption (does the lead check depend only on the suit's ranks and NT/suit?) -- holds
- `bridge/js/leads.js:20-32` leadCardOf reads only: the cards' ranks (`rankOf`, sort by rank), `h.length`, `strain === 'N'`, and `h[0][1] === 'A'` (the rank character, not the suit). It does not read other suits, which suit is trumps, the auction, vulnerability, globals or knobs.
- `bridge/js/leads.js:34` leadCards returns one leadCardOf result per held suit. So `leadCards(hand, strain).includes(card)` is true exactly when leadCardOf(the cards of card's suit) === card. That matches `bpLeadOk`'s rank compare, because the mask is always built from `card`'s suit (`bots.js:362` uses `su = ol.card[0]`; `bots.js:594-596` uses `su = ol.card[0]`).
- Knobs: none feed leadCardOf. ROLL_LPEN and ROLL_ELPEN are read per call, outside the memo (`bots.js:354`, `bots.js:590`). So the cache never needs invalidating when a harness toggles knobs. Nothing reassigns leadCards or leadCardOf (I grepped js/, src/, tests/).
- An unknown strain value is treated the same way by both: the key and leadCardOf both test `strain === 'N'`.

## Table indexing (`bots.js:457-464`) -- correct
- The key is `(NT ? 8192 : 0) | m`, with m at most 13 bits (8191). The maximum index is 16383, inside `Int8Array(16384)`. Stored ranks are 0..12 and the sentinel is -2, so all fit in an Int8.
- The table is the same for all 4 suits, because cards are rebuilt as 'S'+rank and leadCardOf does not read the suit.
- m = 0 returns false, as before (no card in the suit means leadCards has no card there). It cannot happen in practice anyway, because the led card itself is in the mask.
- If a card's rank cannot be parsed, rankOf gives -1. That never matches a stored rank, so it returns false, the same as the old `includes`.
- endPool's mask `ld.pm | (j===0 ? LM : poolS ^ LM)` is unchanged from main (`bots.js:508`).

## Independent verification (mine)
- `node tests/leadokeq.mjs`: 2,129,920 checks, 0 diffs.
- perfsim traces, main 34bcfc8 (built from git archive) vs branch, 60 boards each:
  - seed k, cold: traces byte-identical (cmp), hash 3a95b9f6783f in both. Total 3229 -> 2965 ms, kbPerStep 724 -> 636.
  - seed w, WARM=1: traces byte-identical, hash 737f3576cd66 in both. Total 3110 -> 2943 ms, kbPerStep 682 -> 587.
  - These are single runs on a shared machine, so the CPU numbers are only indicative. They are consistent with the claimed 3-6%.
- `node build.mjs --check`: ok (min and sw.js HASH up to date). `npm test -- 2`: passes (exit 0, sim 3000 games, errors 0, long 0).

## Nits (optional, none block the merge)
- `bots.js:596`: `f: leadCards` in `ld` is now dead (endPool no longer calls `ld.f`). It could be dropped, or kept on purpose for the comment at :509.
- `bots.js:355`: `lc` is now used only as a flag (the comment at :362 still names it). It is harmless.
- `tests/leadokeq.mjs:15` shuffles with an unseeded `Math.random`. That is fine for an exhaustive equality test, but a failure would not be exactly reproducible.
