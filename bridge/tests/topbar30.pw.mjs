// An online table on a phone keeps its top bar to one row of buttons during a board (round 30): the bar's second row
// holds the table code ("Code ABCDE"), and with Last trick, Undo, Claim, Chat and More it wrapped to a third row each
// time Undo came and went, moving the whole table about 45 px up and down mid-board (and at 768-1100 px the wider bar
// took one more row the same way). Now the code takes only the
// room left over (cut short with an ellipsis), so the buttons keep one row and the table keeps its place.
//   npx wrangler dev --port 8876 --var TEST_TIME_SCALE:0.0167 --var ROBOT_DELAY_SCALE:0.3
//   NODE_PATH=<dir with node_modules/playwright-core> node tests/topbar30.pw.mjs http://localhost:8876/
import { chromium, checks, sleep } from './lib/pw.mjs';
const BASE = (process.argv[2] || 'http://localhost:8876/').replace(/\/?$/, '/');
const b = await chromium.launch({ channel: 'chrome', headless: !process.env.HEADED });
const C = checks(), { check } = C;
try {
  for (const [w, h, mobile] of [[360, 780, true], [390, 844, true], [390, 844, false], [414, 896, false], [540, 900, false], [600, 900, false], [768, 1024, true], [900, 800, false], [1024, 768, false], [1110, 800, false], [1280, 800, false], [844, 390, true]]) {
    const L = `${w}${mobile ? ' phone' : ''}`;
    const ctx = await b.newContext({ serviceWorkers: 'block', viewport: { width: w, height: h }, isMobile: mobile, hasTouch: true });
    await ctx.route('**/config.js', r => r.fulfill({ status: 200, contentType: 'text/javascript', body: "window.BRIDGE_API = '';" }));
    await ctx.addInitScript(n => localStorage.setItem('bt:me', JSON.stringify({ name: n, secret: 'sekret-' + n + '-0123456789abcdef' })), 'Topbar' + L.replace(' ', ''));
    const page = await ctx.newPage(); const errs = []; page.on('pageerror', e => errs.push(String(e)));
    await page.goto(BASE); await sleep(800);
    await page.click('#createBtn'); await page.waitForFunction(() => T && !T.local && Net.gotState, null, { timeout: 20000 });
    for (const s of ['N', 'E', 'W']) { await page.evaluate(s => doAct('robot', s), s); await sleep(300); }
    await page.waitForFunction(() => T.phase === 'auction', null, { timeout: 10000 });
    const feltTop = () => page.evaluate(() => Math.round($('felt').getBoundingClientRect().top + scrollY)); // (page coordinates: the page may scroll)
    const why = {}; const note = async () => { const t = await feltTop(); if (!why[t]) why[t] = await page.evaluate(() => [...$('tableView').querySelector('.topbar').children].concat([...$('tableView').querySelectorAll('.topbar .tools > *, .topbar .more > *')]).filter(x => x.offsetParent && x.getBoundingClientRect().width).map(x => (x.id || x.className) + '@' + Math.round(x.getBoundingClientRect().top) + ':' + Math.round(x.getBoundingClientRect().width)).join(' ') + ' | ' + [...$('felt').parentElement.parentElement.children].map(x => (x.id || x.className) + '@' + Math.round(x.getBoundingClientRect().top)).join(' ')); return t; };
    const tops = new Set([await note()]); let most = '', mostN = 0;
    // pass through the auction and play the first legal card at each turn, noting the table's top and the bar's buttons
    for (let i = 0; i < 400; i++) {
      const st = await page.evaluate(() => {
        if (T.phase === 'auction' && isMyTurn(T)) doAct('call', 'P');
        else if (T.phase === 'play' && isMyTurn(T)) { const c = document.querySelector('.card[data-play].legal'); if (c) doAct('card', c.dataset.seat, c.dataset.play); }
        const vis = [...$('tableView').querySelector('.topbar').querySelectorAll('button')].filter(x => x.offsetParent);
        return { phase: T.phase, tricks: T.play.tricks.length, vis: vis.map(x => x.id).join(' '), n: vis.length };
      });
      await sleep(250);
      tops.add(await note());
      if (st.n > mostN) { mostN = st.n; most = st.vis; }
      if (st.phase === 'done' && mostN < 5 && i < 300) { await page.evaluate(() => doAct('next')); await sleep(800); continue; } // (passed out: the next board)
      if (st.phase === 'done' || (st.phase === 'play' && st.tricks >= 4 && mostN >= 5)) break;
    }
    check(tops.size === 1, `${L}: the table stays in place during the board (tops ${[...tops].join(', ')}; most buttons: ${most})`) || console.log(JSON.stringify(why, null, 1));
    const code = await page.evaluate(() => { const r = $('tCode').getBoundingClientRect(); return { w: Math.round(r.width), text: $('tCode').textContent, cut: $('tCode').scrollWidth > $('tCode').clientWidth + 1 }; });
    check(/Code [A-Z]{5}/.test(code.text), `${L}: the code is still in the bar (${code.text}, ${code.w} px shown)`);
    if (w >= 561 && w <= 860 && h > 520) check(!code.cut, `${L}: (r31) tablets show the whole code, on the title's row (${code.w} px)`);
    check(!errs.length, `${L}: no page errors ${errs.join(' | ')}`);
    await page.evaluate(() => doAct('close')).catch(() => { }); await ctx.close();
  }
} finally { await b.close(); C.done(); }
