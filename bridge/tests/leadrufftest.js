const assert = require('node:assert/strict');
const { finalContract, nextSeat } = require('../js/engine.js');
const { botPlay } = require('../js/bots.js');

// Holdout deal 126920. The spade queen sets 4H double dummy, while the singleton diamond lets it make.
const hands = {
  N: ['SQ', 'SJ', 'S9', 'S7', 'S4', 'D7', 'CK', 'CJ', 'CT', 'C9', 'C8', 'C5', 'C3'],
  E: ['SA', 'ST', 'HA', 'HQ', 'H8', 'H5', 'H3', 'DA', 'DJ', 'D3', 'CQ', 'C6', 'C4'],
  S: ['SK', 'S6', 'S2', 'H7', 'H6', 'H4', 'H2', 'DK', 'D9', 'D6', 'D5', 'D2', 'CA'],
  W: ['S8', 'S5', 'S3', 'HK', 'HJ', 'HT', 'H9', 'DQ', 'DT', 'D8', 'D4', 'C7', 'C2'],
};
const calls = ['3C', 'X', 'P', '3H', 'P', '4H', 'P', 'P', 'P'];
const auction = calls.map((call, i) => ({ by: 'NESW'[i % 4], call }));
const contract = finalContract(auction);
const leader = nextSeat(contract.declarer);
const openingLead = deal => botPlay({ hands: deal, auction, contract, vul: 'EW', play: { tricks: [] } }, leader);

assert.equal(openingLead(hands), 'SQ', 'leader with a trump void');

const withTrump = {
  ...hands,
  N: hands.N.map(card => card === 'S4' ? 'H2' : card),
  S: hands.S.map(card => card === 'H2' ? 'S4' : card),
};
assert.equal(openingLead(withTrump), 'D7', 'leader with a small trump');
console.log('opening lead singleton ruff cases ok');
