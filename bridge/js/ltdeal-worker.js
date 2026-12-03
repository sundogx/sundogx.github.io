// Web Worker: Lead practice's deals (js/leadtrainer.js ltSearch: the robots bid random deals until East declares a
// contract of the kind wanted) off the page's main thread. /* feature: perf12 */
// Message { k, kind } -> { k, d: { board, dealer, vul, hands, auction, contract, descs } }.
// It runs the page's own minified copies (build.mjs), so the deals and auctions are made exactly as on the main thread.
// descs: each call explained (leadtrainer.js ltCallDescs, the same as js/render.js callDescriptions works out); the page
// puts them in callDescriptions' cache. tests/ltdeal.pw.mjs checks they match.
importScripts('min/engine.js', 'min/bidding.js', 'min/leadtrainer.js');
self.onmessage = e => {
  const { k, kind } = e.data, d = ltSearch(kind, Date.now(), Infinity);
  d.descs = ltCallDescs(d.auction, d.vul);
  self.postMessage({ k, d });
};
