// Hand evaluation (js/handeval.js), keyboard (round 31): a number typed and then Enter (as in any form) answers one
// question, not two. The typed answer moves the focus to the next question's first pad button ("0"), so the Enter
// pressed it and answered 0 (or Balanced, or Pass) to the next question as well. Also Enter right after one digit
// answers that digit at once (instead of waiting for a second digit).
//   NODE_PATH=<dir with node_modules/playwright-core> node tests/heenter31.pw.mjs
import { chromium, serve, checks, sleep } from './lib/pw.mjs';
const srv = await serve(); const b = await chromium.launch({ channel: 'chrome', headless: !process.env.HEADED });
const C = checks(), { check } = C;
try {
  const page = await b.newPage({ viewport: { width: 1280, height: 800 } });
  const errs = []; page.on('pageerror', e => errs.push(String(e)));
  await page.addInitScript(() => localStorage.removeItem('bridge-he'));
  await page.goto(srv.base, { waitUntil: 'load' });
  await page.waitForFunction(() => typeof startHandEval === 'function', null, { timeout: 10000 });
  await page.evaluate(() => startHandEval()); await sleep(300);
  const got = () => page.evaluate(() => HE.got.map(g => g.k + '=' + g.v).join(' '));
  // "4" answers at once (40 is over the pad), then Enter
  await page.keyboard.press('4'); await sleep(100); await page.keyboard.press('Enter'); await sleep(200);
  check(await got() === 'hcp=4', `"4" then Enter answers only the points question (${await got()})`);
  // losers: "1" waits for a second digit; Enter answers 1 at once, and only that
  await page.keyboard.press('1'); await sleep(100); await page.keyboard.press('Enter'); await sleep(200);
  check(await got() === 'hcp=4 ltc=1', `"1" then Enter answers 1 losers, nothing more (${await got()})`);
  // shape: "B" then Enter
  await page.keyboard.press('b'); await sleep(100); await page.keyboard.press('Enter'); await sleep(200);
  check(await got() === 'hcp=4 ltc=1 shape=bal', `"B" then Enter answers only the shape (${await got()})`);
  // a later, deliberate Enter on the focused pad button still answers (keyboard users tab to a button)
  await sleep(1200); await page.keyboard.press('Enter'); await sleep(200);
  check(/start=0$/.test(await got()), `a later Enter on the focused button answers (${await got()})`);
  // the last answer typed (P for the opening) and Enter: the hand's summary stays (Enter had pressed Next hand)
  await page.keyboard.press('p'); await sleep(100); await page.keyboard.press('Enter'); await sleep(200);
  check(await page.evaluate(() => HE.got.length === 5 && !!document.querySelector('#heQ [data-henext]')), `"P" then Enter keeps the hand's summary (${await got()})`);
  check(!errs.length, 'no page errors ' + errs.join(' | '));
} finally { await b.close(); srv.close(); C.done(); }
