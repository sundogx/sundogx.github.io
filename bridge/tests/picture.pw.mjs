// An image of a hand record (js/picture.js, feature: picture) in real Chrome: 390 px light and dark, 1280 px.
//   NODE_PATH=<dir with node_modules/playwright-core (and axe-core)> node tests/picture.pw.mjs [--shots=<dir>] [--headed]
// picture.js loads only after the load event; a hand record gets an Image button right after Share link (none when a
// hand is hidden), with no layout shift; Enter on it opens the panel (aria-expanded), focus stays on the button; the
// PNG is 1440 px wide (720 at 2x), its preview keeps the image's shape, the vulnerable side's red is in it; the
// double-dummy tick is "analysing…" until the record's analysis is in, then the image is drawn again with the table;
// ticks (Space) redraw it (no auction and no table: 940 px wide); Download PNG saves bridge-board-<n>.png; Copy image
// answers in the status line; axe on the open record; no sideways scroll; Image again closes it; History's records
// get the button too; no page errors. Offline: the service worker keeps picture.js and the image is made offline.
import { chromium, serve, checks, sleep, args } from './lib/pw.mjs';
import fs from 'node:fs'; import path from 'node:path';
const A = args();
const axeSrc = (() => { for (const d of (process.env.NODE_PATH || '').split(path.delimiter).filter(Boolean)) { try { return fs.readFileSync(path.join(d, 'axe-core', 'axe.min.js'), 'utf8'); } catch { } } return null; })();
const srv = await serve();
const browser = await chromium.launch({ channel: 'chrome', headless: !A.headed });
const { check, done } = checks();
const shots = A.shots ? path.resolve(A.shots) : null; if (shots) fs.mkdirSync(shots, { recursive: true });

// board 2 (dealer East, N-S vulnerable): 4♠ by South made 11, lead ♥3
const BOARD = () => {
  const H = (sp, he, di, cl) => [...sp].map(r => 'S' + r).concat([...he].map(r => 'H' + r), [...di].map(r => 'D' + r), [...cl].map(r => 'C' + r));
  const hands = { N: H('KQ4', 'A72', 'KJ53', '962'), E: H('83', 'KQJ6', 'Q982', 'KT4'), S: H('AJT952', '84', 'A6', 'AQ5'), W: H('76', 'T953', 'T74', 'J873') };
  const auction = ['P', '1S', 'P', '2D', 'P', '2S', 'P', '4S', 'P', 'P', 'P'].map((call, i) => ({ call, by: ['E', 'S', 'W', 'N'][i % 4] }));
  return { board: 2, dealer: 'E', vul: 'NS', hands, auction, contract: { level: 4, strain: 'S', declarer: 'S', doubled: 0 }, declTricks: 11, scoreNS: 650, tricks: [{ leader: 'W', cards: [{ seat: 'W', card: 'H3' }] }] };
};
// a practice table with this board as its last record, and the record open
const openBoard = (page, extra = {}) => page.evaluate(([b, x]) => { closeModal(); const rec = { ...b, ...x }; T.history.push(rec); showRecord(T.history.length - 1); }, [BOARD(), extra]);

