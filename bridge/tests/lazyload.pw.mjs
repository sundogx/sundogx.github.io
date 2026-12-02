// The practice screens index.html loads after the home page (feature: perf15): a tap on their button before the file
// has arrived still opens the screen once it has, exactly once. Each file is held back 2 s by the test server.
//   NODE_PATH=<dir with node_modules/playwright-core> node tests/lazyload.pw.mjs
import { chromium, serve, checks, sleep } from './lib/pw.mjs';
const LATE = /\/js\/min\/(card|flashcards|counting|scoring|defence|declarer)\.js$/;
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
await browser.close(); await srv.close();
C.done();
