// Missed problems come back (js/defence.js, js/declarer.js) in real Chrome, 390 and 1280 px, light and dark.
//   NODE_PATH=<dir with node_modules/playwright-core> node tests/missed.pw.mjs [--shots=<dir>] [--headed]
// For both screens: a wrong card saves the problem (localStorage, note in the result, "missed 1" in the score line,
// "Review missed (1)" in the menu); Review missed shows it again at once with no worker (same deal, a Review note), right
// moves it to box 1, wrong back to box 0; with nothing saved, a message and New problems; a saved problem that is due
// comes back between new ones after a reload (never two reviews in a row) while the worker still finds new ones; a late
// message from the worker of before the switch is ignored; junk in storage is dropped quietly; no sideways scrolling,
// dark mode readable, no page errors.
import { createRequire } from 'node:module';
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const require = createRequire(path.join(process.env.NODE_PATH || process.cwd(), 'x.js'));
const { chromium } = require('playwright-core');
const A = Object.fromEntries(process.argv.slice(2).map(a => { const m = /^--([^=]+)(?:=(.*))?$/.exec(a); return m ? [m[1], m[2] ?? '1'] : [a, '1']; }));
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
const shots = A.shots ? path.resolve(A.shots) : null; if (shots) fs.mkdirSync(shots, { recursive: true });

