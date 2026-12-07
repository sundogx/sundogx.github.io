// Overlap sweep (round 35 ui35): on phones, a tablet and desktops (360x640, 390x844, 412x915, 768x1024, 1280x800,
// 1440x900) the table's parts keep apart and inside the viewport: the four name plates, the dummy's suit rows (East or
// West dummy with you defending; North dummy with you declaring; side dummies also with 6-7 card suits), your hand, the auction box,
// the trick and the board box, and, while bidding, the bidding box below your hand. Render-only stand-in: a practice
// table set to the auction or the play phase, with the first card led.
//   NODE_PATH=<dir with node_modules/playwright-core> node tests/sweep35.pw.mjs   (SHOT=<dir> also saves screenshots)
import { chromium, serve, checks, sleep } from './lib/pw.mjs';
const srv = await serve();
const browser = await chromium.launch({ channel: 'chrome' });
const { check, done } = checks();
const SHOT = process.env.SHOT;
const HANDS = {
  '4-4-3-2': ['SA', 'SJ', 'S7', 'S4', 'HK', 'HQ', 'H9', 'H3', 'DQ', 'DJ', 'D7', 'C3', 'C2'],
  '7-3-2-1 AKQJT98': ['SA', 'SK', 'SQ', 'SJ', 'ST', 'S9', 'S8', 'HA', 'HT', 'H2', 'D3', 'D2', 'C4'],
  '6-5-1-1 tens': ['SK', 'SQ', 'ST', 'S9', 'S8', 'S6', 'HA', 'HQ', 'HJ', 'HT', 'H9', 'D2', 'C4'],
};
// boxes of the parts that must not overlap (named), measured in the page
const measure = () => {
  const out = [], vis = e => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' ? r : null; };
  const add = (name, sel) => document.querySelectorAll(sel).forEach((e, i) => { const r = vis(e); if (r) out.push({ name: name + (i ? i : ''), l: r.left, t: r.top, r: r.right, b: r.bottom }); });
  for (const p of ['top', 'left', 'right', 'bottom']) { add(`${p} plate`, `.felt .pos-${p} .plate`); add(`${p} dummy`, `.felt .pos-${p} .rows`); }
  add('auction', '.felt .pos-center .agrid'); add('trick', '.felt .trick'); add('board box', '.felt > .corner .bbx');
  add('hand', '#myHand .fan .card'); add('bidding box', '#bidArea .bbox');
  return { boxes: out, vw: innerWidth, vh: document.documentElement.scrollHeight, felt: document.querySelector('.felt').getBoundingClientRect().toJSON() };
};
const problems = ({ boxes, vw, vh }) => {
  const bad = [], hand = n => n.startsWith('hand');
  for (const a of boxes) if (a.l < -0.5 || a.r > vw + 0.5 || a.t < -0.5 || a.b > vh + 0.5) bad.push(`${a.name} outside the page (${[a.l, a.t, a.r, a.b].map(Math.round)})`);
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
    const a = boxes[i], b = boxes[j]; if (hand(a.name) && hand(b.name)) continue; // a hand's cards fan over each other
    const ox = Math.min(a.r, b.r) - Math.max(a.l, b.l), oy = Math.min(a.b, b.b) - Math.max(a.t, b.t);
    if (ox > 0.5 && oy > 0.5) bad.push(`${a.name} over ${b.name} (${ox.toFixed(1)}x${oy.toFixed(1)})`);
  }
  return [...new Set(bad.map(s => s.replace(/^hand\d+/, 'hand').replace(/ hand\d+ /, ' hand ')))];
};
for (const vp of ['320x568', '360x640', '375x667', '390x844', '412x915', '768x1024', '1280x800', '1440x900']) {
  const [w, h] = vp.split('x').map(Number), errs = [], phone = w < 700;
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, isMobile: phone, hasTouch: phone, serviceWorkers: 'block' }), page = await ctx.newPage();
  page.on('pageerror', e => errs.push(String(e)));
  await page.goto(srv.base, { waitUntil: 'load' }); await sleep(800);
  await page.evaluate(() => startPractice(true)); await sleep(600);
  const auc = problems(await page.evaluate(measure));
  check(!auc.length, `${vp} bidding: no overlaps (${auc.join('; ') || 'ok'})`);
  if (SHOT) await page.screenshot({ path: `${SHOT}/${vp}-auction.png`, fullPage: true });
  const bad = [];
  for (const [name, cards] of Object.entries(HANDS)) for (const dummy of name === '4-4-3-2' ? ['E', 'W', 'N'] : ['E', 'W']) {
    await page.evaluate(([cards, dummy]) => {
      T.phase = 'play'; T.contract = { level: 4, strain: 'S', declarer: partnerOf(dummy), doubled: 0 }; if (dummy === 'N') cards = T.hands.N; T.hands = { ...T.hands, [dummy]: cards };
      const L = SEATS[(SEATS.indexOf(T.contract.declarer) + 1) % 4], lc = T.hands[L].find(c => !cards.includes(c)); T.play = { tricks: [{ leader: L, cards: [{ seat: L, card: lc }] }] };
      render();
    }, [cards, dummy]);
    await sleep(50);
    const p = problems(await page.evaluate(measure));
    if (p.length) bad.push(`${name} ${dummy} dummy: ${p.join(', ')}`);
    if (SHOT && name.startsWith('7')) await page.screenshot({ path: `${SHOT}/${vp}-${dummy}.png`, fullPage: true });
  }
  check(!bad.length, `${vp} play (E, W dummy defending; N dummy declaring): no overlaps (${bad.length ? bad.join('; ') : 'all 7'})`);
  check(!errs.length, `${vp}: no page errors ${errs.slice(0, 2)}`);
  await ctx.close();
}
await browser.close(); await srv.close(); done();
