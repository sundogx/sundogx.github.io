// Challenge results and board windows at 1280x800, 390x844 and 844x390 (round 32, chal35), from a challenge made in
// the page (robots play both players' boards), without playing it through: names, the Results way back, no overflow.
//   NODE_PATH=<dir with node_modules/playwright-core> node tests/chalview35.pw.mjs [--shots=dir]
import { chromium, serve, sleep, args, checks } from './lib/pw.mjs';
const OUT = args().shots;
const srv = await serve();
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const { check, done } = checks();
for (const [which, vp] of [['desk', { width: 1280, height: 800 }], ['phone', { width: 390, height: 844 }], ['land', { width: 844, height: 390 }]]) {
  const touch = which !== 'desk';
  const ctx = await browser.newContext({ viewport: vp, hasTouch: touch, isMobile: touch, serviceWorkers: 'block' });
  const p = await ctx.newPage(); const errs = [];
  p.on('pageerror', e => errs.push(String(e)));
  await p.goto(srv.base); await p.waitForFunction(() => typeof me !== 'undefined' && me.id);
  await p.evaluate(() => {
    me.name = 'Alice'; saveMe();
    const id = 'VIEWTEST35', n = 8;
    const board = k => { // robots play board k from the seed, as a person would
      const dealer = boardDealer(k), vul = boardVul(k), hands = deal(seededRand(Chal.seed(id) + ':' + k));
      const t = { hands, dealer, vul, auction: [], play: { tricks: [] }, contract: null, board: k, phase: 'auction' };
      while (!auctionOver(t.auction)) { const by = auctionTurn(dealer, t.auction); t.auction.push({ call: botCall(hands[by], by, dealer, t.auction, vul).call, by }); }
      t.contract = finalContract(t.auction);
      if (t.contract) { t.phase = 'play'; for (let i = 0; i < 52; i++) { const s = playTurn(t.play, t.contract); applyPlay(t.play, t.contract, s, botPlay(t, s)); } }
      return Chal.encBoard({ auction: t.auction, tricks: t.play.tricks, contract: t.contract, declTricks: t.contract ? tricksWon(t.play, t.contract).decl : null });
    };
    const bs = Array.from({ length: n }, (_, i) => board(i + 1));
    Chal.put({ s: id, n, p: [{ i: Chal.pid(), m: 'Alice', b: bs }, { i: 'bob0000000', m: 'Bartholomew Longname', b: bs.map((b, i) => i % 3 ? b : null) }] });
    Chal.results(id);
  });
  await sleep(400);
  if (OUT) await p.screenshot({ path: `${OUT}/${which}-results.png` });
  const ov = await p.evaluate(() => { const b = document.querySelector('#modalRoot .box'); return b.scrollWidth - b.clientWidth; });
  check(ov <= 1, `${which}: the results window doesn't scroll sideways (${ov})`);
  await (touch ? p.tap('[data-chb="1:1"]') : p.click('[data-chb="1:1"]')); await sleep(500);
  if (OUT) await p.screenshot({ path: `${OUT}/${which}-board.png` });
  check(await p.evaluate(() => document.querySelector('#modalRoot h2').textContent) === "Bartholomew Longname's board 2", `${which}: the board window names the player`);
  await (touch ? p.tap('#chBack') : p.click('#chBack')); await sleep(300);
  check(await p.evaluate(() => !!document.querySelector('#modalRoot [data-chb]')), `${which}: Results goes back`);
  check(!errs.length, `${which}: no page errors ${errs.join(' | ')}`);
  await ctx.close();
}
await browser.close(); srv.close(); done();
