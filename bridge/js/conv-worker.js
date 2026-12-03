// Web Worker: Convention practice's deal search (js/conventions.js Conv.find: the robots bid random deals until N-S use
// the convention) off the page's main thread. /* feature: convworker29 */
// Message { k, id, dealer, vul, unc, ms, seed } -> { k, r: { hands, auction, at, tries, unc } or null } or { k, error }.
// ms: the search's time limit (Conv.MS on the page); seed: a seededRand string for repeatable deals (tests), else Math.random.
// It runs the page's own minified copies (build.mjs), so a seed gives the same deal and auction as Conv.find on the page.
importScripts('min/engine.js', 'min/bidding.js', 'min/conventions.js');
self.onmessage = e => {
  const { k, id, dealer, vul, unc, ms, seed } = e.data;
  try { self.postMessage({ k, r: Conv.find(id, dealer, vul, { unc, ms, rand: seed ? seededRand(seed) : undefined }) }); } catch (err) { self.postMessage({ k, error: String(err && err.message || err) }); }
};
