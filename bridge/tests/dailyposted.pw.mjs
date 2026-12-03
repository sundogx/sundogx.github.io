// Daily deals: a board's result is posted once (round 27, qa27). The page marked a board as posted on the table object
// the post started from; when Next was pressed while the post was on its way (the table is copied on every move), the
// mark landed on the old copy, so the page posted the board again (the server answers 409 "already played", a console
// error), seen in online-client.pw.mjs's daily check. Here the server is the test: it holds the first answer until the
// next board has been dealt.
//   NODE_PATH=<dir with node_modules/playwright-core> node tests/dailyposted.pw.mjs [--headed]
import { chromium, args, serve, checks, sleep } from './lib/pw.mjs';
const A = args();
const posts = []; let release = null; const held = new Promise(r => { release = r; });
const srv = await serve({
  route: async (p, req, res) => {
    if (p !== '/api/daily' || req.method !== 'POST') return false;
    let body = ''; for await (const c of req) body += c;
    const b = JSON.parse(body).board; posts.push(b);
    if (posts.length === 1) await held;
    res.writeHead(200, { 'content-type': 'application/json' }); res.end('{}');
    return true;
  },
});
const browser = await chromium.launch({ channel: 'chrome', headless: !A.headed });
const { check, done } = checks();
const ctx = await browser.newContext({ serviceWorkers: 'block' });
await ctx.addInitScript(() => { if (!localStorage.getItem('bt:me')) { localStorage.setItem('bt:me', JSON.stringify({ name: 'Dee', secret: 'dee-secret-0123456789' })); localStorage.setItem('bridge-prefs', JSON.stringify({ speed: 'fast' })); } });
const page = await ctx.newPage(); const errs = [];
page.on('pageerror', e => errs.push(String(e)));
page.on('console', m => { if (m.type() === 'error' && !/status of 404/.test(m.text())) errs.push(m.text()); }); // (404: no lobby here)
await page.goto(srv.base); await page.waitForFunction(() => typeof me !== 'undefined' && me.id);
await page.evaluate(() => Daily.start());
// South passes; in the play South (not dummy) concedes the rest, so a board ends quickly
const finish = async () => {
  for (let i = 0; i < 400; i++) {
    const d = await page.evaluate(() => {
      if (T.phase === 'done') return true;
      const ms = mySeat(T), ts = turnSeat(T);
      if (T.phase === 'auction' && ts === ms) doAct('call', 'P');
      if (T.phase === 'play' && !T.claim && ms !== dummySeat(T)) doAct('claim', 0, 13 - completedTricks(T.play).length);
      return false;
    });
    if (d) return true;
    await sleep(300);
  }
  return false;
};
check(await finish(), 'board 1 finished');
for (let i = 0; i < 50 && !posts.length; i++) await sleep(100);
check(posts.join() === '1', `board 1 posted (${posts.join()})`);
await page.evaluate(() => doAct('next')); await sleep(300); // Next while the post is on its way
release(); await sleep(1500);
const st = await page.evaluate(() => ({ live: (T.dailyPosted || {})[1] === true, saved: (Daily.saved().dailyPosted || {})[1] === true, board: T.board }));
check(st.board === 2 && st.live && st.saved, `the answer came after Next: board 1 marked posted on the table on screen and the saved one ${JSON.stringify(st)}`);
check(posts.join() === '1', `board 1 not posted again (posts: ${posts.join()})`);
check(await finish(), 'board 2 finished');
await sleep(1500);
await page.evaluate(() => goHome()); await sleep(800);
check(posts.join() === '1,2', `then board 2 posted once, board 1 not again (posts: ${posts.join()})`);
check(!errs.length, 'no page errors ' + errs.slice(0, 2).join(' | '));
await browser.close(); srv.close(); done();
