// Opt-in from bridge/: node tests/ddruffbench.js 300000 sampler-ruff-holdout-b 8
// Pair single decisions on the same weighted DDS samples. The holdout uses robot auctions and
// heuristic play prefixes. True-deal DDS scores each choice with both sides playing double dummy.
// Five sampler seeds per holdout position share the same deal. No browser budgets or cache.
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { Worker, isMainThread, parentPort, workerData } = require('node:worker_threads');
const E = require('../js/engine.js');
const { botCall, botPlay, shown } = require('../js/bots.js');
const D = require('../js/ddplay.js');
const { robotBoard } = require('./lib/deal.js');
const createDDS = require('../js/wasm/compiled.js');
globalThis.shown = shown;

const sampler = { k: 24, minK: 8, pool: 96, weigh: 1, wOpp: 0.8, wPart: 0.8, relax: 0.05, stop: 1 };
const totals = () => ({
  positions: 0, pairs: 0, changed: 0, wins: 0, losses: 0, winningPositions: 0, losingPositions: 0,
  tricks: 0, imps: 0, baselineSets: 0, guardedSets: 0,
});

// Defender in third hand, one trick short of setting. A low ruff can win now but lose to
// fourth-hand dummy. Require the cheapest ruff above dummy to be a master on visible cards.
function masterRuffs({ hands, play, contract }, seat, defenseWon) {
  const { strain: trump, declarer, level } = contract;
  const trick = E.currentTrick(play), dummy = E.partnerOf(declarer);
  if (trump === 'N' || trick?.cards.length !== 2 || E.nextSeat(seat) !== dummy || defenseWon !== 7 - level) return [];

  const [lead, second] = trick.cards.map(p => p.card);
  const led = E.suitOf(lead);
  if (led === trump) return [];
  const mine = E.remainingHand(hands, play, seat), exposed = E.remainingHand(hands, play, dummy);
  if (mine.some(c => E.suitOf(c) === led) || exposed.some(c => E.suitOf(c) === led)) return [];
  const trumps = mine.filter(c => E.suitOf(c) === trump).sort((a, b) => E.rankOf(a) - E.rankOf(b));
  const dummyTop = Math.max(-1, ...exposed.filter(c => E.suitOf(c) === trump).map(E.rankOf));
  const current = E.suitOf(second) === trump ? E.rankOf(second) : -1;
  if (!trumps.some(c => current < E.rankOf(c) && E.rankOf(c) < dummyTop)) return [];

  const safe = trumps.filter(c => E.rankOf(c) > dummyTop);
  if (!safe.length) return [];
  const accounted = new Set([...mine, ...E.playedCards(play)]);
  return [...E.RANKS.slice(E.rankOf(safe[0]) + 1)].every(r => accounted.has(trump + r)) ? safe : [];
}

async function solvers() {
  const wasm = await WebAssembly.compile(readFileSync(require.resolve('../js/wasm/compiled.wasm')));
  return { sample: D.ddSolver(createDDS, wasm), exact: D.ddSolver(createDDS, wasm) };
}

async function compare(table, seat, safe, defenseWon, prefix, rounds, solve, total, cards) {
  const { hands, play, contract, vul } = table;
  const view = D.ddView(table, seat), prefer = botPlay(table, seat);
  const actual = Object.fromEntries(E.SEATS.map(s => [s, E.remainingHand(hands, play, s)]));
  const exact = await solve.exact(D.ddJob(view, actual));
  const winsBefore = total.wins, lossesBefore = total.losses;
  total.positions++;
  for (let i = 0; i < rounds; i++) {
    const opts = { ...sampler, prefer, rand: E.seededRand(prefix + i) };
    const { deals, weights } = D.ddDeals(view, opts);
    const results = await D.ddSolveDeals(view, deals, solve.sample, opts);
    const choice = D.ddDecide(view, results, weights, opts);
    assert.ok(choice, 'insufficient samples for ' + prefix + i);
    const before = choice.card;
    // Keep an already safe choice. Otherwise cash the cheapest master, regardless of sampled score.
    const after = safe.includes(before) ? before : safe[0];
    assert.ok(Number.isInteger(exact[before]) && Number.isInteger(exact[after]), 'missing DDS result for ' + prefix + i);
    const score = card => E.scoreContract(contract, 13 - defenseWon - exact[card], vul);
    const delta = exact[after] - exact[before];
    total.pairs++;
    total.changed += Number(before !== after);
    total.wins += Number(delta > 0);
    total.losses += Number(delta < 0);
    total.tricks += delta;
    total.imps += E.toImps(score(before) - score(after));
    total.baselineSets += Number(defenseWon + exact[before] >= 8 - contract.level);
    total.guardedSets += Number(defenseWon + exact[after] >= 8 - contract.level);
    if (cards) {
      const transition = before + ' -> ' + after;
      cards[transition] = (cards[transition] || 0) + 1;
    }
  }
  total.winningPositions += Number(total.wins > winsBefore);
  total.losingPositions += Number(total.losses > lossesBefore);
}

