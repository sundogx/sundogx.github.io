// Going home (goHome: leaving a table, a table that closed, an update) closes every practice screen (round 25: drills,
// lead practice and bidding practice stayed up under the home screen, two screens at once; tests/soak.pw.mjs found it).
// Leaving a practice screen while its worker still loads its scripts is not an uncaught page error (round 25: the
// dropped worker's importScripts failed with no error handler left, so the error went to the page's window).
//   NODE_PATH=<dir with node_modules/playwright-core> node tests/screens.pw.mjs [--root=<bridge dir>]
import { chromium, serve, checks, sleep, args } from './lib/pw.mjs';
import path from 'node:path';
const A = args();
const srv = await serve({ ...(A.root ? { root: path.resolve(A.root) } : {}), delay: p => p.includes('/min/bidding') ? 150 : 0 }); // slow scripts: Leave lands mid-load
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const C = checks(), { check } = C;
try {
  const page = await browser.newPage(); const errs = []; page.on('pageerror', e => errs.push(String(e)));
  await page.addInitScript(() => { window.__we = []; addEventListener('error', e => __we.push(e.message + ' @' + (e.filename || '').split('/').pop())); });
  await page.goto(srv.base); await sleep(1000);
  for (const [btn, name] of [['#drillsBtn', 'drills'], ['#leadTrainerBtn', 'lead practice'], ['#bidPracticeBtn', 'bidding practice'], ['#flashBtn', 'flashcards'], ['#defenceBtn', 'defence']]) {
    await page.evaluate(b => document.querySelector(b).click(), btn); await sleep(800);
    await page.evaluate(() => goHome()); await sleep(300);
    const shown = await page.evaluate(() => [...document.querySelectorAll('main > section, main > div')].filter(e => !e.classList.contains('hidden') && e.offsetHeight > 0).map(e => e.id));
    check(shown.length === 1 && shown[0] === 'home', `${name}, then home: only the home screen shows (${shown.join(',')})`);
  }
  for (let i = 0; i < 12; i++) { await page.evaluate(() => document.querySelector('#leadTrainerBtn').click()); await sleep(40 + i * 15); await page.evaluate(() => { const l = document.querySelector('#ltLeave'); if (l) l.click(); }); await sleep(300); }
  await page.evaluate(() => document.querySelector('#leadTrainerBtn').click()); await sleep(800);
  await page.keyboard.press('Escape'); await sleep(300);
  const sh = await page.evaluate(() => [...document.querySelectorAll('main > section, main > div')].filter(e => !e.classList.contains('hidden') && e.offsetHeight > 0).map(e => e.id));
  check(sh.join() === 'home', `lead practice: Escape leaves, as on the other practice screens (${sh.join(',')})`);
  const we = await page.evaluate(() => __we);
  check(!we.length, `lead practice left 12 times as it starts: no uncaught errors on the page (${we.length}${we.length ? ': ' + we[0] : ''})`);
  check(!errs.length, 'no page errors ' + errs.join(' | '));
} finally { await browser.close(); srv.close(); C.done(); }
