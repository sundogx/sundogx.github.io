// The table draws without forced layouts (round 20): sizes come from observers, and what they give must match a
// direct measurement, so the page looks the same as when it measured.
//   NODE_PATH=<dir with node_modules/playwright-core> node tests/layout.pw.mjs [--cpu=4]
// 1. the felt's observed size equals a direct measurement (phone, desktop, phone turned sideways), and the felt drawn
//    from it equals the felt drawn from a direct measurement
// 2. the first trick's card size (--tk) equals the size measured directly
// 3. the chat sticks to its latest line, stays put when scrolled up, and opens at its latest line
// 4. a finished board adds its results row: the pane equals a full rebuild
// 5. the bidding box in full view counts as in view (no scroll needed)
// 1b. a board box appearing at an unchanged felt size (an online table dealt its first board) is measured
// 6. deal setup: the opponents' panels are closed on a phone and open on a desktop
// 7. no forced layout in the practice open click (Long Animation Frame forced style and layout under 5 ms)
// 8. (round 28) the screen-reader h1 (#srH1) shows only while the home screen is hidden, set without a sibling rule; the
//    practice screens' first open reads no layout of their empty auction box, and it is still 0 px high and unheld
import { createRequire } from 'node:module';
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const require = createRequire(path.join(process.env.NODE_PATH || process.cwd(), 'x.js'));
const { chromium } = require('playwright-core');
const A = Object.fromEntries(process.argv.slice(2).map(a => { const m = /^--([^=]+)(?:=(.*))?$/.exec(a); return m ? [m[1], m[2] ?? '1'] : [a, '1']; }));
const CPU = +(A.cpu || 4);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.wasm': 'application/wasm' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split(/[?#]/)[0]);
  if (p === '/config.js') { res.writeHead(200, { 'content-type': 'text/javascript' }); return res.end("window.BRIDGE_API = '';"); }
  if (p.endsWith('/')) p += 'index.html';
  const f = path.join(ROOT, p);
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const BASE = `http://localhost:${server.address().port}/`;
const browser = await chromium.launch({ channel: 'chrome', headless: !A.headed });
let fails = 0; const check = (ok, m) => { console.log((ok ? 'ok   ' : 'FAIL ') + m); if (!ok) fails++; };
const frame = page => page.evaluate(() => new Promise(r => requestAnimationFrame(() => setTimeout(r, 0))));

async function newPage(vp, cpu = CPU) {
  const phone = vp[0] < 900;
  const ctx = await browser.newContext({ viewport: { width: vp[0], height: vp[1] }, hasTouch: phone, isMobile: phone, serviceWorkers: 'block' });
  await ctx.addInitScript(() => {
    localStorage.setItem('bridge-prefs', JSON.stringify({ speed: 'fast' }));
    window.__loaf = [];
    try { new PerformanceObserver(l => { for (const e of l.getEntries()) window.__loaf.push({ start: e.startTime, dur: e.duration, forced: (e.scripts || []).reduce((s, x) => s + x.forcedStyleAndLayoutDuration, 0) }); }).observe({ type: 'long-animation-frame', buffered: true }); } catch (_) { }
  });
  const page = await ctx.newPage(); page.errs = [];
  page.on('pageerror', e => page.errs.push(String(e.stack || e).split('\n').slice(0, 2).join(' ')));
  const cdp = await ctx.newCDPSession(page); await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu });
  await page.goto(BASE); await sleep(600);
  page.tapIt = sel => phone ? page.tap(sel, { timeout: 5000 }) : page.click(sel, { timeout: 5000 });
  page.ctx = ctx; return page;
}
// the felt as drawn now, against the felt drawn from a direct measurement
// (round 32 tidy36: read inside a ResizeObserver call made after the page's own, as the --tk check below, so the page's
// observers have seen this frame's layout: "in the play" failed once when a robot's card changed the felt's size
// between the page's last frame and a plain read)
const feltSame = page => page.evaluate(() => new Promise(res => {
  const ro0 = new ResizeObserver(() => {
    ro0.disconnect();
    const ro = JSON.stringify(feltRO), m = JSON.stringify(feltMeasure()), html = document.getElementById('felt').innerHTML;
    const keep = feltRO; feltRO = feltMeasure(); feltGUsed = null; renderFelt(); const html2 = document.getElementById('felt').innerHTML; feltRO = keep;
    res({ geo: ro === m, ro, m, html: html === html2 });
  });
  ro0.observe(document.getElementById('felt'));
}));
// round 22: the card size is cached per layout (cssPx); the cache must equal the computed style, and the hand drawn from it
const cwSame = page => page.evaluate(() => { const cs = getComputedStyle(document.documentElement), v = n => parseFloat(cs.getPropertyValue(n)); return cssPx('--cw', 0) === v('--cw') && cssPx('--ch', 0) === v('--ch'); });
// (round 32 tidy36: "reached the play" failed about one run in four: South always passes, so some deals were passed
// out (phase 'done'); now the next board is dealt, as in tests/a11y.pw.mjs. And it waits for South's turn or the end of
// the auction instead of polling every 150 ms with a 300-step cap.)
const myCall = () => T.phase !== 'auction' || (turnSeat(T) === 'S' && !document.querySelector('#modalRoot .modal'));
async function toPlay(page) { // pass until the play starts
  for (let k = 0; k < 60; k++) {
    await page.waitForFunction(myCall, null, { timeout: 60000 }).catch(() => { });
    const ph = await page.evaluate(() => T.phase);
    if (ph === 'done') { console.log('     (board passed out: next board)'); await page.evaluate(() => doAct('next')); await page.waitForFunction(() => T.phase !== 'done', null, { timeout: 10000 }).catch(() => { }); continue; }
    if (ph !== 'auction') return ph;
    await page.tapIt('#bidArea [data-call="P"]').catch(() => { });
    await page.waitForSelector('[data-confirmcall]', { timeout: 5000 }).then(() => page.tapIt('[data-confirmcall]')).catch(() => { });
    await page.waitForFunction(() => T.phase !== 'auction' || turnSeat(T) !== 'S', null, { timeout: 10000 }).catch(() => { });
  }
}

