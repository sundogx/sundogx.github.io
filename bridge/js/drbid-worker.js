// Web Worker: the "Your mistakes" bidding check (js/drills.js drBidExtract) off the page's main thread, so one slow
// board (the robots bid on twice for each call of yours unlike theirs) doesn't freeze the screen. /* feature: perf11 */
// Message { k, r: { id, seat, date, h: { auction, hands, dealer, vul } }, dd } -> { k, items } or { k, error }.
// It runs the page's own minified copies (build.mjs), so the problems found are the same as on the main thread.
importScripts('min/engine.js', 'min/bidding.js', 'min/drills.js');
self.onmessage = e => {
  const { k, r, dd } = e.data;
  try { self.postMessage({ k, items: drBidExtract(r, dd) }); } catch (err) { self.postMessage({ k, error: String(err && err.message || err) }); }
};
