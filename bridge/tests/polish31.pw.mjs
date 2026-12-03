// Round 31 polish (polish31) in real Chrome.
//   NODE_PATH=<dir with node_modules/playwright-core> node tests/polish31.pw.mjs
// 1. A shared deal's hand record (share.js showSharedDeal: a #deal= link, an imported PBN) has "Play it out in the
//    solver" under its analysis, as the table's and History's records (solver.js said so; it had none).
// 2. The Solver's per-card solves on the deal where each hand holds one whole suit: DDS throws there, so every position
//    said "The solver isn't available in this browser". Those positions (each hand one suit, no suit in two hands) are
//    worked out directly: every card gets its number, and Best card plays to the end.
import { chromium, serve, checks, sleep } from './lib/pw.mjs';
const srv = await serve(); const b = await chromium.launch({ channel: 'chrome', headless: !process.env.HEADED });
const { check, done } = checks();
const R = 'AKQJT98765432'.split('');
const FOUR = { N: R.map(r => 'S' + r), E: R.map(r => 'H' + r), S: R.map(r => 'D' + r), W: R.map(r => 'C' + r) };
try {
  const page = await b.newPage({ viewport: { width: 390, height: 844 } }); const errs = [];
  page.on('pageerror', e => errs.push(String(e)));
  await page.goto(srv.base, { waitUntil: 'load' });
  await page.waitForFunction(() => typeof startSolver === 'function', null, { timeout: 10000 });
  // 1. shared deal
  await page.evaluate(() => {
    const hands = deal(seededRand('polish31-share')), c = { level: 4, strain: 'S', declarer: 'S', doubled: 0 }, play = { tricks: [] };
    for (let i = 0; i < 8; i++) { const s = playTurn(play, c); applyPlay(play, c, s, legalPlays(hands, play, c, s)[0]); }
    showSharedDeal(buildDeal({ board: 7, dealer: 'S', vul: 'NS', hands, calls: ['4S', 'P', 'P', 'P'], plays: play.tricks.flatMap(t => t.cards.map(x => x.card)) }));
  });
  await sleep(200);
  check(await page.evaluate(() => !!document.querySelector('#modalRoot #ddBox + p [data-svrec]')), 'a shared deal\'s record has "Play it out in the solver"');
  // and Image (js/picture.js), which draws the shared board
  const pic = await page.evaluate(async () => { const b = document.querySelector('#modalRoot #shPbn + [data-pic]'); if (!b) return null; b.click(); await new Promise(r => setTimeout(r, 400)); const i = document.getElementById('picImg'); return { board: b.picH && b.picH.board, img: !!i, alt: i && i.alt }; });
  check(pic && pic.board === 7 && pic.img && /board 7/i.test(pic.alt), `a shared deal's record has Image, drawing board 7 (${JSON.stringify(pic)})`);
  await page.evaluate(() => { const b = document.querySelector('#modalRoot [data-svrec]'); if (b) b.click(); });
  const sv = await page.waitForFunction(() => SV.phase === 'play' && !document.querySelector('#modalRoot .modal'), null, { timeout: 5000 }).then(() => true, () => false);
  check(sv && await page.evaluate(() => SV.contract.level === 4 && SV.contract.strain === 'S' && SV.contract.declarer === 'S' && SV.vul === 'NS' && SV.redo.length === 8), 'it opens the shared board in the solver with its contract and play');
  if (sv) await page.evaluate(() => svLeave()); else await page.evaluate(() => closeModal());

  // 2. four whole suits in the Solver
  const res = async () => page.evaluate(() => ({ nums: [...document.querySelectorAll('#solver .sv-cards small')].map(x => x.firstChild.textContent), note: (document.querySelector('#solver .sv-move .note') || {}).textContent || '' }));
  for (const [decl, st, want] of [['N', 'S', 13], ['E', 'S', 0], ['S', 'N', 0], ['W', 'C', 13]]) {
    await page.evaluate(([h, d, s]) => { startSolver({ hands: h, dealer: 'N', vul: 'None' }); svStartPlay({ declarer: d, strain: s }); }, [FOUR, decl, st]);
    await page.waitForFunction(() => ![...document.querySelectorAll('#solver .sv-cards small')].some(x => x.firstChild.textContent === '·') || /isn't available/.test(document.getElementById('solver').textContent), null, { timeout: 15000 }).catch(() => { });
    const r = await res();
    check(r.nums.length && r.nums.every(n => +n === want) && !/isn't available/.test(r.note), `four whole suits, ${decl} declares ${st}: every opening lead shows ${want} (${r.nums.slice(0, 3).join(',')}… "${r.note}")`);
  }
  // Best card to the end: declarer takes exactly the table's tricks (W declares clubs: 13)
  for (let i = 0; i < 52; i++) {
    await page.waitForFunction(() => !svMover() || SV.res.has(svKey(SV.hands, SV.contract, SV.play)) || SV.failed, null, { timeout: 10000 }).catch(() => { });
    if (await page.evaluate(() => { if (!svMover()) return true; svBestCard(); return false; })) break;
  }
  const end = await page.evaluate(() => ({ n: completedTricks(SV.play).length, d: tricksWon(SV.play, SV.contract).decl, failed: !!SV.failed }));
  check(end.n === 13 && end.d === 13 && !end.failed, `Best card plays all 13 tricks, declarer takes 13 (${JSON.stringify(end)})`);
  check(!errs.length, 'no page errors ' + errs.join(' | '));
  await page.close();
} finally { await b.close(); await srv.close(); done(); }
