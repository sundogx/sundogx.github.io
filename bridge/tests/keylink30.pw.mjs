// "Play as me on another device" link (#key=...) opened in a tab with a practice table open (round 30): the device
// takes the other identity, and the practice table keeps you in your seat. Before, the seat kept the old identity, so
// you were no longer seated: the bidding box showed but nothing could be bid and the board waited for ever.
//   NODE_PATH=<dir with node_modules/playwright-core> node tests/keylink30.pw.mjs
import { chromium, serve, checks, sleep } from './lib/pw.mjs';
const srv = await serve(); const b = await chromium.launch({ channel: 'chrome', headless: !process.env.HEADED });
const C = checks(), { check } = C;
try {
  const page = await b.newPage({ viewport: { width: 1280, height: 800 } });
  const errs = []; page.on('pageerror', e => errs.push(String(e))); page.on('dialog', d => d.accept());
  await page.goto(srv.base); await sleep(1000);
  await page.click('#practiceBtn');
  await page.waitForFunction(() => T && T.phase === 'auction' && isMyTurn(T), null, { timeout: 15000 });
  const before = await page.evaluate(() => [me.id, T.auction.length]);
  await page.evaluate(() => { location.hash = '#key=' + 'ab'.repeat(16) + '&name=Other'; });
  await page.waitForFunction(id => me.id !== id, before[0], { timeout: 5000 });
  await sleep(300);
  check(await page.evaluate(() => mySeat(T) === 'S' && isMyTurn(T)), 'after the link the practice table still has you in South, to bid');
  await page.click('#bidArea:not(.hidden) [data-call="P"]'); await sleep(500);
  check(await page.evaluate(n => T.auction.length > n && T.auction[n].by === 'S', before[1]), 'your pass is taken');
  await page.click('#leaveBtn'); await sleep(500); await page.click('#practiceBtn'); await sleep(1000);
  check(await page.evaluate(() => mySeat(T) === 'S'), 'Continue practice still seats you');
  check(!errs.length, 'no page errors ' + errs.join(' | '));
} finally { await b.close(); srv.close(); C.done(); }
