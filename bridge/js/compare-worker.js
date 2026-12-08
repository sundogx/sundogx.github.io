// Run the ordinary robot-table result off the page's main thread.
importScripts('min/engine.js', 'min/bidding.js', 'min/leads.js', 'min/bots.js');

self.onmessage = ({ data: { hands, dealer, vul } }) => {
  const { auction, contract, declTricks, scoreNS } = simulateBoard(hands, dealer, vul);
  self.postMessage({ auction, contract, declTricks, scoreNS });
};
