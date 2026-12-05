// An online table's code is readable on a phone (polish31). Round 30 (qa30) let the code ("Code ABCDE") in the top bar
// shrink to the room left over, so the bar keeps one row of buttons and the table doesn't move when Undo, Claim or
// Last trick come and go; at 360-390 px that left about 40 px ("Co..."). The bar stays as it is (tests/topbar30.pw.mjs,
// connstate31.pw.mjs); now a tap on the cut code shows it whole (a toast), and with More open the title's row shows it
// whole, adding no row.
//   npx wrangler dev --port 8876 --var TEST_TIME_SCALE:0.0167 --var ROBOT_DELAY_SCALE:0.3
//   NODE_PATH=<dir with node_modules/playwright-core> node tests/tcode31.pw.mjs http://localhost:8876/
import { chromium, checks, sleep } from './lib/pw.mjs';
const BASE = (process.argv[2] || 'http://localhost:8876/').replace(/\/?$/, '/');
const b = await chromium.launch({ channel: 'chrome', headless: !process.env.HEADED });
const C = checks(), { check } = C;
try {
  for (const [w, h] of [[360, 780], [390, 844]]) {
    const ctx = await b.newContext({ serviceWorkers: 'block', viewport: { width: w, height: h }, isMobile: true, hasTouch: true });
    await ctx.route('**/config.js', r => r.fulfill({ status: 200, contentType: 'text/javascript', body: "window.BRIDGE_API = '';" }));
    await ctx.addInitScript(n => localStorage.setItem('bt:me', JSON.stringify({ name: n, secret: 'sekret-' + n + '-0123456789abcdef' })), 'Tcode' + w);
    const page = await ctx.newPage(); const errs = []; page.on('pageerror', e => errs.push(String(e)));
    await page.goto(BASE); await sleep(800);
    await page.click('#createBtn'); await page.waitForFunction(() => T && !T.local && Net.gotState, null, { timeout: 20000 });
    // mid-play, with Last trick, Undo and Claim all showing (as renderTop leaves them; the next render redraws them)
    await page.evaluate(() => ['lastTrickBtn', 'undoBtn', 'claimBtn'].forEach(id => $(id).classList.remove('hidden')));
    const full = await page.evaluate(() => $('tCode').textContent);
    const bar = await page.evaluate(() => { const c = $('tCode'); return { w: Math.round(c.getBoundingClientRect().width), cut: c.scrollWidth > c.clientWidth + 1 }; });
    console.log(`     ${w}: "${full}" shows ${bar.w} px${bar.cut ? ' (cut)' : ''}`);
    // a tap on the code shows it whole
    await page.tap('#tCode');
    const t = await page.evaluate(() => [...document.querySelectorAll('.toast')].map(x => x.textContent).join(' | '));
    check(bar.cut && t.includes(full), `${w}: a tap on the cut code shows "${full}" (toast: "${t}")`);
    // with More open the title's row shows it in full, and adds no row (review r31 F2: in the More row it pushed Leave table down)
    await page.tap('#moreBtn'); await sleep(200);
    const m = await page.evaluate(() => { const e = document.getElementById('moreCode'); if (!e || !e.offsetParent) return null; const r = e.getBoundingClientRect(), t = $('tName').getBoundingClientRect(); return { txt: e.textContent, cut: e.scrollWidth > e.clientWidth + 1, right: r.right <= innerWidth, row: r.top < t.bottom && r.bottom > t.top }; });
    check(m && m.txt === full && !m.cut && m.right && m.row, `${w}: More open: "${full}" whole on the title's row (${JSON.stringify(m)})`);
    const geo = () => page.evaluate(() => [Math.round($('tableView').querySelector('.topbar').getBoundingClientRect().height), Math.round($('leaveBtn').getBoundingClientRect().top), Math.round($('felt').getBoundingClientRect().top)].join(','));
    const withCode = await geo();
    await page.evaluate(() => { $('moreCode').textContent = ''; }); const without = await geo(); await page.evaluate(() => { $('moreCode').textContent = $('tCode').textContent; });
    check(withCode === without, `${w}: the code line moves nothing (bar height, Leave table, table top: ${withCode} = ${without})`);
    // a long table name is cut short, still one row
    await page.evaluate(() => { $('tName').textContent = 'A very long table name for the Thursday club'; }); await sleep(50);
    const lw = await geo(); await page.evaluate(() => { $('moreCode').textContent = ''; }); const lwo = await geo(); await page.evaluate(() => { $('moreCode').textContent = $('tCode').textContent; renderTop(); });
    check(+lw.split(',')[0] <= +lwo.split(',')[0], `${w}: with a long name the bar is no taller (${lw} vs ${lwo})`);
    await page.tap('#moreBtn'); await sleep(200);
    check(await page.evaluate(() => !(document.getElementById('moreCode') || {}).offsetParent), `${w}: hidden again with More closed`);
    check(!errs.length, `${w}: no page errors ${errs.join(' | ')}`);
    await page.evaluate(() => { try { doAct('leave'); } catch (e) { } });
    await ctx.close();
  }
  // practice tables and wide screens: no code line in More
  {
    const ctx = await b.newContext({ serviceWorkers: 'block', viewport: { width: 1280, height: 800 } });
    await ctx.route('**/config.js', r => r.fulfill({ status: 200, contentType: 'text/javascript', body: "window.BRIDGE_API = '';" }));
    await ctx.addInitScript(() => localStorage.setItem('bt:me', JSON.stringify({ name: 'Tcode1280', secret: 'sekret-Tcode1280-0123456789abcdef' })));
    const page = await ctx.newPage(); await page.goto(BASE); await sleep(800);
    await page.click('#createBtn'); await page.waitForFunction(() => T && !T.local && Net.gotState, null, { timeout: 20000 });
    await page.click('#moreBtn'); await sleep(200);
    check(await page.evaluate(() => !(document.getElementById('moreCode') || {}).offsetParent), '1280: no code line in the More menu (the bar shows the code)');
    await page.click('#moreBtn'); await sleep(200);
    // qa32: at 861-1100 px the code was on the buttons' row and got what was left ("Co..." at 861 px, "Code JCH..." at
    // 900); now it shares the title's row, and the bar keeps its height when Last trick, Undo and Claim come and go
    for (const w of [861, 900, 1024, 1100]) {
      await page.setViewportSize({ width: w, height: 800 }); await sleep(150);
      const g = [];
      for (const on of [false, true]) {
        await page.evaluate(on => { $('tCode').textContent = 'Code WMWMW'; ['lastTrickBtn', 'undoBtn', 'claimBtn'].forEach(id => $(id).classList.toggle('hidden', !on)); }, on); await sleep(80);
        g.push(await page.evaluate(() => { const c = $('tCode'); return { cut: c.scrollWidth > c.clientWidth + 1, bar: Math.round($('tableView').querySelector('.topbar').getBoundingClientRect().height), felt: Math.round($('felt').getBoundingClientRect().top) }; }));
      }
      check(!g[0].cut && !g[1].cut && g[0].bar === g[1].bar && g[0].felt === g[1].felt, `${w}: "Code WMWMW" whole, bar steady with Undo/Claim (${JSON.stringify(g)})`);
    }
    await page.evaluate(() => renderTop());
    await ctx.close();
  }
} finally { await b.close(); C.done(); }
