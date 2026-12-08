// Find a robot bidding example off the UI thread, using the page's exact bidding rules.
importScripts('min/engine.js', 'min/bidding.js', 'min/card.js');
self.onmessage = e => {
  let result = null;
  try { result = syscardExample(e.data); } catch (err) { }
  self.postMessage(result);
};
