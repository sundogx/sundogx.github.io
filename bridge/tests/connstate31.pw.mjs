// An online table's "Reconnecting…" and "2 watching" stay readable in the top bar (round 31). Round 30 (qa30) let every
// .code span in the table's bar (the table code, the watchers and the connection state) shrink to the room left over,
// cut short with an ellipsis, so on a phone during play "Reconnecting…" could shrink to a few letters or nothing.
// Also the practice table's title at 561-860 px, which a first version of the fix cut to 34 px.
//   npx wrangler dev --port 8876 --var TEST_TIME_SCALE:0.0167 --var ROBOT_DELAY_SCALE:0.3
//   NODE_PATH=<dir with node_modules/playwright-core> node tests/connstate31.pw.mjs http://localhost:8876/
import { chromium, checks, sleep } from './lib/pw.mjs';
const BASE = (process.argv[2] || 'http://localhost:8876/').replace(/\/?$/, '/');
const b = await chromium.launch({ channel: 'chrome', headless: !process.env.HEADED });
const C = checks(), { check } = C;
try {
  // and a practice table's title keeps its own row at 561-860 px (style.css: the shrinking rule must not outweigh it)
  for (const w of [600, 700, 860]) {
    const ctx = await b.newContext({ serviceWorkers: 'block', viewport: { width: w, height: 900 } });
    await ctx.route('**/config.js', r => r.fulfill({ status: 200, contentType: 'text/javascript', body: "window.BRIDGE_API = '';" }));
    const page = await ctx.newPage(); await page.goto(BASE); await sleep(600); await page.click('#practiceBtn'); await page.waitForFunction(() => typeof T !== 'undefined' && T && T.local && document.getElementById('tName').textContent, null, { timeout: 15000 }); await sleep(300);
    const t = await page.evaluate(() => { const e = document.getElementById('tName'); return { w: Math.round(e.getBoundingClientRect().width), cut: e.scrollWidth > e.clientWidth + 1 }; });
    check(t.w > 300 && !t.cut, `${w}: the practice table's title has its own row (${JSON.stringify(t)})`);
    await ctx.close();
  }
  for (const [w, h, mobile] of [[360, 780, true], [390, 844, true], [768, 1024, true], [900, 800, false], [1280, 800, false]]) {
    const L = `${w}${mobile ? ' phone' : ''}`;
    const ctx = await b.newContext({ serviceWorkers: 'block', viewport: { width: w, height: h }, isMobile: mobile, hasTouch: true });
    await ctx.route('**/config.js', r => r.fulfill({ status: 200, contentType: 'text/javascript', body: "window.BRIDGE_API = '';" }));
    await ctx.addInitScript(n => localStorage.setItem('bt:me', JSON.stringify({ name: n, secret: 'sekret-' + n + '-0123456789abcdef' })), 'Conn' + L.replace(' ', ''));
    const page = await ctx.newPage(); const errs = []; page.on('pageerror', e => errs.push(String(e)));
    await page.goto(BASE); await sleep(800);
    await page.click('#createBtn'); await page.waitForFunction(() => T && !T.local && Net.gotState, null, { timeout: 20000 });
    for (const s of ['N', 'E', 'W']) { await page.evaluate(s => doAct('robot', s), s); await sleep(300); }
    await page.waitForFunction(() => T.phase === 'auction', null, { timeout: 10000 });
    // the bar at its fullest: Last trick, Undo and Claim showing, the watchers and the connection state set
    const r = await page.evaluate(() => {
      for (const id of ['lastTrickBtn', 'undoBtn', 'claimBtn']) $(id).classList.remove('hidden');
      $('watchers').textContent = '2 watching'; $('connState').textContent = 'Reconnecting…';
      const m = id => { const e = $(id), b = e.getBoundingClientRect(); return { w: Math.round(b.width), cut: e.scrollWidth > e.clientWidth + 1, vis: !!e.offsetParent }; };
      return { conn: m('connState'), watch: m('watchers') };
    });
    check(r.conn.vis && r.conn.w > 40 && !r.conn.cut, `${L}: "Reconnecting…" shown in full (${JSON.stringify(r.conn)})`);
    check(r.watch.vis && r.watch.w > 40 && !r.watch.cut, `${L}: "2 watching" shown in full (${JSON.stringify(r.watch)})`);
    check(!errs.length, `${L}: no page errors ${errs.join(' | ')}`);
    await page.evaluate(() => { $('connState').textContent = ''; doAct('close'); }).catch(() => { }); await ctx.close();
  }
} finally { await b.close(); C.done(); }
