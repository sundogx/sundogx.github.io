// Daily deals: a claim the server checks over several posts (round 32, chal35). The server answers 202 (pending)
// while its search goes on (src/daily.js); the page posts the board again at once, and marks it posted only on the
// final answer. Here the stand-in server answers 202 three times, then 200.
//   NODE_PATH=<dir with node_modules/playwright-core> node tests/dailypend35.pw.mjs [--headed]
import { chromium, args, serve, checks, sleep } from './lib/pw.mjs';
const A = args();
const posts = [];
const srv = await serve({
  route: async (p, req, res) => {
    if (p !== '/api/daily' || req.method !== 'POST') return false;
    let body = ''; for await (const c of req) body += c;
    posts.push(JSON.parse(body).board);
    const pend = posts.length <= 3;
    res.writeHead(pend ? 202 : 200, { 'content-type': 'application/json' }); res.end(pend ? '{"pending":true}' : '{"ok":true}');
    return true;
  },
});
const browser = await chromium.launch({ channel: 'chrome', headless: !A.headed });
const { check, done } = checks();
const ctx = await browser.newContext({ serviceWorkers: 'block' });
await ctx.addInitScript(() => { if (!localStorage.getItem('bt:me')) { localStorage.setItem('bt:me', JSON.stringify({ name: 'Dee', secret: 'dee-secret-0123456789' })); localStorage.setItem('bridge-prefs', JSON.stringify({ speed: 'fast' })); } });
const page = await ctx.newPage(); const errs = [];
page.on('pageerror', e => errs.push(String(e)));
page.on('console', m => { if (m.type() === 'error' && !/status of 404/.test(m.text())) errs.push(m.text()); });
await page.goto(srv.base); await page.waitForFunction(() => typeof me !== 'undefined' && me.id);
await page.evaluate(() => Daily.start());
let fin = false;
for (let i = 0; i < 400 && !fin; i++) {
  fin = await page.evaluate(() => {
    if (T.phase === 'done') return true;
    const ms = mySeat(T), ts = turnSeat(T);
    if (T.phase === 'auction' && ts === ms) doAct('call', 'P');
    if (T.phase === 'play' && !T.claim && ms !== dummySeat(T)) doAct('claim', 0, 13 - completedTricks(T.play).length);
    return false;
  });
  if (!fin) await sleep(300);
}
check(fin, 'board 1 finished');
for (let i = 0; i < 50 && posts.length < 4; i++) await sleep(100);
await sleep(500);
const st = await page.evaluate(() => ({ posted: (T.dailyPosted || {})[1] === true, toast: document.querySelector('#toast') ? document.querySelector('#toast').textContent : '' }));
check(posts.join() === '1,1,1,1', `posted again after each 202, then stopped (posts: ${posts.join()})`);
check(st.posted, 'marked posted after the 200');
check(!/not added/.test(st.toast), 'no "not added" message');
check(!errs.length, 'no page errors ' + errs.slice(0, 2).join(' | '));
await browser.close(); srv.close(); done();
