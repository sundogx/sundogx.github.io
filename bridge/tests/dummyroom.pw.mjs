// Dummy's arrival at the opening lead (round 44): before the lead the dummy's backs keep the room the dummy will most
// likely take (render.js dummyRoom: the median over its longest suit), the same for every deal (nothing given away),
// so the plates around it move little when it is shown. Was the room of a 4-card longest suit across the top only: a
// 5-6 card suit moved the side plates 13-23 px (768x1024, 740x360), a dummy at the side moved its own plate 42-70 px up.
// North dummy (South declares) and East dummy (West declares), on random practice deals, at 768x1024, 1440x900 and 740x360.
//   NODE_PATH=<dir with playwright-core> node tests/dummyroom.pw.mjs
import { chromium, serve, checks, sleep } from './lib/pw.mjs';
const srv = await serve();
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const { check, done } = checks();
for (const [w, h] of [[768, 1024], [1440, 900], [740, 360]]) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, serviceWorkers: 'block', ...(h < 500 ? { hasTouch: true, isMobile: true } : {}) });
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', e => errs.push(String(e)));
  await page.goto(srv.base); await sleep(1000);
  await page.evaluate(() => { startPractice(true); stopRobot(); scheduleRobot = () => { }; });
  for (const decl of ['S', 'W']) {
    const r = await page.evaluate(async decl => {
      const frame = () => new Promise(r => requestAnimationFrame(() => setTimeout(r, 30)));
      const P = () => [...$('felt').querySelectorAll('.pos-top .plate, .pos-left .plate, .pos-right .plate, .pos-bottom .plate')].map(p => p.getBoundingClientRect().top);
      const by = {}, rooms = new Set();
      for (let i = 0; i < 30; i++) {
        await act(s => { startBoard(s); s.contract = { level: 2, strain: 'H', declarer: decl, doubled: 0 }; s.phase = 'play'; s.play = { tricks: [] }; });
        await frame();
        const dm = partnerOf(decl), bk = $('felt').querySelector(`.pos-${dm === 'N' ? 'top' : 'right'} .backs`);
        rooms.add(bk ? bk.style.marginBottom || '0' : 'none');
        const a = P(), lead = playTurn(T.play, T.contract);
        await act(s => A.card(s, lead, legalPlays(s.hands, s.play, s.contract, lead)[0]));
        await frame();
        const b = P(), L = Math.min(7, Math.max(...'SHDC'.split('').map(su => T.hands[dm].filter(c => c[0] === su).length)));
        by[L] = Math.max(by[L] || 0, ...a.map((x, j) => Math.round(Math.abs(b[j] - x))));
      }
      return { by, rooms: [...rooms] };
    }, decl);
    const tag = `${w}x${h} ${decl === 'S' ? 'North' : 'East'} dummy`;
    check(r.rooms.length === 1 && r.rooms[0] !== 'none', `${tag}: the backs keep the same room on every deal (${r.rooms})`);
    const moves = Object.entries(r.by), worst = Math.max(...moves.map(x => x[1]));
    // the most common longest suit (5) moves the plates at most 5 px (a side dummy's suit rows on a sideways phone are a
    // little shorter than reckoned); a 4 or a 6-card suit at most 15 px (7+ cards, 4 % of dummies, ~22-35 px: not checked)
    check((r.by[5] ?? 0) <= 5, `${tag}: a 5-card longest suit moves the plates ${r.by[5]} px (${JSON.stringify(r.by)})`);
    check(moves.every(([L, d]) => L > 6 || d <= 15), `${tag}: no plate moves more than ~15 px for a 4-6 card suit (worst ${worst}, ${JSON.stringify(r.by)})`);
  }
  check(!errs.length, `${w}x${h}: no page errors ${errs.join(' | ')}`);
  await ctx.close();
}
await browser.close(); srv.close();
done();