for (const [vp, scheme] of [['phone', 'light'], ['phone', 'dark'], ['desktop', 'light']]) {
  const phone = vp === 'phone', W = phone ? 390 : 1280, L = `${W} ${scheme}`;
  console.log(`-- ${L}`);
  const ctx = await browser.newContext({ viewport: phone ? { width: 390, height: 844 } : { width: 1280, height: 800 }, hasTouch: phone, isMobile: phone, serviceWorkers: 'block', colorScheme: scheme, acceptDownloads: true });
  await ctx.addInitScript(() => { window.__ls = []; new PerformanceObserver(l => { for (const e of l.getEntries()) window.__ls.push([e.value, e.hadRecentInput]); }).observe({ type: 'layout-shift', buffered: true }); });
  const page = await ctx.newPage(); const errs = [];
  page.on('pageerror', e => errs.push(String(e.stack || e).split('\n').slice(0, 2).join(' ')));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push('console: ' + m.text()); });
  const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  const cls = () => page.evaluate(() => window.__ls.filter(e => !e[1]).reduce((a, e) => a + e[0], 0)); // what CLS counts (not shifts just after an input)

  await page.goto(srv.base, { waitUntil: 'load' });
  await page.waitForFunction(() => typeof picModel === 'function', null, { timeout: 10000 });
  const lazy = await page.evaluate(() => { const e = performance.getEntriesByType('resource').find(r => /js\/min\/picture\.js$/.test(r.name)), n = performance.getEntriesByType('navigation')[0]; return e && n ? [Math.round(e.startTime), Math.round(n.loadEventStart)] : null; });
  check(lazy && lazy[0] >= lazy[1], `${L}: picture.js asked for after the load event (${lazy})`);
  await page.evaluate(() => { Prefs.speed = 'slow'; });
  await page.click('#practiceBtn');
  await page.waitForFunction(() => T && T.local);
  await page.evaluate(() => { for (const s of ['N', 'E', 'W']) if (T.seats[s]) T.seats[s].kind = 'human'; clearTimeout(robotTimer); }); // the robots stay quiet
  const ls0 = await cls();
  await openBoard(page);
  await page.waitForSelector('#modalRoot [data-pic]');
  const btn = await page.evaluate(() => { const b = document.querySelector('[data-pic]'); return { after: b.previousElementSibling && b.previousElementSibling.id, exp: b.getAttribute('aria-expanded'), ctl: b.getAttribute('aria-controls'), text: b.textContent }; });
  check(btn.after === 'shareOne' && btn.exp === 'false' && btn.ctl === 'picBox' && btn.text === 'Image', `${L}: Image button right after Share link (${JSON.stringify(btn)})`);
  check(await cls() - ls0 === 0, `${L}: the record opens with its button and no layout shift`);
  // open by keyboard
  await page.focus('[data-pic]'); await page.keyboard.press('Enter');
  await page.waitForSelector('#picBox');
  check(await page.evaluate(() => document.querySelector('[data-pic]').getAttribute('aria-expanded') === 'true' && document.activeElement.dataset.pic === '1' && document.getElementById('picBox').previousElementSibling.contains(document.getElementById('shareOne'))), `${L}: Enter opens the panel under the Save row, focus stays on Image`);
  // the analysis comes in: the tick says so first, then the image has the table
  const early = await page.evaluate(() => { const t = document.querySelector('[data-picopt="dd"]'); return { dis: t.disabled, lab: t.nextElementSibling.textContent, dd: PIC.lastDD }; });
  check(early.dd || (early.dis && /analysing/.test(early.lab)), `${L}: before the analysis is in, the table's tick says analysing (${JSON.stringify(early)})`);
  await page.waitForFunction(() => PIC.lastDD && PIC.blob, null, { timeout: 30000 });
  await page.waitForFunction(() => { const i = document.getElementById('picImg'); return i.complete && i.naturalWidth > 0 && i.src.startsWith('blob:'); }, null, { timeout: 5000 });
  const img = await page.evaluate(async () => {
    const i = document.getElementById('picImg'), r = i.getBoundingClientRect(), box = document.querySelector('[data-picopt="dd"]');
    const c = document.createElement('canvas'); c.width = i.naturalWidth; c.height = i.naturalHeight; const g = c.getContext('2d'); g.drawImage(i, 0, 0);
    const px = (x, y) => [...g.getImageData(x, y, 1, 1).data];
    // the N header of the auction (vulnerable: red) sits at x 470 + 57.5 + 26, y 100 + 11 (CSS px), at 2x
    const nHead = px(Math.round((470 + 57.5 + 20) * 2), Math.round(108 * 2)), eHead = px(Math.round((470 + 2 * 57.5 + 20) * 2), Math.round(108 * 2));
    return { nw: i.naturalWidth, nh: i.naturalHeight, aw: +i.getAttribute('width'), ah: +i.getAttribute('height'), ratio: r.width / r.height, fit: r.right <= innerWidth, corner: px(2, 2), nHead, eHead, alt: i.alt, tick: box.disabled ? 'off' : box.nextElementSibling.textContent };
  });
  check(img.nw === 1440 && img.nh === img.ah * 2 && img.aw === 720, `${L}: the PNG is 720 px at 2x (${img.nw}x${img.nh}, attrs ${img.aw}x${img.ah})`);
  check(Math.abs(img.ratio - img.aw / img.ah) < 0.02 && img.fit, `${L}: the preview keeps the image's shape and fits the screen (${img.ratio.toFixed(3)})`);
  check(img.corner.join() === '255,255,255,255' && img.nHead[0] > 180 && img.nHead[1] < 90 && img.eHead[0] > 200 && img.eHead[1] > 200, `${L}: white image, N-S headers red, E-W light (${img.nHead} / ${img.eHead})`);
  check(/^Image of board 2: 4♠ by South, made \+1 \(11 tricks\) · N-S \+650 · Lead ♥3; .*double-dummy table and par\.$/.test(img.alt) && img.tick === 'Double-dummy table and par', `${L}: alt text and the table's tick once the analysis is in (${img.alt})`);
  if (shots) await page.locator('#picBox').screenshot({ path: path.join(shots, `picture-${W}-${scheme}.png`) });
  // ticks redraw it
  await page.focus('[data-picopt="auction"]'); await page.keyboard.press('Space');
  await page.focus('[data-picopt="dd"]'); await page.keyboard.press('Space');
  await page.waitForFunction(() => { const i = document.getElementById('picImg'); return PIC.blob && i.complete && i.naturalWidth === 940; }, null, { timeout: 5000 }).catch(() => { });
  check(await page.evaluate(() => document.getElementById('picImg').naturalWidth === 940 && +document.getElementById('picImg').getAttribute('width') === 470 && !/auction/.test(document.getElementById('picImg').alt)), `${L}: no auction and no table: a 470 px image`);
  await page.focus('[data-picopt="auction"]'); await page.keyboard.press('Space');
  await page.focus('[data-picopt="dd"]'); await page.keyboard.press('Space');
  await page.waitForFunction(() => { const i = document.getElementById('picImg'); return PIC.blob && i.complete && i.naturalWidth === 1440; }, null, { timeout: 5000 });
  // download
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 5000 }), page.click('[data-picsave]')]);
  const file = await dl.path(), size = file ? fs.statSync(file).size : 0, head = file ? fs.readFileSync(file).subarray(1, 4).toString() : '';
  check(dl.suggestedFilename() === 'bridge-board-2.png' && size > 20000 && head === 'PNG', `${L}: Download PNG saves bridge-board-2.png (${size} bytes)`);
  check(await page.evaluate(() => document.getElementById('picMsg').textContent === 'Saved as bridge-board-2.png.'), `${L}: the status line says so`);
  const copyShown = await page.evaluate(() => !document.querySelector('[data-piccopy]').classList.contains('hidden'));
  if (copyShown) {
    await page.click('[data-piccopy]');
    check(await page.waitForFunction(() => /^(Image copied|Copying images is blocked)/.test(document.getElementById('picMsg').textContent), null, { timeout: 5000 }).then(() => true, () => false), `${L}: Copy image answers in the status line (${await page.evaluate(() => document.getElementById('picMsg').textContent)})`);
  }
  // touch targets in the panel
  const small = await page.evaluate(() => [...document.querySelectorAll('#picBox button:not(.hidden), #picBox label')].filter(e => e.offsetParent).map(e => e.getBoundingClientRect()).filter(r => r.width < 24 || r.height < 24).length);
  check(small === 0, `${L}: every control in the panel is at least 24 px`);
  if (axeSrc) {
    await page.addScriptTag({ content: axeSrc });
    const v = await page.evaluate(async () => (await axe.run(document.getElementById('modalRoot'), { resultTypes: ['violations'] })).violations.filter(x => x.impact === 'serious' || x.impact === 'critical').map(x => `${x.impact} ${x.id} ${x.nodes.map(n => n.target).join(' ')}`));
    check(!v.length, `${L}: axe on the open record: ${v.join(' | ') || 'no serious violations'}`);
  } else console.log('     (axe-core not found next to playwright-core: axe check skipped)');
  check(await overflow() <= 0, `${L}: no sideways scroll`);
  // close it again
  await page.click('[data-pic]');
  check(await page.evaluate(() => !document.getElementById('picBox') && document.querySelector('[data-pic]').getAttribute('aria-expanded') === 'false' && PIC.url === null), `${L}: Image again closes the panel (and drops the image)`);
  // a record with a hidden hand gets no button
  await openBoard(page, { hands: { ...BOARD().hands, E: Array(13).fill('??') } });
  await sleep(100);
  check(await page.evaluate(() => !!document.getElementById('shareOne') && !document.querySelector('[data-pic]')), `${L}: no Image when a hand is hidden`);
  // History's records
  await page.evaluate(b => { closeModal(); Stats.list.push({ id: 'p:pic:2:x', date: Date.now(), seat: 'S', mode: 'practice', table: 'Practice', h: b, role: 'declarer', score: 650 }); Stats.record('p:pic:2:x'); }, BOARD());
  await page.waitForSelector('#modalRoot [data-pic]', { timeout: 3000 }).catch(() => { });
  await page.click('[data-pic]').catch(() => { });
  check(await page.waitForFunction(() => PIC.blob && PIC.h && PIC.h.board === 2, null, { timeout: 5000 }).then(() => true, () => false), `${L}: a History record has Image too`);
  await page.evaluate(() => closeModal());
  check(!errs.length, `${L}: no page errors ${errs.join(' | ')}`);
  await ctx.close();
}
// offline: the service worker keeps picture.js (CORE.push); offline, the record's Image works
{
  const osrv = await serve({ realConfig: true });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await ctx.route(/workers\.dev/, r => r.abort());
  const page = await ctx.newPage(); const errs = [];
  page.on('pageerror', e => errs.push(String(e)));
  await page.goto(osrv.base, { waitUntil: 'load' });
  await page.evaluate(() => navigator.serviceWorker.ready);
  const cached = await page.waitForFunction(async () => { for (const k of await caches.keys()) if (await (await caches.open(k)).match('js/min/picture.js')) return true; return false; }, null, { timeout: 30000, polling: 500 }).then(() => true, () => false);
  check(cached, 'offline: the service worker saved js/min/picture.js');
  await ctx.setOffline(true);
  await page.reload({ waitUntil: 'load' });
  await page.waitForFunction(() => typeof picModel === 'function', null, { timeout: 10000 });
  await page.tap('#practiceBtn');
  await page.waitForFunction(() => T && T.local);
  await page.evaluate(() => { for (const s of ['N', 'E', 'W']) if (T.seats[s]) T.seats[s].kind = 'human'; clearTimeout(robotTimer); });
  await openBoard(page);
  await page.waitForSelector('#modalRoot [data-pic]', { timeout: 5000 });
  await page.tap('[data-pic]');
  check(await page.waitForFunction(() => PIC.blob && document.getElementById('picImg').naturalWidth === 1440, null, { timeout: 10000 }).then(() => true, () => false), 'offline: the image is made');
  check(!errs.length, `offline: no page errors ${errs.join(' | ')}`);
  await ctx.close(); osrv.server.close();
}
await browser.close(); srv.server.close();
done();
