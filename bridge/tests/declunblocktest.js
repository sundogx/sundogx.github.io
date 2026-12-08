// Run with node bridge/tests/declunblocktest.js.
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const E = require('../js/engine.js');
const D = require('../js/ddplay.js');
Object.assign(globalThis, E, D);
globalThis.DD_TRUMP = { S: 0, H: 1, D: 2, C: 3, N: 4 };
const { botPlay } = require('../js/bots.js');
const { dcJob } = require('../js/declarer.js');

async function main() {
  const auction = [
    { by: 'S', call: '1N' }, { by: 'W', call: 'P' }, { by: 'N', call: 'P' }, { by: 'E', call: 'P' },
  ];
  const contract = E.finalContract(auction);
  const hands = {
    N: 'H3 D4 SA H5 SK CA CQ CJ CT C9 S8 H8 D5'.split(' '),
    E: 'HA D2 S3 H6 S6 C3 C5 C7 SQ HQ DQ D9 DT'.split(' '),
    S: 'H4 D3 S4 H7 S7 CK C2 S9 ST H9 HT D6 D7'.split(' '),
    W: 'H2 DA S2 HK S5 C4 C6 C8 SJ HJ DK DJ D8'.split(' '),
  };
  const play = { tricks: [] };
  const table = { phase: 'play', local: true, dealer: 'S', vul: 'None', auction, contract, hands, play };
  for (const card of 'H2 H3 HA H4 D2 D3 DA D4 S2 SA S3 S4 H5 H6 H7 HK S5 SK S6 S7 CA C3'.split(' ')) {
    const seat = E.playTurn(play, contract);
    assert.ok(E.legalPlays(hands, play, contract, seat).includes(card), `${seat} can play ${card}`);
    E.applyPlay(play, contract, seat, card);
  }
  assert.equal(E.playTurn(play, contract), 'S');
  assert.equal(E.tricksWon(play, contract).decl, 2);

  // South must drop the king under dummy's ace to leave dummy on lead for four more club winners.
  const wasm = await WebAssembly.compile(readFileSync(require.resolve('../js/wasm/compiled.wasm')));
  const solve = D.ddSolver(require('../js/wasm/compiled.js'), wasm);
  const tricks = await solve(dcJob(table, 'S'));
  assert.equal(tricks.CK, 5);
  assert.equal(tricks.C2, 3);
  assert.equal(botPlay(table, 'S'), 'CK');
  console.log('Declarer unblocks the club king and preserves two double-dummy tricks.');
}

main().catch(error => { console.error(error); process.exitCode = 1; });
