// The practice screens index.html loads after the home page (feature: perf15): a tap on their button before the file
// has arrived still opens the screen once it has, exactly once. Each file is held back 2 s by the test server.
//   NODE_PATH=<dir with node_modules/playwright-core> node tests/lazyload.pw.mjs
import { chromium, serve, checks, sleep } from './lib/pw.mjs';
const LATE = /\/js\/min\/(card|flashcards|counting|scoring|defence|declarer|explorer|bidpractice|conventions|progress|bidreview)\.js$/;
const srv = await serve({ delay: p => LATE.test(p) ? 2000 : 0 }), BASE = srv.base;
const browser = await chromium.launch({ channel: 'chrome' });
const C = checks(), { check } = C;
for (const [btn, id, fn, state] of [['countingBtn', 'counting', 'startCounting', 'CT'], ['scoringBtn', 'scoring', 'startScoring', 'SQ'], ['defenceBtn', 'defence', 'startDefence', 'DF'], ['declarerBtn', 'declarer', 'startDeclarer', 'DC'], ['flashBtn', 'flashcards', 'startFlashcards', 'FC']]) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  const page = await ctx.newPage(); const errs = [];
  page.on('pageerror', e => errs.push(String(e)));
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  check(await page.evaluate(f => typeof window[f] !== 'function', fn), `${id}: not loaded yet at DOMContentLoaded`);
  await page.evaluate(b => document.getElementById(b).click(), btn);
  await page.waitForFunction(i => { const e = document.getElementById(i); return e && !e.classList.contains('hidden'); }, id, { timeout: 15000 }).catch(() => { });
  check(await page.evaluate(i => { const e = document.getElementById(i); return !!e && !e.classList.contains('hidden') && document.getElementById('home').classList.contains('hidden'); }, id), `${id}: an early tap opens it once loaded`);
  check(await page.evaluate(s => eval(`typeof ${s} !== 'undefined' && ${s}.on`), state), `${id}: running`);
  await page.waitForLoadState('load'); await sleep(300);
  check(!errs.length, `${id}: no page errors ${errs.join(' | ')}`);
  await ctx.close();
}
// round 29: conventions.js, bidreview.js and progress.js load after the load event (each held back 2 s here too): the
// load event doesn't wait for them, the home count is there at DOMContentLoaded (js/stats.js), an early tap on
// Conventions or Your progress loads that file at once and opens it once
for (const [btn, check1, name] of [['convBtn', () => typeof BP !== 'undefined' && BP.on && !!BP.conv, 'conventions'], ['progBtn', () => !!document.querySelector('.pgbox'), 'progress']]) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  const page = await ctx.newPage(); const errs = [], asked = [];
  page.on('pageerror', e => errs.push(String(e)));
  page.on('request', r => { const m = /js\/min\/(conventions|progress|bidreview)\.js/.exec(r.url()); if (m) asked.push(m[1]); });
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  check(await page.evaluate(() => /^\d+\/\d+$/.test(document.querySelector('#progBtn .pc-n').textContent)), `${name}: home count filled at DOMContentLoaded (${await page.evaluate(() => document.querySelector('#progBtn .pc-n').textContent)})`);
  check(!asked.length, `${name}: the three late files not asked for before the tap (${asked.join(',')})`);
  await page.evaluate(b => document.getElementById(b).click(), btn);
  await sleep(100);
  check(asked.length === 1 && asked[0] === name, `${name}: the tap asks for its file at once (${asked.join(',')})`);
  await page.waitForFunction(check1, null, { timeout: 15000 }).catch(() => { });
  check(await page.evaluate(check1), `${name}: an early tap opens it once loaded`);
  await page.waitForLoadState('load'); await sleep(2600);
  check(await page.evaluate(() => typeof Conv !== 'undefined' && typeof BidReview !== 'undefined' && typeof Progress !== 'undefined'), `${name}: all three loaded after the load event`);
  check(!errs.length, `${name}: no page errors ${errs.join(' | ')}`);
  await ctx.close();
}
{
  const ctx = await browser.newContext({ serviceWorkers: 'block' });
  const page = await ctx.newPage();
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  const counting = page.locator('#countingBtn');
  await counting.press('Enter');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => typeof startCounting === 'function');
  await sleep(50);
  check(await page.locator('#home').isVisible(), 'Escape cancels an early request to open Counting');
  await counting.click({ timeout: 3000 }).catch(() => { });
  check(await page.locator('#counting').isVisible(), 'Counting can still open normally after the cancelled request');
  await ctx.close();
}
{
  const ctx = await browser.newContext({ serviceWorkers: 'block' });
  const page = await ctx.newPage();
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => showOptions());
  await page.locator('#modalRoot [data-syscard]').click();
  await page.locator('#modalRoot .modal').click({ position: { x: 2, y: 2 } });
  await page.waitForFunction(() => typeof showSystemCard === 'function');
  await sleep(50);
  check(await page.locator('#modalRoot .modal').count() === 0, 'dismissing Options keeps a late System Card from reopening it');
  await ctx.close();
}
{
  const ctx = await browser.newContext({ serviceWorkers: 'block' });
  const page = await ctx.newPage();
  await ctx.route('**/js/min/progress.js', route => route.abort('connectionreset'), { times: 1 });
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await page.locator('#progBtn').click();
  const retry = page.getByText('Could not load that screen. Choose it again to retry.', { exact: true });
  await retry.waitFor({ timeout: 4000 }).catch(() => { });
  check(await retry.isVisible(), 'a failed request gives feedback when the user asked to open the screen');
  if (!(await page.locator('.pgbox').isVisible())) await page.locator('#progBtn').click({ timeout: 3000 }).catch(() => { });
  await page.locator('.pgbox').waitFor({ timeout: 6000 }).catch(() => { });
  check(await page.locator('.pgbox').isVisible(), 'tapping the action again opens Your progress');
  await ctx.close();
}
// round 38: Bidding practice (home) and the Bidding explorer (the table's tools) load on first tap too; the bx* screen
// helpers they share stay in js/bx.js, loaded with the page
for (const [name, open, sel, id, on] of [['bidpractice', null, '#bidPracticeBtn', 'bidPractice', 'BP'], ['explorer', () => startPractice(false), '[data-explorer]', 'explorer', 'EX']]) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  const page = await ctx.newPage(); const errs = [];
  page.on('pageerror', e => errs.push(String(e)));
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  check(await page.evaluate(() => typeof bxOpenScreen === 'function' && typeof bxHideScreens === 'function'), `${name}: the bx helpers are there at DOMContentLoaded`);
  if (open) { await page.waitForFunction(() => typeof startPractice === 'function'); await page.evaluate(open); await page.locator('#tableView').waitFor(); }
  const early = await page.evaluate(n => typeof window[n] !== 'function', name === 'explorer' ? 'startExplorer' : 'startBidPractice');
  await page.evaluate(s => document.querySelector(s).click(), sel);
  await page.waitForFunction(i => { const e = document.getElementById(i); return e && !e.classList.contains('hidden'); }, id, { timeout: 15000 }).catch(() => { });
  check(early && await page.evaluate(([i, s]) => !!document.getElementById(i) && !document.getElementById(i).classList.contains('hidden') && eval(s).on, [id, on]), `${name}: an early tap opens it once loaded (not loaded at the tap: ${early})`);
  await page.waitForLoadState('load'); await sleep(2600);
  check(!errs.length, `${name}: no page errors ${errs.join(' | ')}`);
  await ctx.close();
}
// conventions.js wraps Bidding practice's functions whichever of the two files runs first: here bidpractice.js last
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  const page = await ctx.newPage(); const errs = [];
  page.on('pageerror', e => errs.push(String(e)));
  await ctx.route('**/js/min/bidpractice.js', async route => { await sleep(3000); route.continue(); });
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => document.getElementById('convBtn').click());
  await page.waitForFunction(() => typeof BP !== 'undefined' && BP.on && !!BP.conv, null, { timeout: 15000 }).catch(() => { });
  check(await page.evaluate(() => typeof BP !== 'undefined' && BP.on && !!BP.conv && Conv.hooked && /Conv\.settle/.test(String(bpNext))), 'Conventions opens and wraps Bidding practice when bidpractice.js runs last');
  check(!errs.length, `conventions first: no page errors ${errs.join(' | ')}`);
  await ctx.close();
}
// round 39: Your progress's Practise links go through the loader (lazyOpen): each screen's file is held back until
// after the tap; the tap closes the window and the screen opens once the file has run (Conventions waits for
// bidpractice.js too)
for (const [fn, files, on] of [['startBidPractice', ['bidpractice'], 'BP.on && !BP.conv'], ['startConventions', ['bidpractice', 'conventions'], 'BP.on && !!BP.conv'],
  ['startFlashcards', ['flashcards'], 'FC.on'], ['startLeadTrainer', ['leadtrainer'], 'LT.on'], ['startCounting', ['counting'], 'CT.on'],
  ['startDefence', ['defence'], 'DF.on'], ['startDeclarer', ['declarer'], 'DC.on'], ['startScoring', ['scoring'], 'SQ.on'], ['startHandEval', ['handeval'], 'HE.on']]) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  const page = await ctx.newPage(); const errs = [];
  page.on('pageerror', e => errs.push(String(e)));
  let release; const gate = new Promise(r => { release = r; });
  for (const f of files) await ctx.route(`**/js/min/${f}.js`, async route => { await gate; route.continue(); });
  await page.addInitScript(() => {
    const d = new Date(), k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`, c = [3, 4];
    localStorage.setItem('bridge-prog', JSON.stringify({ v: 1, goal: 10, days: { [k]: { bid: c, conv: c, fc: c, mist: c, lead: c, count: c, def: c, decl: c, score: c, eval: c } } }));
  });
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => document.getElementById('progBtn').click());
  const go = page.locator(`.pgbox [data-proggo="${fn}"]`);
  await go.waitFor({ timeout: 15000 }).catch(() => { });
  check(await page.evaluate(f => typeof window[f] !== 'function', fn), `progress ${fn}: not loaded at the tap`);
  await go.click({ timeout: 3000 }).catch(() => { });
  await sleep(300);
  check(await page.locator('.pgbox').count() === 0 && !(await page.evaluate(s => { try { return !!eval(s); } catch (e) { return false; } }, on)), `progress ${fn}: the tap closes the window; the screen waits for its file`);
  release();
  await page.waitForFunction(s => { try { return !!eval(s); } catch (e) { return false; } }, on, { timeout: 15000 }).catch(() => { });
  check(await page.evaluate(s => { try { return !!eval(s); } catch (e) { return false; } }, on), `progress ${fn}: Practise opens it once its file has run`);
  check(await page.locator('#home').isHidden(), `progress ${fn}: home hidden`);
  await page.waitForLoadState('load'); await sleep(300);
  check(!errs.length, `progress ${fn}: no page errors ${errs.join(' | ')}`);
  await ctx.close();
}
// a Practise request is cancelled as a tap's is (Escape here)
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  const page = await ctx.newPage();
  let release; const gate = new Promise(r => { release = r; });
  await ctx.route('**/js/min/bidpractice.js', async route => { await gate; route.continue(); });
  await page.addInitScript(() => {
    const d = new Date(), k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    localStorage.setItem('bridge-prog', JSON.stringify({ v: 1, goal: 10, days: { [k]: { bid: [3, 4] } } }));
  });
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => document.getElementById('progBtn').click());
  await page.locator('.pgbox [data-proggo="startBidPractice"]').click({ timeout: 15000 }).catch(() => { });
  await page.keyboard.press('Escape');
  release();
  await page.waitForFunction(() => typeof startBidPractice === 'function', null, { timeout: 15000 }).catch(() => { });
  await sleep(100);
  check(await page.locator('#home').isVisible() && !(await page.evaluate(() => typeof BP !== 'undefined' && BP.on)), 'Escape cancels a Practise request made before its file ran');
  await ctx.close();
}
// round 45: js/leaks.js (History's "Where the IMPs went", read by Your progress too) loads after the page. Held back
// here until after each entry point's tap: History (Options), ‹ History (a hand record) and Your progress. The tap asks
// for the file at once; the History window draws an empty box that the file fills when it has run.
const leakRec = () => {
  const D = 864e5, hands = deal(), mk = (back, role) => ({ id: 'p:lz:' + back + role, date: Date.now() - back * D, seat: 'S', mode: 'practice', role, score: 0, parImps: 0,
    par: { ns: 0, c: null, ddT: 9 }, rv: { v: 1, decl: back ? 1 : 0, def: 0, lead: 0 },
    h: { board: 1, contract: { level: 3, strain: 'N', declarer: 'S', doubled: 0 }, dealer: 'S', declTricks: 9, vul: 'None', scoreNS: 0, hands, auction: [], tricks: [{ cards: [{ seat: 'W', card: hands.W[0] }] }] } });
  Stats.list.push(mk(0, 'declarer'), mk(1, 'declarer'));
};
for (const via of ['history', 'histback', 'progress']) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  const page = await ctx.newPage(); const errs = [], asked = [];
  page.on('pageerror', e => errs.push(String(e.stack || e).split('\n').slice(0, 3).join(' ')));
  page.on('request', r => { if (/js\/min\/leaks\.js/.test(r.url())) asked.push(r.url()); });
  let release; const gate = new Promise(r => { release = r; });
  await ctx.route('**/js/min/leaks.js', async route => { await gate; route.continue(); });
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof Stats !== 'undefined' && typeof showOptions === 'function');
  await page.evaluate(() => Stats.open());
  await page.evaluate(leakRec);
  check(await page.evaluate(() => typeof Leaks === 'undefined' && typeof leaksFill === 'undefined'), `leaks ${via}: not loaded at DOMContentLoaded`);
  check(!asked.length, `leaks ${via}: not asked for before the tap`);
  if (via === 'progress') {
    await page.evaluate(() => document.getElementById('progBtn').click());
    await sleep(100);
    check(asked.length === 1, `leaks ${via}: the tap asks for js/leaks.js at once (${asked.length})`);
    await sleep(2500); release();
    await page.locator('.pgbox').waitFor({ timeout: 15000 }).catch(() => { });
    check(await page.locator('.pgbox').isVisible() && await page.evaluate(() => typeof Leaks !== 'undefined'), `leaks ${via}: Your progress opens once both files have run`);
  } else {
    await page.evaluate(() => showOptions());
    await page.locator('#modalRoot [data-history]').click();
    await sleep(100);
    check(asked.length === 1, `leaks ${via}: the History tap asks for js/leaks.js at once (${asked.length})`);
    await page.locator('#leakBox').waitFor({ state: 'attached', timeout: 15000 }).catch(() => { });
    check(await page.evaluate(() => { const b = document.getElementById('leakBox'); return !!b && !b.firstChild; }), `leaks ${via}: History opens at once with an empty box`);
    if (via === 'histback') {
      await page.locator('#modalRoot [data-histrec]').first().click();
      await page.locator('[data-histback]').click({ timeout: 15000 }).catch(() => { });
      await page.locator('#leakBox').waitFor({ state: 'attached', timeout: 15000 }).catch(() => { });
      check(await page.evaluate(() => typeof Leaks === 'undefined' && !!document.getElementById('leakBox')), `leaks ${via}: ‹ History reopens it before the file has run`);
    }
    release();
    await page.locator('#leakBox details.leaks').waitFor({ timeout: 15000 }).catch(() => { });
    check(await page.locator('#leakBox details.leaks').isVisible(), `leaks ${via}: the box is filled once the file has run`);
    check(await page.locator('#leakBox details.leaks').count() === 1 && await page.locator('#modalRoot .modal').count() === 1, `leaks ${via}: one window, one box`);
  }
  await page.waitForLoadState('load'); await sleep(300);
  check(asked.length === 1, `leaks ${via}: loaded once (${asked.length})`);
  check(!errs.length, `leaks ${via}: no page errors ${errs.join(' | ')}`);
  await ctx.close();
}
// round 45: js/challenge.js loads after the page too: an early tap on Challenge a friend (held back here) asks for it
// at once and opens the window once it has run; a #ch= link asks for it before the load event and is read once it has run
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  const page = await ctx.newPage(); const errs = [], asked = [];
  page.on('pageerror', e => errs.push(String(e)));
  page.on('request', r => { if (/js\/min\/challenge\.js/.test(r.url())) asked.push(r.url()); });
  let release; const gate = new Promise(r => { release = r; });
  await ctx.route('**/js/min/challenge.js', async route => { await gate; route.continue(); });
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  check(await page.evaluate(() => typeof Chal === 'undefined') && !asked.length, 'challenge: not loaded or asked for at DOMContentLoaded');
  await page.evaluate(() => document.getElementById('chalBtn').click());
  await sleep(100);
  check(asked.length === 1, `challenge: the tap asks for its file at once (${asked.length})`);
  await sleep(1500); release();
  await page.locator('#chNew').waitFor({ timeout: 15000 }).catch(() => { });
  check(await page.locator('#chNew').isVisible() && await page.locator('#modalRoot .modal').count() === 1, 'challenge: an early tap opens the window once, when the file has run');
  await page.waitForLoadState('load'); await sleep(300);
  check(asked.length === 1 && !errs.length, `challenge: loaded once, no page errors ${errs.join(' | ')}`);
  await ctx.close();
}
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  const page = await ctx.newPage(); const errs = [], asked = [];
  page.on('pageerror', e => errs.push(String(e)));
  page.on('request', r => { if (/js\/min\/challenge\.js/.test(r.url())) asked.push(r.url()); });
  let release; const gate = new Promise(r => { release = r; });
  await ctx.route('**/js/min/challenge.js', async route => { await gate; route.continue(); });
  await page.goto(BASE + '#ch=zz', { waitUntil: 'domcontentloaded' });
  await sleep(100);
  check(asked.length === 1 && await page.evaluate(() => typeof Chal === 'undefined'), `challenge link: the file is asked for at once (${asked.length})`);
  await sleep(1500); release();
  await page.waitForFunction(() => location.hash === '', null, { timeout: 15000 }).catch(() => { });
  check(await page.evaluate(() => typeof Chal !== 'undefined' && location.hash === ''), 'challenge link: read once the file has run');
  await page.waitForLoadState('load'); await sleep(300);
  check(asked.length === 1 && !errs.length, `challenge link: loaded once, no page errors ${errs.join(' | ')}`);
  await ctx.close();
}
// round 45: js/share.js (deal links and import) loads after the page: held back here, an early tap on Import a deal
// (Options) or on a hand record's Copy link asks for it at once and finishes once it has run; a #deal= link asks at once
const shareBoard = () => {
  const H = (sp, he, di, cl) => [...sp].map(r => 'S' + r).concat([...he].map(r => 'H' + r), [...di].map(r => 'D' + r), [...cl].map(r => 'C' + r));
  const hands = { N: H('KQ4', 'A72', 'KJ53', '962'), E: H('83', 'KQJ6', 'Q982', 'KT4'), S: H('AJT952', '84', 'A6', 'AQ5'), W: H('76', 'T953', 'T74', 'J873') };
  const auction = ['P', '1S', 'P', '2D', 'P', '2S', 'P', '4S', 'P', 'P', 'P'].map((call, i) => ({ call, by: ['E', 'S', 'W', 'N'][i % 4] }));
  closeModal(); T.history.push({ board: 2, dealer: 'E', vul: 'NS', hands, auction, contract: { level: 4, strain: 'S', declarer: 'S', doubled: 0 }, declTricks: 11, scoreNS: 650, tricks: [{ leader: 'W', cards: [{ seat: 'W', card: 'H3' }] }] });
  showRecord(T.history.length - 1);
};
for (const via of ['import', 'copy', 'link']) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block', permissions: ['clipboard-read', 'clipboard-write'] });
  const page = await ctx.newPage(); const errs = [], asked = [];
  page.on('pageerror', e => errs.push(String(e.stack || e).split('\n').slice(0, 2).join(' ')));
  page.on('request', r => { if (/js\/min\/share\.js/.test(r.url())) asked.push(r.url()); });
  let release; const gate = new Promise(r => { release = r; });
  await ctx.route('**/js/min/share.js', async route => { await gate; route.continue(); });
  await page.goto(BASE + (via === 'link' ? '#deal=zz' : ''), { waitUntil: 'domcontentloaded' });
  await sleep(100);
  check(await page.evaluate(() => typeof shareURL === 'undefined'), `share ${via}: not loaded at DOMContentLoaded`);
  if (via === 'link') {
    check(asked.length === 1, `share link: the file is asked for at once (${asked.length})`);
    await sleep(1500); release();
    await page.locator('.toast', { hasText: 'That deal link is damaged' }).waitFor({ timeout: 15000 }).catch(() => { });
    check(await page.locator('.toast', { hasText: 'That deal link is damaged' }).isVisible(), 'share link: read once the file has run');
  } else {
    check(!asked.length, `share ${via}: not asked for before the tap`);
    await page.waitForFunction(() => typeof startPractice === 'function' && typeof showOptions === 'function');
    if (via === 'import') {
      await page.evaluate(() => showOptions());
      await page.locator('#modalRoot [data-import]').click();
    } else {
      await page.evaluate(() => { Prefs.speed = 'slow'; startPractice(false); });
      await page.waitForFunction(() => T && T.local);
      await page.evaluate(() => { for (const s of ['N', 'E', 'W']) if (T.seats[s]) T.seats[s].kind = 'human'; clearTimeout(robotTimer); });
      await page.evaluate(shareBoard);
      await page.locator('#shareOne').click();
    }
    await sleep(100);
    check(asked.length === 1, `share ${via}: the tap asks for js/share.js at once (${asked.length})`);
    await sleep(1500); release();
    if (via === 'import') {
      await page.locator('#shText').waitFor({ timeout: 15000 }).catch(() => { });
      check(await page.locator('#shText').isVisible() && await page.locator('#modalRoot .modal').count() === 1, 'share import: an early tap opens Import a deal once the file has run');
    } else {
      await page.locator('.toast', { hasText: 'Copied' }).waitFor({ timeout: 15000 }).catch(() => { });
      const clip = await page.evaluate(() => navigator.clipboard.readText()).catch(() => '');
      check(/#deal=/.test(clip), `share copy: an early tap copies the link once the file has run (${clip.slice(-30)})`);
    }
  }
  await page.waitForLoadState('load'); await sleep(300);
  check(asked.length === 1 && !errs.length, `share ${via}: loaded once, no page errors ${errs.join(' | ')}`);
  await ctx.close();
}
await browser.close(); await srv.close();
C.done();
