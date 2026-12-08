// Paired double-dummy check of the singleton lead bonus when the leader is void in trumps.
// Run from bridge/: node tests/leadruffbench.js 600000 dec-singleton-holdout 4
// Only changed leads need a solve. Unchanged contracts count as zero IMP difference.
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { Worker, isMainThread, parentPort, workerData } = require('node:worker_threads');
const E = require('../js/engine.js');
const { robotBoard } = require('./lib/deal.js');

async function run({ boards, seed, workers, slot }) {
  const L = require('../js/leads.js');
  const D = require('../js/ddplay.js');
  const create = require('../js/wasm/compiled.js');
  const wasm = await WebAssembly.compile(readFileSync(require.resolve('../js/wasm/compiled.wasm')));
  const solve = D.ddSolver(create, wasm);
  const total = { contracts: 0, eligible: 0, changed: 0, wins: 0, losses: 0, imps: 0, square: 0, netSets: 0 };
  for (let i = slot; i < boards; i += workers) {
    const { hands, auction, contract, vul } = robotBoard(E.seededRand(seed + ':' + i), i + 1);
    if (!contract) continue;
    total.contracts++;
    if (contract.strain === 'N') continue;
    const leader = E.nextSeat(contract.declarer), hand = hands[leader], len = E.suitLengths(hand);
    if (len[contract.strain] || !Object.values(len).includes(1)) continue;
    total.eligible++;
    const after = L.botLead(hand, auction, contract, leader, vul);
    globalThis.BOT_OFF = ['lruffvoid'];
    const before = L.botLead(hand, auction, contract, leader, vul);
    globalThis.BOT_OFF = undefined;
    if (before === after) continue;
    total.changed++;
    const view = D.ddView({ hands, auction, contract, vul, play: { tricks: [] } }, leader);
    const value = await solve(D.ddJob(view, hands));
    assert.ok(Number.isInteger(value[before]) && Number.isInteger(value[after]), `DDS did not score board ${i + 1}`);
    const score = c => E.scoreContract(contract, 13 - value[c], vul);
    const imps = E.toImps(score(before) - score(after));
    total.imps += imps;
    total.square += imps * imps;
    if (imps > 0) total.wins++;
    if (imps < 0) total.losses++;
    const sets = c => value[c] >= 8 - contract.level ? 1 : 0;
    total.netSets += sets(after) - sets(before);
  }
  return total;
}

async function main() {
  const [boardArg = '600000', seed = 'dec-singleton-holdout', workerArg = '4'] = process.argv.slice(2);
  const boards = Number(boardArg), workers = Math.min(boards, Number(workerArg));
  assert.ok(Number.isSafeInteger(boards) && boards > 0 && Number.isSafeInteger(workers) && workers > 0,
    'Usage: node tests/leadruffbench.js [boards] [seed] [workers]');
  const totals = await Promise.all(Array.from({ length: workers }, (_, slot) => new Promise((resolve, reject) => {
    const worker = new Worker(__filename, { workerData: { boards, seed, workers, slot } });
    worker.once('message', resolve);
    worker.once('error', reject);
    worker.once('exit', code => { if (code) reject(new Error(`Worker exited with code ${code}`)); });
  })));
  const total = Object.fromEntries(Object.keys(totals[0]).map(key => [key, totals.reduce((sum, row) => sum + row[key], 0)]));
  const interval = n => {
    if (n < 2) return null;
    const mean = total.imps / n;
    const se = Math.sqrt(Math.max(0, total.square - n * mean * mean) / (n * (n - 1)));
    return { impsPerBoard: mean, ci95: [mean - 1.96 * se, mean + 1.96 * se] };
  };
  console.log(JSON.stringify({ seed, boards, ...total,
    perContract: interval(total.contracts), perEligible: interval(total.eligible) }, null, 2));
}

const work = isMainThread ? main() : run(workerData).then(total => parentPort.postMessage(total));
work.catch(error => { console.error(error); process.exitCode = 1; });
