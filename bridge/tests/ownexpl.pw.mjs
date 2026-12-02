// Own calls with a robot partner: each of South's calls shows (title / tap) what the robots' 2/1 system reads it as.
//   node tests/ownexpl.pw.mjs
import { chromium, args, serve, checks, sleep } from './lib/pw.mjs';
const A = args();
const phone = false;
const want = n => !A.only || A.only.split(',').includes(String(n));
const srv = await serve(), BASE = srv.base;
const browser = await chromium.launch({ channel: 'chrome', headless: !A.headed });
const C = checks(), { check } = C;
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: 'block' });
const page = await ctx.newPage(); const errs = [];
page.on('pageerror', e => errs.push(String(e)));
await page.goto(BASE); await sleep(600);
await page.click('#practiceBtn'); 
let mine = 0;
for (let k = 0; k < 120 && mine < 3; k++) {
  await sleep(250);
  const s = await page.evaluate(() => T && { phase: T.phase, turn: turnSeat(T), n: T.auction.length });
  if (!s || s.phase !== 'auction') { if (s && s.phase !== 'auction' && mine) break; continue; }
  if (s.turn !== 'S') continue;
  if (mine === 0) {
    await page.click('#bbLevels [data-level]:not([disabled])'); await sleep(150);
    await page.click('#bidArea [data-strain]:not([disabled])'); await sleep(150);
  } else { await page.click('#bidArea [data-call="P"]').catch(() => { }); await sleep(150); }
  await page.click('[data-confirmcall]', { timeout: 800 }).catch(() => { });
  mine++;
}
await sleep(400);
const cells = await page.evaluate(() => { const out = []; T.auction.forEach((a, i) => { if (a.by !== 'S') return; const c = document.querySelector(`#pane-auction .agrid [data-ai="${i}"]`) || document.querySelector(`.agrid [data-ai="${i}"]`); out.push({ call: a.call, t: c ? c.getAttribute('title') : null }); }); return out; });
console.log(JSON.stringify(cells));
const bid = cells.find(c => /^[1-7]/.test(c.call));
check(bid && bid.t && bid.t.startsWith('Your robot partner reads this as:'), `South's bid ${bid && bid.call} is explained: ${bid && bid.t}`);
const opp = await page.evaluate(() => [...document.querySelectorAll('.agrid [title]')].map(e => e.getAttribute('title')).filter(t => /Your robot partner/.test(t)).length);
check(opp === cells.filter(c => c.t).length, 'only South\'s calls carry the partner reading');
check(!errs.length, 'no page errors ' + errs.join(' / '));
await browser.close(); await srv.close(); process.exit(C.done() ? 1 : 0);
