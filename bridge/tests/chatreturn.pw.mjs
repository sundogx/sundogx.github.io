// The chat opens at its latest line when you come back to the SAME online table after leaving it with the chat
// scrolled up (round 25: the "at the bottom" flag was reset only for a different table id). Phone and desktop sizes.
// Needs wrangler (the page is served by the Worker):
//   npx wrangler dev --port 8871 --var TEST_TIME_SCALE:0.0167
//   NODE_PATH=<dir with node_modules/playwright-core> node tests/chatreturn.pw.mjs http://localhost:8871/
import { chromium, checks, sleep } from './lib/pw.mjs';
const BASE = (process.argv[2] || process.env.BRIDGE_URL || 'http://localhost:8871/').replace(/\/?$/, '/');
const browser = await chromium.launch({ channel: 'chrome', headless: !process.env.HEADED });
const C = checks(), { check } = C;
const atBottom = page => page.evaluate(() => { const l = $('chatLog'); return { gap: Math.round(l.scrollHeight - l.scrollTop - l.clientHeight), h: l.clientHeight, sh: l.scrollHeight }; });
try {
  for (const [label, vp] of [['phone', { width: 390, height: 844 }], ['desktop', { width: 1280, height: 800 }]]) {
    const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: vp });
    await ctx.route('**/config.js', r => r.fulfill({ status: 200, contentType: 'text/javascript', body: "window.BRIDGE_API = '';" }));
    await ctx.addInitScript(() => localStorage.setItem('bt:me', JSON.stringify({ name: 'Chatty', secret: 'sekret-chatty-0123456789' })));
    const page = await ctx.newPage();
    const errs = []; page.on('pageerror', e => errs.push(String(e)));
    await page.goto(BASE); await sleep(800);
    await page.click('#createBtn');
    await page.waitForFunction(() => T && !T.local && Net.gotState, null, { timeout: 15000 });
    const code = await page.evaluate(() => T.id);
    // the server allows 5 lines per 10 s per person: the page and three onlookers in Node write 5 long lines each
    const long = i => ('line ' + i + ' ' + 'some table talk words '.repeat(10)).slice(0, 200);
    for (let i = 0; i < 5; i++) await page.evaluate(v => doAct('chat', v), long(i));
    const ws = BASE.replace(/^http/, 'ws');
    for (let k = 0; k < 3; k++) {
      const w = new WebSocket(`${ws}api/table/${code}/ws`); await new Promise(r => w.onopen = r);
      w.send(JSON.stringify({ type: 'hello', secret: 'onlooker-' + k + '-0123456789abcdef', name: 'Look' + k }));
      for (let i = 0; i < 5; i++) w.send(JSON.stringify({ type: 'act', name: 'chat', args: [long(10 * k + 10 + i)] }));
      await sleep(300); w.close();
    }
    await page.waitForFunction(() => T.chat.filter(m => !m.sys).length >= 15, null, { timeout: 10000 });
    await page.evaluate(() => selectTab('chat')); await sleep(400);
    let b = await atBottom(page);
    check(b.sh > b.h + 100 && b.gap < 30, `${label}: the chat opens at its latest line the first time (gap ${b.gap}, ${b.sh}/${b.h})`);
    await page.evaluate(() => { const l = $('chatLog'); l.scrollTop = 0; l.dispatchEvent(new Event('scroll')); }); await sleep(200);
    b = await atBottom(page); check(b.gap > 100, `${label}: scrolled up to the top (gap ${b.gap})`);
    await page.evaluate(() => leaveTable()); await sleep(600);
    await page.waitForFunction(() => !T && !$('home').classList.contains('hidden'));
    await page.evaluate(code => openOnline(code), code);
    await page.waitForFunction(() => T && !T.local && Net.gotState && !$('tableView').classList.contains('hidden'), null, { timeout: 15000 });
    await sleep(400);
    if (await page.evaluate(() => $('pane-chat').classList.contains('hidden'))) { await page.evaluate(() => selectTab('chat')); await sleep(400); }
    b = await atBottom(page);
    check(b.gap < 30, `${label}: back at the same table, the chat shows its latest line (gap ${b.gap})`);
    // a new line while at the bottom keeps it there
    await page.evaluate(() => doAct('chat', 'one more')); await sleep(800);
    b = await atBottom(page); check(b.gap < 30, `${label}: a new line keeps it at the bottom (gap ${b.gap})`);
    check(!errs.length, `${label}: no page errors ${errs.join(' | ')}`);
    await ctx.close();
  }
} finally { await browser.close(); C.done(); }
