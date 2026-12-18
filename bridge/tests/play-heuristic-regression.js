// Run with node tests/play-heuristic-regression.js from bridge/.
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const E = require('../js/engine.js');
const D = require('../js/ddplay.js');
const { botPlay } = require('../js/bots.js');

function position(hands, dealer, calls, vul, history) {
  const auction = calls.split(' ').map((call, i) => ({
    by: E.SEATS[(E.SEATS.indexOf(dealer) + i) % 4], call,
  }));
  const contract = E.finalContract(auction);
  const play = { tricks: [] };
  for (const card of history.split(' ')) {
    const seat = E.playTurn(play, contract);
    assert.ok(E.legalPlays(hands, play, contract, seat).includes(card), `${seat} can play ${card}`);
    E.applyPlay(play, contract, seat, card);
  }
  return { hands, auction, contract, vul, play };
}

async function main() {
  const hands = {
    N: 'SA S9 S8 H9 H8 H6 H5 H4 DA DJ DT D3 CT'.split(' '),
    E: 'SJ S7 S6 S5 S2 HA HQ H7 H2 CQ C9 C7 C2'.split(' '),
    S: 'SK SQ ST S4 HK DQ D8 D4 D2 CA C6 C5 C4'.split(' '),
    W: 'S3 HJ HT H3 DK D9 D7 D6 D5 CK CJ C8 C3'.split(' '),
  };
  const deal = h => position(h, 'W', 'P P P 1D P 1H P 1S P 2D P 2S P 4S P P P', 'None',
    'HJ H8 HA HK HQ S4 H3 H4 CA C3 CT C2 C6 C8 S8 C7 H5 H2 ST HT C5 CJ S9 C9 H9 H7 C4 S3 D5 DT S2 D2 CQ');

  const wasm = await WebAssembly.compile(readFileSync(require.resolve('../js/wasm/compiled.wasm')));
  const solve = D.ddSolver(require('../js/wasm/compiled.js'), wasm);
  const scores = t => {
    const seat = E.playTurn(t.play, t.contract);
    const remaining = Object.fromEntries(E.SEATS.map(who => [who, E.remainingHand(t.hands, t.play, who)]));
    return solve(D.ddJob(D.ddView(t, seat), remaining));
  };

  // Dummy can ruff the club with its singleton ace, so South can discard a diamond.
  const spades = deal(hands);
  assert.equal(E.playTurn(spades.play, spades.contract), 'S');
  assert.equal(botPlay(spades, 'S'), 'D4');
  assert.deepEqual(await scores(spades), { SK: 2, SQ: 2, DQ: 3, D8: 3, D4: 3 });

  // Move unplayed cards so West can ruff with the queen, above dummy's jack.
  // South's king is the cheapest trump that wins this trick.
  const unsafe = deal({
    N: hands.N.map(card => card === 'SA' ? 'SJ' : card),
    E: E.sortHand(hands.E.map(card => card === 'SJ' ? 'CK' : card)),
    S: E.sortHand(hands.S.map(card => card === 'SQ' ? 'SA' : card)),
    W: E.sortHand(hands.W.map(card => card === 'CK' ? 'SQ' : card)),
  });
  assert.equal(botPlay(unsafe, 'S'), 'SK');
  E.applyPlay(unsafe.play, unsafe.contract, 'S', 'D4');
  assert.ok(E.legalPlays(unsafe.hands, unsafe.play, unsafe.contract, 'W').includes('SQ'));
  E.applyPlay(unsafe.play, unsafe.contract, 'W', 'SQ');
  assert.equal(E.applyPlay(unsafe.play, unsafe.contract, 'N', 'SJ'), 'W');

  // Both of dummy's remaining hearts outrank the defenders' hearts. Let dummy ruff a diamond.
  const hearts = position({
    N: 'SQ S6 S4 HK H5 H3 DK CA CQ C9 C7 C3 C2'.split(' '),
    E: 'SK SJ S9 S5 H9 H8 H6 D9 D8 D6 CT C8 C4'.split(' '),
    S: 'SA ST S8 HA DA DQ DT D5 D3 D2 CK CJ C5'.split(' '),
    W: 'S7 S3 S2 HQ HJ HT H7 H4 H2 DJ D7 D4 C6'.split(' '),
  }, 'E', 'P 1D 2H P 3H P P P', 'NS',
  'DK D8 DT D4 CA C4 C5 C6 C2 C8 CK H2 HQ HK H6 HA DA D7 C3 D6 DQ DJ C7 D9 D5');
  assert.equal(E.playTurn(hearts.play, hearts.contract), 'W');
  assert.equal(botPlay(hearts, 'W'), 'S2');
  assert.deepEqual(await scores(hearts), { S7: 6, S3: 6, S2: 6, HJ: 5, HT: 5, H7: 5, H4: 5 });

  // On the fifth trick in 2S, North can ruff with SQ above dummy's ST and S8.
  // Declarer can still draw SQ with SA or SK if North ruffs low and loses the lead.
  const ruffHands = E.deal(E.seededRand('cardplay-dec08-dev:1419'));
  const thirdHandRuff = h => position(h, 'W', '2S P P P', 'NS',
    'H8 H4 HT H3 HA H5 H2 H9 C8 C2 CA C5 CQ CK S4 C3 HK S2');
  const overruff = thirdHandRuff(ruffHands);
  assert.equal(E.playTurn(overruff.play, overruff.contract), 'N');
  assert.equal(botPlay(overruff, 'N'), 'SQ');
  assert.equal(botPlay({ ...overruff, phase: 'play' }, 'N'), 'SQ');
  const ruffValues = await scores(overruff);
  assert.equal(ruffValues.SQ, 2);
  assert.equal(ruffValues.S3, 0);

  // Move dummy's trumps to declarer. North can now win the same trick with S3.
  const noOverruff = thirdHandRuff({
    ...ruffHands,
    E: E.sortHand(ruffHands.E.map(card => ({ ST: 'DT', S8: 'D9' })[card] || card)),
    W: E.sortHand(ruffHands.W.map(card => ({ DT: 'ST', D9: 'S8' })[card] || card)),
  });
  assert.equal(botPlay(noOverruff, 'N'), 'S3');
  console.log('Cardplay regressions passed for short-hand ruffs and ruffing above dummy.');
}

main().catch(error => { console.error(error); process.exitCode = 1; });
