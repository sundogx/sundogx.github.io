// Round-26 small fixes, in real Chrome (no server: the table's WebSocket is answered by the test).
//   full      an onlooker turned away by a table full of onlookers (error + close 1008 'full') was asked again every
//             0.5-10 s forever with the same toast each time (js/net.js onclose); now one try, one toast, no "Connecting"
//   labels    the bidding box's strain buttons said "1 hearts" (elsewhere "1 heart"); contractWords too
//   clubs     four-colour deck in dark mode: green clubs off the cards (side panel contract, results) were ~3.3:1;
//             every visible clubs mark on a practice table now has 4.5:1 or more against what it sits on (before: 3.3-3.7)
//   headings  the result banner and dialog titles were h3 right after the page's h1: now h2, same size
//   NODE_PATH=<dir with node_modules/playwright-core> node tests/polish26.pw.mjs [--only=full,labels,clubs,headings] [--headed]
import { chromium, args, serve, checks, sleep } from './lib/pw.mjs';
const A = args();
const run = k => !A.only || A.only.split(',').includes(k);
const srv = await serve();
const browser = await chromium.launch({ channel: 'chrome', headless: !A.headed });
const { check, done } = checks();
async function newPage({ dark = false, deck4 = false, vp = { width: 1280, height: 800 } } = {}) {
  const ctx = await browser.newContext({ viewport: vp, colorScheme: dark ? 'dark' : 'light', serviceWorkers: 'block' });
  await ctx.addInitScript(d4 => { try { localStorage.setItem('bridge-prefs', JSON.stringify({ deck4: d4, speed: 'fast', autoPlayOff: 1 })); } catch (e) { } }, deck4);
  const page = await ctx.newPage(); page.errs = [];
  page.on('pageerror', e => page.errs.push(String(e.message || e)));
  return page;
}
// pass until the play starts (or South's first call is `open` when legal), then the first legal card until the board ends
async function playBoard(page, open) {
  for (let i = 0; i < 900; i++) {
    const s = await page.evaluate(() => T && { ph: T.phase, ts: turnSeat(T), claim: !!T.claim, modal: !!document.querySelector('#modalRoot .modal') });
    if (!s || s.ph === 'done') return true;
    if (s.claim) await page.evaluate(() => { const b = document.querySelector('[data-claim="yes"]'); if (b) b.click(); });
    else if (s.ph === 'auction' && s.ts === 'S') await page.evaluate(o => doAct('call', o && !T.auction.some(a => a.by === 'S') && legalCalls(T.dealer, T.auction).includes(o) ? o : 'P'), open);
    else if (s.ph === 'play' && !s.modal) await page.evaluate(() => { const ts = turnSeat(T); if (ts && controllerOf(T, ts) === mySeat(T)) { const l = myLegal(T, ts); if (l.length) doAct('card', ts, l[0]); } });
    await sleep(120);
  }
  return false;
}

if (run('full')) {
  const page = await newPage(); let conns = 0;
  await page.routeWebSocket(/\/api\/table\/[A-Z]+\/ws$/, ws => {
    conns++;
    ws.onMessage(m => { if (/hello/.test(m)) { ws.send(JSON.stringify({ type: 'error', msg: 'This table is full of onlookers. Try again later.' })); ws.close({ code: 1008, reason: 'full' }); } });
  });
  await page.goto(srv.base); await page.waitForFunction(() => typeof me !== 'undefined' && me.id, null, { timeout: 15000 });
  await page.evaluate(() => { window.__toasts = []; new MutationObserver(ms => ms.forEach(m => m.addedNodes.forEach(n => n.classList && n.classList.contains('toast') && __toasts.push(n.textContent)))).observe(document.body, { childList: true }); openOnline('ABCD'); });
  await sleep(6000); // before: tries at 0, 0.5, 1.5, 3.5 s... (then every 10 s), each with the toast
  const r = await page.evaluate(() => ({ toasts: __toasts.filter(t => /full of onlookers/.test(t)).length, join: !document.getElementById('joinState').classList.contains('hidden'), code: Net.code, home: !document.getElementById('home').classList.contains('hidden') }));
  check(conns === 1 && r.toasts === 1, `full: turned away once, one toast, not asked again (${conns} connection(s), ${r.toasts} toast(s))`);
  check(!r.join && r.code === null && r.home, `full: back to a plain home screen, no "Connecting…" (join shown ${r.join}, Net.code ${r.code})`);
  check(!page.errs.length, 'full: no page errors ' + page.errs.join(' | '));
  await page.context().close();
}