async function audit() {
  const hands = E.deal(E.seededRand('defender-third-ruff:1896'));
  const auction = '1S P 1N P 2S P P X P 3H X P P P'.split(' ').map((call, i) => ({ by: E.SEATS[i % 4], call }));
  const contract = E.finalContract(auction), play = { tricks: [] };
  for (const card of 'S4 ST SA S5 S2 S7 H2 SQ DA D5 D2 D4 D3 D9 H4 DT S3 SK'.split(' ')) {
    const seat = E.playTurn(play, contract);
    assert.ok(E.legalPlays(hands, play, contract, seat).includes(card), seat + ' cannot play ' + card);
    E.applyPlay(play, contract, seat, card);
  }
  const table = { hands, auction, contract, play, vul: 'EW' };
  const seat = E.playTurn(play, contract), { def } = E.tricksWon(play, contract);
  const safe = masterRuffs(table, seat, def), total = totals(), cards = {};
  assert.deepEqual(safe, ['HA']);
  await compare(table, seat, safe, def, 'integration-fixed-sampled-fixture:', 40, await solvers(), total, cards);
  console.log(JSON.stringify({ cohort: 'audit', ...total, cards }));
}

async function holdout({ boards, seed, workers, slot }) {
  const solve = await solvers(), total = totals();
  for (let g = slot; g < boards; g += workers) {
    const board = robotBoard(E.seededRand(seed + ':' + g), g + 1, { botCall });
    const { contract } = board;
    if (!contract || board.auction.long || contract.strain === 'N') continue;
    const play = { tricks: [] }, table = { ...board, play };
    let def = 0;
    for (let i = 0; i < 52 && def <= 7 - contract.level; i++) {
      const seat = E.playTurn(play, contract);
      if (i % 4 === 2 && def === 7 - contract.level) {
        const safe = masterRuffs(table, seat, def);
        if (safe.length) await compare(table, seat, safe, def, `${seed}:sampler:${g}:${i}:`, 5, solve, total);
      }
      const winner = E.applyPlay(play, contract, seat, botPlay(table, seat));
      if (winner && !E.sameSide(winner, contract.declarer)) def++;
    }
  }
  return total;
}

async function main() {
  const [boardArg = '300000', seed = 'sampler-ruff-holdout-b', workerArg = '8'] = process.argv.slice(2);
  const boards = Number(boardArg), workers = Math.min(boards, Number(workerArg));
  assert.ok(Number.isSafeInteger(boards) && boards > 0 && Number.isSafeInteger(workers) && workers > 0,
    'Usage: node tests/ddruffbench.js [boards] [seed] [workers]');
  await audit();
  const rows = await Promise.all(Array.from({ length: workers }, (_, slot) => new Promise((resolve, reject) => {
    const worker = new Worker(__filename, { workerData: { boards, seed, workers, slot } });
    worker.once('message', resolve);
    worker.once('error', reject);
    worker.once('exit', code => { if (code) reject(new Error('Worker exited with code ' + code)); });
  })));
  const total = totals();
  for (const row of rows) for (const key of Object.keys(total)) total[key] += row[key];
  console.log(JSON.stringify({ cohort: 'holdout', seed, boards, ...total }));
}

const work = isMainThread ? main() : holdout(workerData).then(total => parentPort.postMessage(total));
work.catch(error => { console.error(error); process.exitCode = 1; });