// 1, 5, 7: phone
{
  const page = await newPage([390, 844]);
  const t0 = await page.evaluate(() => performance.now());
  await page.tapIt('#practiceBtn'); await sleep(1200);
  const lf = await page.evaluate(t0 => { const l = window.__loaf.find(l => l.start >= t0); return l ? l.forced : 0; }, t0); // the click's frame
  check(lf < 5, `practice open: forced style and layout ${lf.toFixed(1)} ms`);
  let f = await feltSame(page); check(f.geo && f.html, `phone: observed felt size equals a measurement (${f.ro})${f.html ? '' : ' (felt differs)'}`);
  await page.waitForFunction(() => turnSeat(T) === 'S', null, { timeout: 30000 }).catch(() => { });
  if (await page.evaluate(() => T.phase === 'auction')) {
    await page.evaluate(() => document.getElementById('bidArea').scrollIntoView({ block: 'nearest' })); await frame(page); await frame(page);
    check(await page.evaluate(() => bidInView), 'bidding box in full view counts as in view');
    await page.evaluate(() => window.scrollTo(0, 0));
  }
  // a table shown before its first deal (no board box) and then dealt: the felt's size doesn't change, but the box's
  // width counts (scaled down on phones), so the new box is measured before the frame is painted
  await page.evaluate(() => { const b = T.board; T.board = 0; renderFelt(); feltRO = feltMeasure(); feltGUsed = feltRO; T.board = b; renderFelt(); });
  await frame(page);
  f = await feltSame(page); check(f.geo && f.html, `board box added at an unchanged felt size: felt redrawn for it (${f.ro})`);
  // turned sideways: the observer sees the new size, and the felt is drawn for it
  await page.setViewportSize({ width: 844, height: 390 }); await sleep(800);
  f = await feltSame(page); check(f.geo && f.html, `sideways: observed felt size equals a measurement (${f.ro})${f.html ? '' : ' (felt differs)'}`);
  check(await cwSame(page), 'sideways: cached card size equals the computed --cw/--ch');
  await page.setViewportSize({ width: 390, height: 844 }); await sleep(800);
  f = await feltSame(page); check(f.geo && f.html, 'upright again: observed felt size equals a measurement');
  check(await cwSame(page), 'upright again: cached card size equals the computed --cw/--ch');
  await page.setViewportSize({ width: 1280, height: 800 }); await sleep(800);
  check(await cwSame(page), 'desktop width: cached card size equals the computed --cw/--ch');
  f = await feltSame(page); check(f.geo && f.html, 'desktop width: felt equals one drawn from a measurement');
  await page.setViewportSize({ width: 390, height: 844 }); await sleep(800);
  check(await cwSame(page), 'phone again: cached card size equals the computed --cw/--ch');
  // 2: the first trick
  const ph = await toPlay(page); check(ph === 'play', `reached the play (${ph})`);
  // (waits for a card on the table or South's turn to play, instead of 60 polls 200 ms apart)
  for (let k = 0; k < 10; k++) {
    await page.waitForFunction(() => !!document.querySelector('#felt .trick .card') || (turnSeat(T) === 'S' && !!document.querySelector('[data-play][data-seat]')), null, { timeout: 30000 }).catch(() => { });
    if (await page.evaluate(() => !!document.querySelector('#felt .trick .card'))) break;
    await page.evaluate(() => { const c = document.querySelector('[data-play][data-seat]'); if (c) c.click(); });
  }
  await frame(page);
  // round 27: compared inside a ResizeObserver call made after the page's own (observers are called in the order they
  // were made, after layout): a robot's card drawn between the frame and a plain read (e.g. a change to the middle's
  // size) was fitted only at the next frame, so a read in that gap could see the old --tk (failed once)
  const tk = await page.evaluate(() => new Promise(res => {
    const t0 = document.querySelector('#felt .trick'); if (!t0) return res(null);
    const ro = new ResizeObserver(() => {
      ro.disconnect();
      const tr = document.querySelector('#felt .trick'); if (!tr) return res(null);
      const pc = tr.parentElement, cs = getComputedStyle(tr), v = n => parseFloat(cs.getPropertyValue(n)) || 0;
      const z = { w: pc.clientWidth, h: pc.clientHeight, tw: v('--tw'), th: v('--th'), tg: v('--tg') };
      res({ got: tr.style.getPropertyValue('--tk'), want: Math.max(0.5, Math.min(1, (z.w - 2) / (2 * (z.tw + z.tg)), (z.h - 2) / (2 * z.th + 8))).toFixed(3) });
    });
    ro.observe(t0.parentElement);
  }));
  if (tk) check(tk.got === tk.want, `first trick card size --tk ${tk.got} (measured ${tk.want})`); else console.log('skip first trick (cleared before the check)');
  f = await feltSame(page); check(f.geo && f.html, `in the play: felt equals one drawn from a measurement (${f.ro}${f.geo ? '' : ' measured ' + f.m}${f.html ? '' : ', felt differs'})`);
  // 3: chat
  const atBottom = () => page.evaluate(() => { const l = document.getElementById('chatLog'); return l.scrollHeight - l.scrollTop - l.clientHeight < 2 && l.scrollHeight > l.clientHeight; });
  const say = (n, who = 'Ann') => page.evaluate(([n, who]) => { for (let i = 0; i < n; i++) T.chat.push({ from: 'x', name: who, seat: 'N', text: 'line ' + T.chat.length, ts: Date.now(), n: T.chat.length + 1 }); render(); }, [n, who]);
  await page.evaluate(() => selectTab('auction'));
  await say(30); await frame(page);
  await page.evaluate(() => selectTab('chat')); await frame(page);
  check(await atBottom(), 'chat tab opened: at the latest line');
  await say(1); await frame(page);
  check(await atBottom(), 'new line while at the bottom: still at the latest line');
  await page.evaluate(() => { document.getElementById('chatLog').scrollTop = 0; }); await frame(page); await frame(page);
  await say(1); await frame(page);
  check(await page.evaluate(() => document.getElementById('chatLog').scrollTop === 0), 'scrolled up: a new line leaves the log where it is');
  await page.evaluate(() => selectTab('auction')); await say(2); await page.evaluate(() => selectTab('chat')); await frame(page);
  check(await atBottom(), 'chat tab opened again: at the latest line');
  // 3b (round 22): the unread mark for a line that arrives with the chat tab open is set without a forced layout (the log's
  // position is read in a ResizeObserver call before paint) and matches a direct measurement, in view and out of view
  for (const where of ['log in view', 'log scrolled out of view']) {
    const r = await page.evaluate(async where => {
      const l = document.getElementById('chatLog');
      if (where === 'log in view') l.scrollIntoView({ block: 'center' }); else l.style.transform = 'translateY(3000px)'; // off screen (the phone's page is too short to scroll it away)
      await new Promise(r => requestAnimationFrame(() => setTimeout(r, 50)));
      const b = l.getBoundingClientRect(), onScreen = b.bottom > 0 && b.top < innerHeight;
      let reads = 0; const gb = Element.prototype.getBoundingClientRect;
      Element.prototype.getBoundingClientRect = function () { reads++; return gb.call(this); };
      T.chat.push({ from: 'x', name: 'Ann', seat: 'N', text: 'unread ' + T.chat.length, ts: Date.now(), n: T.chat.length + 1 }); render();
      Element.prototype.getBoundingClientRect = gb;
      const syncReads = reads;
      // read in the second frame's rAF: the mark as painted in the first frame (its ResizeObserver calls run after its rAF)
      const painted = await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(document.querySelector('.tabs [data-tab="chat"]').classList.contains('unread')))));
      l.style.transform = '';
      return { onScreen, syncReads, painted, n: chatSeen.n };
    }, where);
    check(r.syncReads === 0 && r.painted === !r.onScreen, `chat line, chat tab open, ${where}: unread mark ${r.painted} (on screen ${r.onScreen}), sync geometry reads ${r.syncReads}`);
  }
  await page.evaluate(() => window.dispatchEvent(new Event('scroll'))); await frame(page);
  check(await page.evaluate(() => !document.querySelector('.tabs [data-tab="chat"]').classList.contains('unread')), 'chat scrolled back into view: unread mark cleared');
  await page.evaluate(() => window.scrollTo(0, 0));
  // 4: results rows
  const res = await page.evaluate(async () => {
    const out = []; const h0 = { board: 1, contract: { level: 3, strain: 'N', declarer: 'S', doubled: 0 }, declTricks: 9, scoreNS: 400, hands: T.hands, auction: [], tricks: [] };
    T.history = []; renderResultsPane(T);
    for (let i = 0; i < 4; i++) {
      T.history.push({ ...h0, board: i + 1, scoreNS: i % 2 ? -50 : 400, other: i === 2 ? { ...h0, scoreNS: -100 } : null });
      renderResultsPane(T); const inc = document.getElementById('pane-results').innerHTML;
      resLast = null; renderResultsPane(T); out.push(inc === document.getElementById('pane-results').innerHTML);
    }
    T.history[1] = { ...T.history[1], other: { ...h0, scoreNS: 50 } }; T.history.push({ ...h0, board: 9 }); // an older row changed too
    renderResultsPane(T); const inc = document.getElementById('pane-results').innerHTML; resLast = null; renderResultsPane(T); out.push(inc === document.getElementById('pane-results').innerHTML);
    return out;
  });
  check(res.every(Boolean), `results pane, new rows added: equals a full rebuild (${res.join(' ')})`);
  check(!page.errs.length, 'no page errors ' + page.errs.join(' | '));
  await page.ctx.close();
}
// 1: desktop
{
  const page = await newPage([1280, 800]);
  await page.tapIt('#practiceBtn'); await sleep(1200);
  const f = await feltSame(page); check(f.geo && f.html, `desktop: observed felt size equals a measurement (${f.ro})${f.html ? '' : ' (felt differs)'}`);
  check(!page.errs.length, 'no page errors ' + page.errs.join(' | '));
  await page.ctx.close();
}
// 6: deal setup panels
for (const [vp, want] of [[[390, 844], 'NS'], [[1280, 800], 'NESW']]) {
  const page = await newPage(vp, 1);
  await page.tapIt('#dealGenBtn'); await sleep(800);
  const open = await page.evaluate(() => [...document.querySelectorAll('#dealGen .dg-seat')].filter(d => d.open).map(d => d.dataset.seat).sort().join(''));
  check(open === [...want].sort().join(''), `deal setup ${vp[0]}px: open panels ${open}`);
  await page.ctx.close();
}
// 8: srH1 and the practice screens' first open (round 28)
for (const vp of [[390, 844], [1280, 800]]) {
  const page = await newPage(vp, 1);
  const r = await page.evaluate(async () => {
    const h1 = () => getComputedStyle(document.getElementById('srH1')).display, tick = () => new Promise(r => setTimeout(r, 50)), out = [];
    out.push(['home', h1() === 'none']);
    const desc = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetHeight');
    for (const [btn, sec, auc] of [['leadTrainerBtn', 'leadTrainer', 'ltAuction'], ['countingBtn', 'counting', 'ctAuction'], ['defenceBtn', 'defence', 'dfAuction'], ['declarerBtn', 'declarer', 'dcAuction']]) {
      let reads = 0;
      Object.defineProperty(HTMLElement.prototype, 'offsetHeight', { configurable: true, get() { if (this.id === auc) reads++; return desc.get.call(this); } });
      document.getElementById(btn).click();
      Object.defineProperty(HTMLElement.prototype, 'offsetHeight', desc);
      const a = document.getElementById(auc), empty = !a.firstChild || a.firstChild.getAttribute('aria-hidden') === 'true';
      await tick();
      out.push([sec + ' h1', h1() === 'block'], [`${sec} first open: no layout read of the empty auction box (${reads})`, reads === 0 && empty && !a.style.minHeight]);
      goHome(); await tick(); out.push([sec + ' home again h1', h1() === 'none']);
    }
    document.getElementById('practiceBtn').click(); await tick(); out.push(['table h1', h1() === 'block']);
    goHome(); await tick(); out.push(['home h1', h1() === 'none']);
    return out;
  });
  for (const [m, ok] of r) check(ok, `${vp[0]}px: ${m}`);
  check(!page.errs.length, 'no page errors ' + page.errs.join(' | '));
  await page.ctx.close();
}
console.log(fails ? `${fails} FAILED` : 'all ok');
await browser.close(); server.close(); process.exit(fails ? 1 : 0);