if (run('labels')) {
  const page = await newPage();
  await page.goto(srv.base); await sleep(600);
  await page.click('#practiceBtn');
  await page.waitForFunction(() => T && T.local && T.phase === 'auction' && turnSeat(T) === 'S', null, { timeout: 20000 });
  const lab = lv => page.evaluate(lv => { selLevel = lv; renderBidBox(); return [...document.querySelectorAll('#bidArea [data-strain]')].map(b => b.getAttribute('aria-label')); }, lv);
  // the box at the lowest level open to South (1 unless someone has opened), then the label function at levels 1 and 2
  const lv = await page.evaluate(() => Math.min(...legalCalls(T.dealer, T.auction).filter(c => /^[1-7]/.test(c)).map(c => +c[0])));
  const box = await lab(lv), none = await lab(null);
  check(box.includes(`${lv} heart${lv > 1 ? 's' : ''}`) && box.includes(`NT, ${lv} notrump`), `labels: the box at level ${lv}: ` + box.join(', '));
  const one = await page.evaluate(() => 'CDHSN'.split('').map(s => strainLabel(1, s))), two = await page.evaluate(() => 'CDHSN'.split('').map(s => strainLabel(2, s)));
  check(one.join() === '1 club,1 diamond,1 heart,1 spade,NT, 1 notrump', 'labels: level 1 says "1 heart", "1 club" ' + one.join(', '));
  check(two.join() === '2 clubs,2 diamonds,2 hearts,2 spades,NT, 2 notrump', 'labels: level 2 says "2 hearts" ' + two.join(', '));
  check(none.includes('hearts') && none.includes('NT, notrump'), 'labels: before a level, "hearts" ' + none.join(', '));
  check(await page.evaluate(() => contractWords({ level: 1, strain: 'H', declarer: 'S', doubled: 1 }) === '1 heart doubled by South' && contractWords({ level: 4, strain: 'S', declarer: 'N' }) === '4 spades by North'), 'labels: contractWords "1 heart doubled by South", "4 spades by North"');
  check(!page.errs.length, 'labels: no page errors ' + page.errs.join(' | '));
  await page.context().close();
}

// contrast of each visible element with class s-C against the first opaque background behind it
const CLUBS = () => {
  const rgb = s => { const m = s.match(/[\d.]+/g).map(Number); return { r: m[0], g: m[1], b: m[2], a: m.length > 3 ? m[3] : 1 }; };
  const lum = c => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); };
  const bgOf = el => { for (let e = el; e; e = e.parentElement) { const c = rgb(getComputedStyle(e).backgroundColor); if (c.a > 0.9) return c; } return rgb(getComputedStyle(document.body).backgroundColor); };
  return [...document.querySelectorAll('.s-C')].filter(e => e.offsetParent && e.textContent.trim()).map(e => {
    const fg = rgb(getComputedStyle(e).color), bg = bgOf(e), a = lum(fg), b = lum(bg);
    return { darkBg: b < 0.2, r: (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05), fg: getComputedStyle(e).color, where: (e.closest('[id]') || {}).id + ' ' + e.className };
  });
};
if (run('clubs')) for (const vp of [{ width: 1280, height: 800 }, { width: 390, height: 844 }]) {
  const L = `clubs dark ${vp.width}`; // (light mode is unchanged: #12822e is 4.4-4.9:1 on the light panels)
  const page = await newPage({ dark: true, deck4: true, vp });
  await page.goto(srv.base); await sleep(600);
  await page.click('#practiceBtn');
  let worst = { r: 99 }, off = 0, played = true;
  for (let k = 0; k < 6 && off < 2; k++) { // boards until clubs show off the white surfaces (a clubs contract or result)
    // round 27: South opens 7C so the contract (side panel, result) is in clubs on every board; passing waited for a
    // clubs contract by chance and sometimes saw none in 6 boards
    played = played && await playBoard(page, '7C');
    await sleep(800);
    const xs = await page.evaluate(CLUBS); off += xs.filter(x => x.darkBg).length;
    for (const x of xs) if (x.r < worst.r) worst = x;
    if (off < 2) { await page.evaluate(() => doAct('next')); await sleep(600); }
  }
  check(played && off >= 2, `${L}: boards played, ${off} clubs mark(s) on the dark page or panels seen`);
  check(worst.r >= 4.5, `${L}: every clubs mark 4.5:1 or more (worst ${worst.r.toFixed(2)} ${worst.fg || ''} at ${worst.where || ''})`);
  const card = await page.evaluate(() => { const e = document.querySelector('.card.s-C, .card .s-C, .rows .s-C, .agrid .s-C'); return e ? getComputedStyle(e).color : null; });
  check(!card || card === 'rgb(18, 130, 46)', `${L}: on white (cards, hands, auction box) clubs keep #12822e (${card})`);
  check(!page.errs.length, `${L}: no page errors ` + page.errs.join(' | '));
  await page.context().close();
}

if (run('headings')) {
  const page = await newPage();
  await page.goto(srv.base); await sleep(600);
  await page.click('#practiceBtn');
  check(await playBoard(page), 'headings: board played'); await sleep(800);
  const r = await page.evaluate(() => { const b = document.querySelector('#felt .banner.result h2'); return b && { size: getComputedStyle(b).fontSize, h3: !!document.querySelector('#felt .banner h3') }; });
  check(r && !r.h3 && r.size === '18px', `headings: the result banner title is an h2 at 18 px (${JSON.stringify(r)})`);
  await page.evaluate(() => showOptions()); await sleep(300);
  const m = await page.evaluate(() => { const h = document.querySelector('#modalRoot .box > h2'); return h && { t: h.textContent, size: getComputedStyle(h).fontSize, pad: getComputedStyle(h).paddingRight, sub: document.querySelector('#modalRoot .box h3') ? getComputedStyle(document.querySelector('#modalRoot .box h3')).fontSize : null }; });
  check(m && m.t === 'Options' && m.size === '20px' && m.pad === '40px', `headings: a dialog title is an h2 at 20 px (${JSON.stringify(m)})`);
  check(!page.errs.length, 'headings: no page errors ' + page.errs.join(' | '));
  await page.context().close();
}

await browser.close(); srv.close(); done();
