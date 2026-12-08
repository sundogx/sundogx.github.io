// Run with node bridge/tests/declovertaketest.js.
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const E = require('../js/engine.js');
const D = require('../js/ddplay.js');
Object.assign(globalThis, E, D);
globalThis.DD_TRUMP = { S: 0, H: 1, D: 2, C: 3, N: 4 };
const { botPlay } = require('../js/bots.js');
const { dcJob } = require('../js/declarer.js');

const hands = {
  N: 'S7 S6 S5 S2 HQ H8 H4 DJ D9 D4 CQ C7 C2'.split(' '),
  E: 'SA SQ SJ S8 HJ H5 H3 DK D8 D5 D3 CT C9'.split(' '),
  S: 'SK ST S3 HK HT H7 DQ D7 D2 CK C6 C5 C4'.split(' '),
  W: 'S9 S4 HA H9 H6 H2 DA DT D6 CA CJ C8 C3'.split(' '),
};

function position(deal) {
  const dealer = 'E';
  const auction = 'P P 1C P 1S P 1N P 2N P 3N P P P'.split(' ').map((call, i) => ({
    by: E.SEATS[(E.SEATS.indexOf(dealer) + i) % 4], call,
  }));
  const contract = E.finalContract(auction);
  const play = { tricks: [] };
  for (const card of 'D4 D3 DQ DA S4 S5 SJ SK D7 D6 DJ DK D5 D2 DT D9 S9 S2'.split(' ')) {
    const seat = E.playTurn(play, contract);
    assert.ok(E.legalPlays(deal, play, contract, seat).includes(card), `${seat} can play ${card}`);
    E.applyPlay(play, contract, seat, card);
  }
  return { phase: 'play', local: true, dealer, vul: E.boardVul(5682), auction, contract, hands: deal, play };
}

async function main() {
  const table = position(hands);
  const seat = 'E';
  assert.equal(E.playTurn(table.play, table.contract), seat);
  assert.equal(E.tricksWon(table.play, table.contract).decl, 3);
  assert.deepEqual(E.legalPlays(hands, table.play, table.contract, seat), ['SA', 'SQ', 'S8']);

  // Dummy wins with the queen and can cash the ace next. Its diamond eight is a
  // winner, but declarer has run out of diamonds and cannot lead to it.
  const wasm = await WebAssembly.compile(readFileSync(require.resolve('../js/wasm/compiled.wasm')));
  const solve = D.ddSolver(require('../js/wasm/compiled.js'), wasm);
  const tricks = await solve(dcJob(table, seat));
  assert.deepEqual(tricks, { SA: 7, SQ: 7, S8: 5 });
  assert.equal(botPlay(table, seat), 'SQ');

  // Moving the unseen ten changes the double-dummy result with the same visible deal.
  const alternate = position({
    ...hands,
    N: hands.N.map(card => card === 'S7' ? 'ST' : card),
    S: hands.S.map(card => card === 'ST' ? 'S7' : card),
  });
  assert.deepEqual(D.ddView(alternate, seat), D.ddView(table, seat));
  assert.deepEqual(await solve(dcJob(alternate, seat)), { SA: 6, SQ: 6, S8: 6 });
  assert.equal(botPlay(alternate, seat), 'SQ');
  console.log('Dummy overtakes with the spade queen and preserves two double-dummy tricks.');
}

main().catch(error => { console.error(error); process.exitCode = 1; });
