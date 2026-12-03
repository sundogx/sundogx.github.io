// Layout shift after changing the practice menus (Defence "Which moments", Declarer "Which moments", Counting
// "Tricks before the questions") in real Chrome, phone (390x844) and desktop (1280x800): the new problem comes from
// the worker 0.5-1 s later and must not move the page (.bp-main) when it arrives. Sums layout-shift entries
// (like CLS) from the menu change until the new problem is shown + 0.5 s, and checks .bp-main does not move while
// the worker looks. Before the fix (phones: the auction above the table emptied, then came back) 0.22-0.32 per change;
// a new auction with more or fewer rounds than the old one moved the table 33 px a round on phones (0.07-0.10 on
// 1 run in 3; round 25: the phone auction keeps room for 4 rounds, now 0.000 in 6 of 6 runs). --debug prints each shift's rects.
//   NODE_PATH=<dir with node_modules/playwright-core> node tests/menucls.pw.mjs [--headed]
import { serve } from './lib/pw.mjs';
import { createRequire } from 'node:module';
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const require = createRequire(path.join(process.env.NODE_PATH || process.cwd(), 'x.js'));
const { chromium } = require('playwright-core');
const A = Object.fromEntries(process.argv.slice(2).map(a => { const m = /^--([^=]+)(?:=(.*))?$/.exec(a); return m ? [m[1], m[2] ?? '1'] : [a, '1']; }));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { server, base: BASE } = await serve(); // tests/lib/pw.mjs: static server for bridge/, /config.js = no server
const browser = await chromium.launch({ channel: 'chrome', headless: !A.headed });
let fails = 0; const check = (ok, m) => { console.log((ok ? 'ok   ' : 'FAIL ') + m); if (!ok) fails++; };
const SCREENS = [
  { id: 'defence', name: 'Defence', btn: '#defenceBtn', sel: '#dfGroup', vals: ['follow', 'lead', 'missed', 'follow'], free: ['missed'], ready: () => (DF.phase === 'ask' && !!DF.p) || DF.phase === 'empty', busy: () => DF.phase === 'finding' },
  { id: 'declarer', name: 'Declarer', btn: '#declarerBtn', sel: '#dcGroup', vals: ['follow', 'lead'], ready: () => DC.phase === 'ask' && !!DC.p, busy: () => DC.phase === 'finding' },
  { id: 'leadTrainer', name: 'Lead practice', btn: '#leadTrainerBtn', sel: '#ltKind', vals: ['nt', 'suit', 'game'], ready: () => LT.phase === 'lead' && !!LT.hands, busy: () => LT.phase === 'dealing' },
  { id: 'counting', name: 'Counting', btn: '#countingBtn', sel: '#ctLen', vals: ['mid', 'short'], ready: () => CT.phase === 'watch' && !!CT.d, busy: () => CT.phase === 'dealing' },
];
for (const vp of ['phone', 'desktop']) {
  const phone = vp === 'phone';
  console.log(`-- ${phone ? '390x844' : '1280x800'}`);
  const ctx = await browser.newContext({ viewport: phone ? { width: 390, height: 844 } : { width: 1280, height: 800 }, hasTouch: phone, isMobile: phone, serviceWorkers: 'block' });
  const page = await ctx.newPage(); const errs = [];
  page.on('pageerror', e => errs.push(String(e.stack || e).split('\n').slice(0, 2).join(' ')));
  await page.goto(BASE, { waitUntil: 'load' });
  await page.evaluate(() => { localStorage.removeItem('bridge-df-group'); localStorage.removeItem('bridge-dc-group'); localStorage.removeItem('bridge-ct-len'); localStorage.removeItem('bridge-lt-kind'); });
  await sleep(1500);
  await page.evaluate(d => { window.__dbg = d; window.__ls = []; new PerformanceObserver(l => { for (const e of l.getEntries()) window.__ls.push({ t: performance.now(), v: e.value, inp: e.hadRecentInput, src: (e.sources || []).map(s => ((s.node && (s.node.id || s.node.className)) || '?') + (window.__dbg ? '@' + Math.round(s.previousRect.y) + '>' + Math.round(s.currentRect.y) + 'h' + Math.round(s.previousRect.height) + '>' + Math.round(s.currentRect.height) : '')).join(',') }); }).observe({ type: 'layout-shift', buffered: false }); }, !!A.debug);
  for (const S of SCREENS) {
    await page.evaluate(b => document.querySelector(b).click(), S.btn);
    await page.waitForFunction(S.ready, null, { timeout: 30000 });
    await sleep(800);
    for (const [vi, v] of S.vals.entries()) {
      // (a free step, "Review missed" with nothing to review, changes the screen to a message; the step after it starts from that message)
      const free = S.free && (S.free.includes(v) || S.free.includes(S.vals[vi - 1]));
      const top = () => page.evaluate(id => Math.round(document.querySelector('#' + id + ' .bp-main').getBoundingClientRect().top), S.id);
      const t0 = await page.evaluate(() => performance.now()), y0 = await top();
      await page.selectOption(S.sel, v);
      // busy and the top in one evaluate: a problem arriving between two would count its own (bigger auction's) move as "while the worker looks"
      const { waited, y1 } = await page.evaluate(([b, id]) => ({ waited: (0, eval)('(' + b + ')')(), y1: Math.round(document.querySelector('#' + id + ' .bp-main').getBoundingClientRect().top) }), [S.busy.toString(), S.id]);
      if (!free) check(!waited || y1 === y0, `${S.name} menu -> ${v}: the problem area stays put while the worker looks (top ${y0} -> ${y1})`);
      await page.waitForFunction(S.ready, null, { timeout: 30000 });
      await sleep(500);
      const r = await page.evaluate(t0 => { const e = window.__ls.filter(x => x.t >= t0); return { cls: e.filter(x => !x.inp).reduce((n, x) => n + x.v, 0), ms: e.length ? Math.round(e[e.length - 1].t - t0) : 0, src: [...new Set(e.map(x => x.src))].join(' ') }; }, t0);
      if (free) { console.log(`     ${S.name} menu -> ${v}: (not checked, to or from a message) layout shift ${r.cls.toFixed(3)}`); continue; }
      check(r.cls < 0.06, `${S.name} menu -> ${v}${waited ? ' (waited for the worker)' : ''}: layout shift ${r.cls.toFixed(3)}${r.cls ? ` at ${r.ms} ms, ${r.src}` : ''}`);
    }
    await page.keyboard.press('Escape'); await sleep(400);
    // (goHome closes every practice screen left open)
    if (await page.evaluate(() => document.getElementById('home').classList.contains('hidden') || [...document.querySelectorAll('main > section')].filter(e => !e.classList.contains('hidden')).length > 1)) await page.evaluate(() => goHome());
    await sleep(300);
  }
  if (phone) {
    // polish29: 5- and 6-round auctions (~6% of deals) fit the 4-round space with shorter rows, so the table stays put
    // for any auction up to 6 rounds (before: 33 px lower a round past 4). Auctions of 1-6 rounds drawn into Defence's box.
    await page.evaluate(() => document.getElementById('defenceBtn').click());
    await page.waitForFunction(() => DF.phase === 'ask' && !!DF.p, null, { timeout: 30000 });
    const tops = await page.evaluate(() => {
      const view = { seats: { N: { kind: 'robot' }, E: { kind: 'robot' }, S: { kind: 'robot' }, W: { kind: 'robot' } }, auction: [], phase: 'done' };
      const box = document.querySelector('#dfAuction .df-auc'), bids = ['1C', '1D', '1H', '1S', '1N', '2C', '2D', '2H', '2S', '2N', '3C', '3D', '3H', '3S', '3N', '4C', '4D', '4H', '4S', '4N', '5C'];
      const out = [];
      for (const [n, dealer] of [[4, 'W'], [9, 'N'], [13, 'S'], [16, 'W'], [17, 'W'], [15, 'S'], [20, 'W'], [21, 'W'], [21, 'S'], [24, 'W']]) {
        const seats = 'WNES', s0 = seats.indexOf(dealer), au = [...Array(n)].map((_, i) => ({ by: seats[(s0 + i) % 4], call: i < n - 3 ? bids[i] : 'P' }));
        box.innerHTML = auctionGridHTML(view, au, dealer, 'None', 'S');
        out.push(`${Math.ceil((s0 + n) / 4)}r:${Math.round(document.querySelector('#defence .bp-main').getBoundingClientRect().top)}`);
      }
      return out;
    });
    check(new Set(tops.map(t => t.split(':')[1])).size === 1, `Defence: the table stays put for auctions of 1-6 rounds (${tops.join(' ')})`);
    await page.evaluate(() => goHome());
  }
  check(!errs.length, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
  await ctx.close();
}
await browser.close(); server.close();
console.log(fails ? `${fails} FAILED` : 'all ok');
process.exit(fails ? 1 : 0);
