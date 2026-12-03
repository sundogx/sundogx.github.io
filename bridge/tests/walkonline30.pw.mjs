// Round-30 online walkthrough with the real page at 390 and 1280 px (light and dark): open a table from the lobby, add
// three robots, bid and play a whole board by tapping (Pass, then the first legal card), chat, open the board's hand
// record, deal the next board, leave and come back. Fails on page/console errors, failed requests, sideways overflow,
// a turn that never comes (stuck), and wrong text (e.g. "undefined", "NaN", "null" anywhere on the page).
//   npx wrangler dev --port 8876 --var TEST_TIME_SCALE:0.0167 --var ROBOT_DELAY_SCALE:0.3
//   NODE_PATH=<dir with node_modules/playwright-core> node tests/walkonline30.pw.mjs http://localhost:8876/ [--shots=<dir>]
import { chromium, args, checks, sleep } from './lib/pw.mjs';
const A = args(process.argv.slice(3));
const BASE = (process.argv[2] || 'http://localhost:8876/').replace(/\/?$/, '/');
const browser = await chromium.launch({ channel: 'chrome', headless: !A.headed });
const C = checks(), { check } = C;
const badText = page => page.evaluate(() => { const m = /\b(undefined|NaN|null|\[object Object\])\b/.exec(document.body.innerText); return m ? document.body.innerText.slice(Math.max(0, m.index - 60), m.index + 40) : ''; });
const overflow = page => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
try {
  for (const [vl, vp] of [['390', { width: 390, height: 844 }], ['1280', { width: 1280, height: 800 }]]) for (const scheme of ['light', 'dark']) {
    const L = `${vl} ${scheme}`;
    const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: vp, colorScheme: scheme, isMobile: vl === '390', hasTouch: vl === '390' });
    await ctx.route('**/config.js', r => r.fulfill({ status: 200, contentType: 'text/javascript', body: "window.BRIDGE_API = '';" }));
    await ctx.addInitScript(n => { localStorage.setItem('bt:me', JSON.stringify({ name: n, secret: 'sekret-' + n + '-0123456789abcdef' })); const p = JSON.parse(localStorage.getItem('bridge-prefs') || '{}'); p.confirm = false; p.confirmBid = false; localStorage.setItem('bridge-prefs', JSON.stringify(p)); }, 'Walker' + vl + scheme);
    const page = await ctx.newPage();
    let errs = [];
    page.on('pageerror', e => errs.push('pageerror ' + e));
    page.on('console', m => { if (m.type() === 'error') errs.push('console ' + m.text() + ' @' + (m.location() || {}).url); });
    page.on('requestfailed', r => errs.push('reqfail ' + r.url() + ' ' + (r.failure() || {}).errorText));
    const shot = async n => { if (A.shots) await page.screenshot({ path: `${A.shots}/on-${vl}-${scheme}-${n}.png` }); };
    await page.goto(BASE); await sleep(1200);
    await page.click('#createBtn');
    await page.waitForFunction(() => T && !T.local && Net.gotState, null, { timeout: 20000 });
    const code = await page.evaluate(() => T.id);
    await shot('1-waiting');
    // robots in the three empty seats, by tapping their "Add robot" buttons
    for (let i = 0; i < 3; i++) { const b = await page.$('[data-robot]'); if (!b) break; await b.click(); await sleep(500); }
    check(await page.waitForFunction(() => T.phase === 'auction', null, { timeout: 10000 }).then(() => true, () => false), `${L}: the board starts with three robots`);
    await page.evaluate(() => doAct('chat', 'hello table')); await sleep(400);
    await shot('2-auction');
    let n = 0, stuck = false, lastMark = '', still = 0;
    for (let step = 0; step < 600; step++) {
      const st = await page.evaluate(() => ({ phase: T.phase, mine: isMyTurn(T), mark: playMark(T) }));
      if (st.phase === 'done') break;
      if (st.mark === lastMark) { if (++still > 150) { stuck = true; break; } } else { still = 0; lastMark = st.mark; }
      if (st.mine) {
        const el = await page.$(st.phase === 'auction' ? '#bidArea:not(.hidden) [data-call="P"]:not([disabled])' : '.card[data-play].legal');
        if (el) { await el.click({ position: { x: 6, y: 12 }, timeout: 5000 }).catch(e => errs.push('tap failed ' + e.message.split('\n')[0])); // (fanned cards: only the left edge shows)
          n++; await sleep(300); if (n === 3) await shot('3-play'); continue; }
      }
      const yes = await page.$('[data-claim="yes"]'); if (yes) await yes.click().catch(() => { });
      await sleep(100);
    }
    check(!stuck && await page.evaluate(() => T.phase === 'done'), `${L}: the board is played to the end by tapping (${n} taps)`);
    await sleep(800); await shot('4-done');
    let bt = await badText(page); check(!bt, `${L}: no undefined/NaN/null text at the end of the board ${bt}`);
    check(await overflow(page) <= 0, `${L}: no sideways scroll at the end of the board`);
    // the board's hand record from the Results tab
    await page.evaluate(() => { if (drawerMode.matches) setSide(true); selectTab('results'); }); await sleep(400);
    const row = await page.$('#pane-results tr[data-record]');
    if (check(!!row, `${L}: Results lists the board`)) { await row.click(); await sleep(1500); await shot('5-record'); bt = await badText(page); check(!bt && await page.$('#modalRoot .agrid'), `${L}: the hand record opens with its auction ${bt}`); await page.keyboard.press('Escape'); await sleep(300); }
    // next board, then leave and come back
    await page.evaluate(() => doAct('next')); await page.waitForFunction(() => T.board === 2, null, { timeout: 8000 }).catch(() => { });
    check(await page.evaluate(() => T.board === 2 && T.phase === 'auction'), `${L}: the next board is dealt`);
    await page.evaluate(() => leaveTable()); await sleep(500);
    const ask = await page.$('#leaveYes'); if (ask) { await ask.click(); await sleep(600); }
    await page.waitForFunction(() => !T && !$('home').classList.contains('hidden'), null, { timeout: 5000 }).catch(() => { });
    await sleep(1200); await shot('6-lobby');
    const back = await page.$(`[data-open="${code}"]`);
    if (check(!!back, `${L}: the lobby lists the table`)) {
      await back.click();
      check(await page.waitForFunction(() => T && Net.gotState && !$('tableView').classList.contains('hidden'), null, { timeout: 10000 }).then(() => true, () => false), `${L}: back at the table`);
      await sleep(600); await shot('7-back');
      const sit = await page.$('[data-sit="S"]'); if (sit) { await sit.click().catch(() => { }); await sleep(800); }
    }
    bt = await badText(page); check(!bt, `${L}: no undefined/NaN/null text ${bt}`);
    check(!errs.length, `${L}: no page errors, console errors or failed requests ${errs.slice(0, 5).join(' | ')}`);
    await page.evaluate(() => doAct('close')).catch(() => { }); await sleep(300);
    await ctx.close();
  }
} finally { await browser.close(); C.done(); }
