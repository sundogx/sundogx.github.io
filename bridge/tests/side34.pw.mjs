// Sideways phones (round 32 fix34): (1) a side dummy's suit rows stay above the plates below them, also with 6- and
// 7-card suits and tens, at 540x300 and 568x320 (round 35 desc35: clear by 1 px; it was 0.5 px over at 568x320), 667x375, 740x360, 812x375, 844x390, 932x430 (render-only stand-in: dummy East or West in
// a practice table's play phase); (2) in a MiniBridge match at 844x390 and 932x430 West's and East's names fit their
// plates next to a two-digit HCP tag (West's wider seat letter cut its name to "Ro…").
//   NODE_PATH=<dir with node_modules/playwright-core> node tests/side34.pw.mjs
import { chromium, serve, checks, sleep } from './lib/pw.mjs';
const srv = await serve();
const browser = await chromium.launch({ channel: 'chrome' });
const { check, done } = checks();
const HANDS = {
  '5-5-2-1 tens': ['SA', 'SJ', 'ST', 'S7', 'S4', 'HK', 'DQ', 'DJ', 'DT', 'D7', 'D2', 'C3', 'C2'],
  '6-4-2-1': ['SA', 'SQ', 'ST', 'S8', 'S6', 'S2', 'HK', 'HJ', 'HT', 'H9', 'D3', 'D2', 'C4'],
  '7-3-2-1': ['SK', 'SQ', 'ST', 'S9', 'S8', 'S7', 'S6', 'HA', 'HT', 'H2', 'D3', 'D2', 'C4'],
  '7-3-2-1 AKQJT98': ['SA', 'SK', 'SQ', 'SJ', 'ST', 'S9', 'S8', 'HA', 'HT', 'H2', 'D3', 'D2', 'C4'],
  '6-5-1-1 tens': ['SK', 'SQ', 'ST', 'S9', 'S8', 'S6', 'HA', 'HQ', 'HJ', 'HT', 'H9', 'D2', 'C4'],
};
const ctxFor = (w, h) => browser.newContext({ viewport: { width: w, height: h }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
for (const vp of ['540x300', '568x320', '667x375', '740x360', '812x375', '844x390', '932x430']) {
  const [w, h] = vp.split('x').map(Number), ctx = await ctxFor(w, h), page = await ctx.newPage(), errs = [];
  page.on('pageerror', e => errs.push(String(e)));
  await page.goto(srv.base, { waitUntil: 'load' }); await sleep(800);
  await page.evaluate(() => startPractice(true)); await sleep(600);
  const bad = [];
  for (const [name, cards] of Object.entries(HANDS)) for (const dummy of ['E', 'W']) {
    const r = await page.evaluate(([cards, dummy, tol]) => {
      T.phase = 'play'; T.contract = { level: 4, strain: 'S', declarer: partnerOf(dummy), doubled: 0 }; T.hands = { ...T.hands, [dummy]: cards };
      const L = SEATS[(SEATS.indexOf(T.contract.declarer) + 1) % 4], lc = T.hands[L].find(c => !cards.includes(c)); T.play = { tricks: [{ leader: L, cards: [{ seat: L, card: lc }] }] };
      render();
      const rows = document.querySelector(`.pos-${dummy === 'E' ? 'right' : 'left'} .rows`), b = rows.getBoundingClientRect();
      const felt = document.querySelector('.felt').getBoundingClientRect();
      const hit = [...document.querySelectorAll('.felt .plate')].map(p => p.getBoundingClientRect()).some(p => p.top >= b.top + 5 && b.bottom > p.top + tol && b.right > p.left && b.left < p.right);
      return { hit, bottom: Math.round(b.bottom), feltBottom: Math.round(felt.bottom) };
    }, [cards, dummy, w < 600 ? -1 : 1]);
    if (r.hit || r.bottom > r.feltBottom) bad.push(`${name} ${dummy} ${JSON.stringify(r)}`);
  }
  check(!bad.length, `${vp}: a side dummy's rows clear the plates below (${bad.length ? bad.join('; ') : 'all 10'})`);
  check(!errs.length, `${vp}: no page errors ${errs.slice(0, 2)}`);
  await ctx.close();
}
for (const vp of ['844x390', '932x430']) {
  const [w, h] = vp.split('x').map(Number), ctx = await ctxFor(w, h), page = await ctx.newPage();
  await page.goto(srv.base, { waitUntil: 'load' }); await sleep(500);
  await page.tap('#practiceNew'); await sleep(300);
  await page.evaluate(() => [...document.querySelectorAll('#modalRoot input[type=radio]')].find(x => (x.closest('label') || x.parentElement).textContent.toLowerCase().includes('mini')).click());
  await page.tap('#pmStart'); await page.waitForSelector('#felt .pos-left .plate .hcpTag', { timeout: 10000 });
  const fit = await page.evaluate(() => ['left', 'right'].map(s => { const p = document.querySelector(`#felt .pos-${s} .plate`); p.querySelector('.hcpTag').textContent = '15 HCP'; const nm = p.querySelector('.nm'); return [s, nm.clientWidth, nm.scrollWidth]; }));
  check(fit.every(([, cw, sw]) => sw <= cw), `${vp} MiniBridge: side names fit next to a two-digit HCP tag (${JSON.stringify(fit)})`);
  await ctx.close();
}
await browser.close(); await srv.close(); done();
