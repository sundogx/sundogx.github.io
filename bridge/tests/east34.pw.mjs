// Sideways phones (round 34 east34): East's and West's seats stay inside the table at 568x320, 667x375, 740x360 and
// 844x390 (at 568x320 the 70/170/70 px column minimums were 39 px wider than the table, so East's plate and dummy stuck
// out 33 px; at 667x375 East's 96 px dummy stuck out 12 px), a side dummy with a 6-7 card suit clears South's plate
// (it ran 4 px over at 568x320, then 0.5 px; round 35 desc35: it must clear it by 1 px; ui35: 2 px from 667x375 up, where it cleared 740x360 by exactly 1.0), and North's plate keeps clear of the board box in the top-left corner (also with
// North as dummy). Render-only stand-in: dummy East, West or North in a practice table's play phase.
//   NODE_PATH=<dir with node_modules/playwright-core> node tests/east34.pw.mjs   (SHOT=<dir> also saves screenshots)
import { chromium, serve, checks, sleep } from './lib/pw.mjs';
const srv = await serve();
const browser = await chromium.launch({ channel: 'chrome' });
const { check, done } = checks();
const SHOT = process.env.SHOT;
const HANDS = {
  '4-4-3-2': ['SA', 'SJ', 'S7', 'S4', 'HK', 'HQ', 'H9', 'H3', 'DQ', 'DJ', 'D7', 'C3', 'C2'],
  '6-4-2-1': ['SA', 'SQ', 'ST', 'S8', 'S6', 'S2', 'HK', 'HJ', 'HT', 'H9', 'D3', 'D2', 'C4'],
  '7-3-2-1 AKQJT98': ['SA', 'SK', 'SQ', 'SJ', 'ST', 'S9', 'S8', 'HA', 'HT', 'H2', 'D3', 'D2', 'C4'],
  '6-5-1-1 tens': ['SK', 'SQ', 'ST', 'S9', 'S8', 'S6', 'HA', 'HQ', 'HJ', 'HT', 'H9', 'D2', 'C4'],
};
for (const vp of ['568x320', '667x375', '740x360', '844x390']) {
  const [w, h] = vp.split('x').map(Number), errs = [];
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, isMobile: true, hasTouch: true, serviceWorkers: 'block' }), page = await ctx.newPage();
  page.on('pageerror', e => errs.push(String(e)));
  await page.goto(srv.base, { waitUntil: 'load' }); await sleep(800);
  await page.evaluate(() => startPractice(true)); await sleep(600);
  if (SHOT) await page.screenshot({ path: `${SHOT}/${vp}-auction.png` });
  const bad = [];
  for (const [name, cards] of Object.entries(HANDS)) for (const dummy of name === '4-4-3-2' ? ['E', 'W', 'N'] : ['E', 'W']) {
    const r = await page.evaluate(([cards, dummy, tol]) => {
      T.phase = 'play'; T.contract = { level: 4, strain: 'S', declarer: partnerOf(dummy), doubled: 0 }; if (dummy === 'N') cards = T.hands.N; T.hands = { ...T.hands, [dummy]: cards };
      const L = SEATS[(SEATS.indexOf(T.contract.declarer) + 1) % 4], lc = T.hands[L].find(c => !cards.includes(c)); T.play = { tricks: [{ leader: L, cards: [{ seat: L, card: lc }] }] };
      render();
      const R = sel => { const e = document.querySelector(sel); return e && e.getBoundingClientRect(); };
      const f = R('.felt'), sP = R('.felt .pos-bottom .plate'), box = R('.felt > .corner.tl .bbx'), nP = R('.felt .pos-top .plate');
      const out = [];
      for (const side of ['left', 'right']) for (const part of ['.plate', '.rows']) {
        const b = R(`.felt .pos-${side} ${part}`); if (!b) continue;
        if (b.left < f.left + 2 || b.right > f.right - 2) out.push(`${side}${part} ${Math.round(b.left)}-${Math.round(b.right)} not in ${Math.round(f.left)}-${Math.round(f.right)}`);
      }
      const side = { E: 'right', W: 'left' }[dummy];
      if (side) { const b = R(`.felt .pos-${side} .rows`); if (b.bottom > sP.top - tol && b.right > sP.left && b.left < sP.right) out.push(`dummy ${(sP.top - b.bottom).toFixed(1)} px from South's plate (wanted ${tol}+)`); }
      else { const b = R('.felt .pos-top .seat'); if (b.right > f.right - 2) out.push(`North's dummy ${Math.round(b.right)} past ${Math.round(f.right)}`); }
      if (box && nP.left < box.right && nP.top < box.bottom) out.push(`North's plate under the board box by ${Math.round(box.right - nP.left)}`);
      return out;
    }, [cards, dummy, w < 600 ? 1 : 2]);
    if (r.length) bad.push(`${name} ${dummy}: ${r.join(', ')}`);
    if (SHOT && (name.startsWith('7') || dummy === 'N')) await page.screenshot({ path: `${SHOT}/${vp}-${dummy}.png` });
  }
  check(!bad.length, `${vp}: side seats inside the table, side dummy clear of South, North clear of the board box (${bad.length ? bad.join('; ') : 'all 9'})`);
  check(!errs.length, `${vp}: no page errors ${errs.slice(0, 2)}`);
  await ctx.close();
}
await browser.close(); await srv.close(); done();
