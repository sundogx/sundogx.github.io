// Sideways phones (round 32 plate38): (1) in a MiniBridge match at 568x320, 667x375, 740x360 and 844x390 (and upright
// at 390x844, 375x667 and 360x740, plate39) West's and
// East's names ("Robot") and a two-digit HCP tag ("15 HCP") both fit their side plates (the tag sits under the name on
// side plates 70-98 px wide; before, the name got 0-15 px), and the plates stay 32 px high; (2) at 568x320 a side
// dummy with 4- and 5-card suits stays above the South plate (four 24 px rows ran 8 px over it).
//   NODE_PATH=<dir with node_modules/playwright-core> node tests/plate38.pw.mjs
import { chromium, serve, checks, sleep } from './lib/pw.mjs';
const srv = await serve();
const browser = await chromium.launch({ channel: 'chrome' });
const { check, done } = checks();
const ctxFor = (w, h) => browser.newContext({ viewport: { width: w, height: h }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
for (const vp of ['568x320', '667x375', '740x360', '844x390', '390x844', '375x667', '360x740']) {
  const [w, h] = vp.split('x').map(Number), ctx = await ctxFor(w, h), page = await ctx.newPage();
  await page.goto(srv.base, { waitUntil: 'load' }); await sleep(500);
  await page.tap('#practiceNew'); await sleep(300);
  await page.evaluate(() => [...document.querySelectorAll('#modalRoot input[type=radio]')].find(x => (x.closest('label') || x.parentElement).textContent.toLowerCase().includes('mini')).click());
  await page.tap('#pmStart'); await page.waitForSelector('#felt .pos-left .plate .hcpTag', { timeout: 10000 });
  const fit = await page.evaluate(() => ['left', 'right'].map(s => {
    const p = document.querySelector(`#felt .pos-${s} .plate`), t = p.querySelector('.hcpTag'), nm = p.querySelector('.nm');
    t.textContent = '15 HCP'; nm.textContent = 'Robot';
    return { s, nm: [nm.clientWidth, nm.scrollWidth], tag: [t.clientWidth, t.scrollWidth], h: Math.round(p.getBoundingClientRect().height) };
  }));
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/plate-${vp}.png` });
  check(fit.every(f => f.nm[1] <= f.nm[0] && f.tag[1] <= f.tag[0] && f.h === 32), `${vp} MiniBridge: side names and "15 HCP" fit 32 px plates (${JSON.stringify(fit)})`);
  await ctx.close();
}
{
  const HANDS = {
    '4-4-3-2': ['SA', 'SJ', 'S7', 'S4', 'HK', 'HQ', 'H9', 'H3', 'DQ', 'DJ', 'D7', 'C3', 'C2'],
    '4-3-3-3 tens': ['SA', 'ST', 'S7', 'S4', 'HK', 'HT', 'H3', 'DQ', 'DT', 'D7', 'CT', 'C3', 'C2'],
    '5-5-2-1 tens': ['SA', 'SJ', 'ST', 'S7', 'S4', 'HK', 'DQ', 'DJ', 'DT', 'D7', 'D2', 'C3', 'C2'],
  };
  const ctx = await ctxFor(568, 320), page = await ctx.newPage(), errs = [], bad = [];
  page.on('pageerror', e => errs.push(String(e)));
  await page.goto(srv.base, { waitUntil: 'load' }); await sleep(800);
  await page.evaluate(() => startPractice(true)); await sleep(600);
  for (const [name, cards] of Object.entries(HANDS)) for (const dummy of ['E', 'W']) {
    const r = await page.evaluate(([cards, dummy]) => {
      T.phase = 'play'; T.contract = { level: 4, strain: 'S', declarer: partnerOf(dummy), doubled: 0 }; T.hands = { ...T.hands, [dummy]: cards };
      const L = SEATS[(SEATS.indexOf(T.contract.declarer) + 1) % 4], lc = T.hands[L].find(c => !cards.includes(c)); T.play = { tricks: [{ leader: L, cards: [{ seat: L, card: lc }] }] };
      render();
      const b = document.querySelector(`.pos-${dummy === 'E' ? 'right' : 'left'} .rows`).getBoundingClientRect();
      const s = document.querySelector('.felt .pos-bottom .plate').getBoundingClientRect();
      return { bottom: Math.round(b.bottom), southTop: Math.round(s.top) };
    }, [cards, dummy]);
    if (r.bottom > r.southTop) bad.push(`${name} ${dummy} ${JSON.stringify(r)}`);
  }
  check(!bad.length, `568x320: a side dummy with 4- and 5-card suits stays above the South plate (${bad.length ? bad.join('; ') : 'all 6'})`);
  check(!errs.length, `568x320: no page errors ${errs.slice(0, 2)}`);
  await ctx.close();
}
await browser.close(); await srv.close(); done();