const SCREENS = [
  { id: 'defence', btn: '#defenceBtn', v: 'DF', pre: 'df', key: 'bridge-df-missed', stat: 'bridge-df' },
  { id: 'declarer', btn: '#declarerBtn', v: 'DC', pre: 'dc', key: 'bridge-dc-missed', stat: 'bridge-dc' },
];
for (const S of SCREENS) for (const vp of ['phone', 'desktop']) {
  const phone = vp === 'phone', W = phone ? 390 : 1280, dark = phone; // phone in dark, desktop in light (both checked below)
  console.log(`-- ${S.id} ${W} px`);
  const ctx = await browser.newContext({ viewport: phone ? { width: 390, height: 844 } : { width: 1280, height: 800 }, hasTouch: phone, isMobile: phone, serviceWorkers: 'block', colorScheme: dark ? 'dark' : 'light' });
  const page = await ctx.newPage(); const errs = [];
  page.on('pageerror', e => errs.push(String(e.stack || e).split('\n').slice(0, 2).join(' ')));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push('console: ' + m.text()); });
  const tap = sel => phone ? page.tap(sel, { timeout: 5000 }) : page.click(sel, { timeout: 5000 });
  const ev = (f, a) => page.evaluate(f, a);
  const st = () => ev(S => window[S.v], S).catch(() => null);
  const X = (expr) => ev(new Function('return ' + expr));
  const overflow = () => ev(() => document.documentElement.scrollWidth - window.innerWidth);
  const V = S.v, P = S.pre;
  await page.goto(BASE, { waitUntil: 'load' });
  // junk in storage: dropped quietly
  await ev(S => { localStorage.setItem(S.key, '{"v":1,"items":[{"id":"x","p":{"hands":1},"box":0,"due":0,"at":0},7,null]}'); }, S);
  await sleep(800);
  await tap(S.btn);
  await page.waitForFunction(new Function(`return ${V}.phase === 'ask'`), null, { timeout: 40000 });
  check(await X(`${V}.miss.length === 0 && !${V}.rev && !/missed/.test(document.getElementById('${P}Score').textContent)`), 'junk in storage dropped, no review');
  check(await X(`document.querySelector('#${P}Group option[value="missed"]').textContent === 'Review missed (0)'`), 'menu: Review missed (0)');
  // a wrong card: saved
  const Q = await X(`({ legal: ${V}.p.legal, dd: ${V}.p.dd, best: ${V}.p.best, id: ${P}MissId(${V}.p) })`);
  const wrong = Q.legal.find(c => Q.dd[c] < Q.dd[Q.best[0]]);
  await tap(`#${P}Table [data-play="${wrong}"]`);
  const saved = await ev(S => JSON.parse(localStorage.getItem(S.key)), S);
  check(saved && saved.items.length === 1 && saved.items[0].box === 0 && saved.items[0].id === Q.id, 'wrong card: problem saved at box 0');
  check(await X(`/Saved in Review missed: it comes back tomorrow or after 5 other problems\\./.test(document.getElementById('${P}Result').textContent)`), 'result says it is saved and when it comes back');
  check(await X(`/to review 1$/.test(document.getElementById('${P}Score').textContent) && document.querySelector('#${P}Group option[value="missed"]').textContent === 'Review missed (1)'`), 'score line "to review 1", menu "Review missed (1)": ' + await page.textContent(`#${P}Score`));
  check((await overflow()) <= 0, 'no sideways scrolling (wrong, saved)');
  if (shots) await page.screenshot({ path: path.join(shots, `${W}-${S.id}-saved.png`), fullPage: true });
  // Review missed: the same problem at once, no worker; a late message from the old worker is ignored
  const oldGen = await X(`${V}.gen`);
  await page.selectOption(`#${P}Group`, 'missed');
  await tap(`[data-${P}next]`);
  check(await X(`${V}.phase === 'ask' && ${V}.rev === ${JSON.stringify(Q.id)} && ${P}MissId(${V}.p) === ${JSON.stringify(Q.id)} && !${V}.w`), 'Review missed: the saved problem, no worker');
  check(await X(`/Review: a problem you missed before\\./.test(document.getElementById('${P}Info').textContent) && localStorage.getItem('bridge-${P}-group') !== 'missed'`), 'Review note shown; the review choice is not kept');
  await X(`(${P}Got({ gen: ${oldGen}, p: { junk: 1 } }), 1)`);
  check(await X(`${V}.phase === 'ask' && ${V}.rev && !${V}.ahead`), 'late message from the old worker ignored');
  check(await X(`[...document.querySelectorAll('#${P}Table .rk.play')].map(b => b.dataset.play).sort().join() === ${V}.p.legal.slice().sort().join()`), 'review: exactly the legal cards playable');
  check((await overflow()) <= 0, 'no sideways scrolling (review)');
  if (shots) await page.screenshot({ path: path.join(shots, `${W}-${S.id}-review.png`), fullPage: true });
  await tap(`#${P}Table [data-play="${Q.best[0]}"]`);
  check(await X(`${V}.miss[0].box === 0 && /Practice before it is due: not counted in your score/.test(document.getElementById('${P}Result').textContent) && JSON.parse(localStorage.getItem('${S.stat}')).n === 1 && /Right 0 of 1/.test(document.getElementById('${P}Score').textContent)`), 'right before due: practice, no promotion, not in the score');
  if (dark) check(await X(`(() => { const p = document.querySelector('#${P}Result .note'), m = getComputedStyle(p).color.match(/\\d+/g).map(Number); return m[0] + m[1] + m[2] > 300; })()`), 'dark mode: the note is light');
  if (shots) await page.screenshot({ path: path.join(shots, `${W}-${S.id}-review-right.png`), fullPage: true });
  await page.keyboard.press('n');
  check(await X(`${V}.phase === 'ask' && ${V}.rev === ${JSON.stringify(Q.id)}`), 'N: the only saved problem again (review goes through all)');
  await tap(`#${P}Table [data-play="${wrong}"]`);
  check(await X(`${V}.miss[0].box === 0 && JSON.parse(localStorage.getItem('${S.key}')).items[0].box === 0 && JSON.parse(localStorage.getItem('${S.stat}')).n === 1 && /^Practice before it is due \\(not counted/.test(document.querySelector('#${P}Result .note').textContent)`), 'wrong before due: box 0, not in the score');
  // leaving in Review missed and coming back: new problems again, the menu shows the kept group
  await page.keyboard.press('Escape'); await tap(S.btn);
  check(await X(`${V}.group === 'all' && document.getElementById('${P}Group').value === 'all' && ${V}.phase !== 'empty' && !${V}.rev`), 'reopened: back in the kept group, not Review missed');
  await page.waitForFunction(new Function(`return ${V}.phase === 'ask'`), null, { timeout: 40000 }).catch(() => { });
  // due after a reload: it comes back between new ones, the worker still works
  await ev(S => { const v = JSON.parse(localStorage.getItem(S.key)); v.items[0].due = 0; localStorage.setItem(S.key, JSON.stringify(v)); }, S);
  await page.reload({ waitUntil: 'load' }); await sleep(800);
  await tap(S.btn);
  check(await X(`${V}.phase === 'ask' && ${V}.rev === ${JSON.stringify(Q.id)}`), 'after a reload: the due problem comes back first');
  await page.waitForFunction(new Function(`return !!${V}.ahead`), null, { timeout: 40000 }).catch(() => { });
  check(await X(`!!${V}.ahead`), 'the worker found a new problem meanwhile');
  const n0 = await ev(S => JSON.parse(localStorage.getItem(S.stat)).n, S);
  await tap(`#${P}Table [data-play="${Q.best[0]}"]`);
  check(await X(`${V}.miss[0].box === 1 && /It comes back in 3 days or after 15 other problems\\./.test(document.getElementById('${P}Result').textContent)`) && await ev(S => JSON.parse(localStorage.getItem(S.stat)).n, S) === n0 + 1, 'right when due: box 1, comes back in 3 days, counted');
  await page.keyboard.press('n');
  check(await X(`${V}.phase === 'ask' && !${V}.rev`), 'next: a new problem (not two reviews in a row, though still due by count)');
  // nothing saved: a message and New problems
  await ev(S => localStorage.removeItem(S.key), S);
  await page.keyboard.press('Escape'); await tap(S.btn);
  await page.selectOption(`#${P}Group`, 'missed');
  check(await X(`${V}.phase === 'empty' && /No missed problems to review/.test(document.getElementById('${P}Info').textContent) && !${V}.w`), 'nothing saved: message, no worker');
  check(await X(`document.activeElement && document.activeElement.matches('[data-${P}new]') && document.querySelector('#${P}Info [role=status]')`), 'empty: message is a status, focus on New problems');
  if (shots) await page.screenshot({ path: path.join(shots, `${W}-${S.id}-empty.png`), fullPage: true });
  await tap(`[data-${P}new]`);
  check(await X(`(${V}.phase === 'finding' || ${V}.phase === 'ask') && ${V}.group === 'all' && document.getElementById('${P}Group').value === 'all'`), 'New problems: back to new problems');
  check(await X(`document.activeElement && document.activeElement.id === '${P}Group'`), 'focus stays in the screen (the menu) while finding');
  await page.waitForFunction(new Function(`return ${V}.phase === 'ask'`), null, { timeout: 40000 }).catch(() => { });
  check(await X(`${V}.phase === 'ask' && !${V}.rev`), 'a new problem comes');
  // the other colour scheme too
  await page.emulateMedia({ colorScheme: dark ? 'light' : 'dark' });
  check((await overflow()) <= 0, 'no sideways scrolling (other colour scheme)');
  if (shots) await page.screenshot({ path: path.join(shots, `${W}-${S.id}-${dark ? 'light' : 'dark'}.png`), fullPage: true });
  await page.keyboard.press('Escape');
  check(await X(`!${V}.w && !${V}.on`), 'Escape: worker closed');
  check(!errs.length, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
  await ctx.close();
}
await browser.close(); server.close();
console.log(fails ? `${fails} FAILED` : 'all ok');
process.exitCode = fails ? 1 : 0;
