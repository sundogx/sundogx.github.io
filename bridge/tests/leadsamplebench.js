// Opt-in from bridge/: node tests/leadsamplebench.js 350000 lead-void-dec08-c 4 40
// Compare the current sampled lead with a prior that removes the singleton bonus for a trump-void leader.
// Each pair uses the same 48 auction-conditioned DDS results, in four seeded batches of 12.
// The holdout scores the selected leads on the true deal with double-dummy play.
// `changed` counts sampled boards. Boards counted in `equalDDS` contribute zero score difference.
// There is no browser time budget or heuristic continuation.
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { Worker, isMainThread, parentPort, workerData } = require('node:worker_threads');
const E = require('../js/engine.js');
const { shown } = require('../js/bidding.js');
const L = require('../js/leads.js');
const D = require('../js/ddplay.js');
const { robotAuction } = require('./lib/deal.js');

Object.assign(globalThis, { shown, leadView: L.leadView });
const noSingleton = L.LEAD_W.S.map((weight, i) => L.LEAD_FEATURES[i] === 'single' ? 0 : weight);
const totals = () => ({
  eligible: 0, equalDDS: 0, sampled: 0, changed: 0, wins: 0, losses: 0,
  imps: 0, squaredImps: 0, tricks: 0, netSets: 0,
});

async function solver() {
  const wasm = await WebAssembly.compile(readFileSync(require.resolve('../js/wasm/compiled.wasm')));
  return D.ddSolver(require('../js/wasm/compiled.js'), wasm);
}

function leadPosition(table, seat) {
  const view = D.ddView(table, seat), hand = view.known[seat];
  const cards = L.leadCards(hand, view.contract.strain);
  const prior = L.leadPrior(hand, table.auction, table.contract, seat, noSingleton, table.vul);
  return { view, cards, alternative: { ...view, prior } };
}

async function pairedLead({ view, cards, alternative }, solve, seed, board) {
  const samples = [];
  for (let batch = 0; batch < 4; batch++) {
    const rand = E.seededRand(`sampled-lead-layouts:${seed}:${board}:${batch}`);
    samples.push(...await L.leadSample(view, solve, { k: 12, minK: 2, rand }));
  }
  assert.ok(samples.length === 48 && samples.every(r => r && cards.every(c => Number.isInteger(r[c]))),
    'incomplete sampled DDS results for ' + seed + ':' + board);
  return [L.leadPick(view, cards, samples).card, L.leadPick(alternative, cards, samples).card];
}

async function exactLeads(table, { view, cards }, solve, label) {
  const exact = await solve(D.ddJob(view, table.hands));
  assert.ok(exact && cards.every(c => Number.isInteger(exact[c])), 'incomplete true-deal DDS results for ' + label);
  return Object.fromEntries(cards.map(card => [card, exact[card]]));
}

function scorePair(table, exact, before, after, total) {
  const { contract, vul } = table;
  const score = card => E.scoreContract(contract, 13 - exact[card], vul);
  const set = card => Number(exact[card] >= 8 - contract.level);
  const imps = E.toImps(score(before) - score(after));
  total.changed += Number(before !== after);
  total.wins += Number(imps > 0);
  total.losses += Number(imps < 0);
  total.imps += imps;
  total.squaredImps += imps * imps;
  total.tricks += exact[after] - exact[before];
  total.netSets += set(after) - set(before);
}

async function audit(batches) {
  // Same deal as leadrufftest.js, with the original auction fixed independently of the current bidding rules.
  const hands = E.deal(E.seededRand('dec-singleton-holdout:126920'));
  const auction = '3C X P 3H P 4H P P P'.split(' ').map((call, i) => ({ by: E.SEATS[i % 4], call }));
  const table = { hands, auction, contract: E.finalContract(auction), vul: 'EW', play: { tricks: [] } };
  const position = leadPosition(table, E.nextSeat(table.contract.declarer)), solve = await solver();
  const exact = await exactLeads(table, position, solve, 'audit');
  const transitions = {};
  assert.equal(exact.SQ, 4);
  assert.equal(exact.D7, 3);
  for (let i = 0; i < batches; i++) {
    const pair = (await pairedLead(position, solve, 'fixture', i)).join(' -> ');
    transitions[pair] = (transitions[pair] || 0) + 1;
  }
  return { cohort: 'audit', batches, trueDefenderTricks: exact, transitions };
}

function hasVoidAndSingleton(hand) {
  const lengths = Object.values(E.suitLengths(hand));
  return lengths.includes(0) && lengths.includes(1);
}

async function holdout({ boards, seed, workers, slot }) {
  const solve = await solver(), total = totals();
  for (let n = slot + 1; n <= boards; n += workers) {
    const hands = E.deal(E.seededRand(seed + ':' + n));
    // Skip impossible matches before bidding. Keep the original holdout's board and seed numbering.
    if (!Object.values(hands).some(hasVoidAndSingleton)) continue;
    const vul = E.boardVul(n), auction = robotAuction(hands, E.boardDealer(n), vul);
    const contract = E.finalContract(auction);
    if (auction.long || !contract || contract.strain === 'N') continue;
    const seat = E.nextSeat(contract.declarer), lengths = E.suitLengths(hands[seat]);
    if (lengths[contract.strain] || !Object.values(lengths).includes(1)) continue;
    const table = { hands, auction, contract, vul, play: { tricks: [] } };
    const position = leadPosition(table, seat);
    if (!D.ddWorthIt(position.view)) continue;
    total.eligible++;
    const exact = await exactLeads(table, position, solve, n);
    // When all conventional leads tie on the actual deal, every paired score difference is zero.
    if (new Set(Object.values(exact)).size === 1) {
      total.equalDDS++;
      continue;
    }
    total.sampled++;
    const [before, after] = await pairedLead(position, solve, seed, n);
    scorePair(table, exact, before, after, total);
  }
  return total;
}

async function main() {
  const [boardArg = '350000', seed = 'lead-void-dec08-c', workerArg = '4', auditArg = '40'] = process.argv.slice(2);
  const [boards, requestedWorkers, auditBatches] = [boardArg, workerArg, auditArg].map(Number);
  assert.ok([boards, requestedWorkers, auditBatches].every(n => Number.isSafeInteger(n) && n > 0),
    'Usage: node tests/leadsamplebench.js [boards] [seed] [workers] [audit-batches]');
  console.log(JSON.stringify(await audit(auditBatches)));
  const workers = Math.min(boards, requestedWorkers);
  const rows = await Promise.all(Array.from({ length: workers }, (_, slot) => new Promise((resolve, reject) => {
    const worker = new Worker(__filename, { workerData: { boards, seed, workers, slot } });
    worker.once('message', resolve);
    worker.once('error', reject);
    worker.once('exit', code => { if (code) reject(new Error('Worker exited with code ' + code)); });
  })));
  const total = totals();
  for (const row of rows) for (const key of Object.keys(total)) total[key] += row[key];
  const { squaredImps, ...result } = total, n = result.eligible;
  const impsPerEligible = n ? result.imps / n : null;
  const se = n > 1 ? Math.sqrt(Math.max(0, squaredImps - n * impsPerEligible ** 2) / (n * (n - 1))) : null;
  const ci95Approx = se === null ? null : [impsPerEligible - 1.96 * se, impsPerEligible + 1.96 * se];
  console.log(JSON.stringify({ cohort: 'holdout', seed, boards, layoutsPerPair: 48, ...result, impsPerEligible, ci95Approx }));
}

const work = isMainThread ? main() : holdout(workerData).then(total => parentPort.postMessage(total));
work.catch(error => { console.error(error); process.exitCode = 1; });
