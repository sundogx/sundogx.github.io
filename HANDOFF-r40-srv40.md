# r40-srv40: Worker and Durable Object performance

Result: measured all four items. All four are at or near their floor. No server or protocol change was made. Added
`bridge/tests/r40-wire.mjs` (state-message bytes as JSON and on the wire).

Measurements (wrangler dev, online.test + one robot board; temporary counters, not committed):
- **Message size.** A state message is 1.6-1.9 KB of JSON (max ~3-5 KB late in a board). Most of it is `t.play` and
  `t.auction`. But the WebSocket uses permessage-deflate with context takeover. It is negotiated locally and on the live
  Worker (`curl --http1.1` handshake: `permessage-deflate; client_max_window_bits=15`). On the wire a message is
  **~70 B on average** (max ~240 B, first ~360 B). Repeated fields already compress like a diff, so a diff protocol
  or dropped fields would save almost nothing.
- **Storage writes per board** (robot board, human South): 59 `t` puts (one per move, ~1.5 KB, one row each). One
  `h` chunk per board, and `c` only when a chat line is added. 44 alarms, about one per robot move, each with one
  `setAlarm`. There is no write to merge or skip without losing a move after a restart.
- **CPU per alarm:** p50 1 ms, p95 4-5 ms, max 8 ms (16 ms once under load 47). Broadcast is ≤1 ms.
- **Startup:** about 94% of it is the robots' warm-up (warm.js), not the bundle. In Node, single-threaded, with the
  same minified bundle: loading and compiling the whole 241 KB costs ~11 ms of CPU; with the warm-up it is ~190 ms.
  Each top-level function in the bundle is reachable from the exports the server uses (esbuild already removes
  the rest), so taking client-only code out would save a few ms at most. The lever is the warm-up size, a trade
  against the first robot moves' CPU (see the warm.js notes, rounds 23/30/32). `wrangler check startup` was too noisy
  on this shared machine (load ~47) to use.

Open finding (not changed: the history is used in ~20 places, so making it lazy is not a quick change):
- Each wake from hibernation runs the constructor again and reads the whole history (`h:0..10`; for a match, also
  `o:*`). Synthetic 100 boards (245 KB JSON) take ~2.6-3 ms to deserialize. Real records are smaller (h chunk writes
  average ~0.5-1 KB a board), so it is about ≤1 ms per wake for a 100-board table. If long human tables show high
  first-event CPU, load the history lazily: broadcast needs only its length and last board unless it changed.

Verified: online.test passed (with the counters in, which only wrap calls). online-multi and `npm test -- 2` passed.
No server code changed, so online-stab was not run again.
