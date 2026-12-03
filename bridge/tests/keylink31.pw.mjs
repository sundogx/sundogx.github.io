// "Play as me on another device" link (#key=...) opened in a tab with an online table open (round 31): when you cancel
// the "play as a different player?" question, or the link is your own, the address keeps the table's #CODE (it was
// cleared to the bare page, so a reload or a copied address no longer led back to the table). Accepting keeps it too.
//   npx wrangler dev --port 8876 --var TEST_TIME_SCALE:0.0167 --var ROBOT_DELAY_SCALE:0.3
//   NODE_PATH=<dir with node_modules/playwright-core> node tests/keylink31.pw.mjs http://localhost:8876/
import { chromium, checks, sleep } from './lib/pw.mjs';
const BASE = (process.argv[2] || 'http://localhost:8876/').replace(/\/?$/, '/');
const b = await chromium.launch({ channel: 'chrome', headless: !process.env.HEADED });
const C = checks(), { check } = C;
try {
  const ctx = await b.newContext({ serviceWorkers: 'block', viewport: { width: 1280, height: 800 } });
  await ctx.route('**/config.js', r => r.fulfill({ status: 200, contentType: 'text/javascript', body: "window.BRIDGE_API = '';" }));
  await ctx.addInitScript(() => { if (!localStorage.getItem('bt:me')) localStorage.setItem('bt:me', JSON.stringify({ name: 'Keylink', secret: 'cd'.repeat(16) })); });
  const page = await ctx.newPage(); const errs = []; page.on('pageerror', e => errs.push(String(e)));
  let answer = false; page.on('dialog', d => (answer ? d.accept() : d.dismiss()));
  await page.goto(BASE); await sleep(800);
  await page.click('#createBtn'); await page.waitForFunction(() => T && !T.local && Net.gotState && Net.code, null, { timeout: 20000 });
  const code = await page.evaluate(() => Net.code);
  const hashAfter = async key => { await page.evaluate(k => { location.hash = '#key=' + k + '&name=Other'; }, key); await sleep(700); return page.evaluate(() => location.hash); };
  check(await hashAfter('ab'.repeat(16)) === '#' + code, `cancelled: the address keeps #${code} (${await page.evaluate(() => location.hash)})`);
  check(await page.evaluate(() => me.secret) === 'cd'.repeat(16), 'cancelled: the identity is unchanged');
  check(await hashAfter('cd'.repeat(16)) === '#' + code, `your own link: the address keeps #${code} (${await page.evaluate(() => location.hash)})`);
  answer = true;
  check(await hashAfter('ef'.repeat(16)) === '#' + code, `accepted: the address keeps #${code} (${await page.evaluate(() => location.hash)})`);
  check(await page.evaluate(() => me.secret) === 'ef'.repeat(16), 'accepted: the identity is the link\'s');
  check(!errs.length, 'no page errors ' + errs.join(' | '));
  await page.evaluate(() => doAct('close')).catch(() => { });
} finally { await b.close(); C.done(); }
