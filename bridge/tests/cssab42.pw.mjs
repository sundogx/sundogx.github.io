// CSS A/B (round 42 html42): proves a style.css refactor renders the same. At each screen (home, Options, the table in the
// auction and in play, last trick, board end, hand record, review, every home tool, new practice, system card) and in
// light, dark, high-contrast and high-contrast dark with the four-colour deck, it compares in the same page the computed
// styles of every element (with ::before, ::after, ::marker, ::placeholder; custom properties left out) and a full-page
// screenshot under the current inline CSS and under OLD css swapped into <style id="css">. A second screenshot under the
// current CSS is the A/A control (clocks, carets). Rasterization alone flips a few anti-aliased corner pixels after the
// swap (also with identical CSS); "strong" counts pixels that differ by more than 24 in a channel. It also lists the
// rules that never matched an element (--out=dir writes unmatched.txt and the differing screenshots).
//   git show <base>:bridge/style.min.css > /tmp/old.css
//   NODE_PATH=<dir with playwright-core> node tests/cssab42.pw.mjs --old=/tmp/old.css [--vp=desk,phone,small,land,land2,tab] [--only=table+tools] [--out=dir]
import fs from 'node:fs';
import { chromium, args, serve, sleep } from './lib/pw.mjs';
const A = args();
if (!A.old) throw new Error('--old=<old style.min.css> is needed');
const OLD = fs.readFileSync(A.old, 'utf8');
const { server, base } = await serve();
const browser = await chromium.launch({ channel: 'chrome' });
const VPS = { desk: [1280, 800, false], phone: [390, 844, true], small: [320, 568, true], land: [844, 390, true], land2: [568, 320, true], tab: [768, 1024, true] };
const OUT = A.out; if (OUT) fs.mkdirSync(OUT, { recursive: true });
let nUnstable = 0, nNoisy = 0, nCmp = 0, nDiff = 0, nShotDiff = 0; const matched = new Set(); let allRules = null;
const pxPage = await (await browser.newContext()).newPage();
// pixels that differ between a and b, outside those that also differ between a and a2 (the A/A control: clocks, carets)
const pxDiff = (a, b, c) => pxPage.evaluate(async ([a, b, c]) => {
  const im = async s => { const bm = await createImageBitmap(await (await fetch('data:image/png;base64,' + s)).blob()); const cv = new OffscreenCanvas(bm.width, bm.height), x = cv.getContext('2d'); x.drawImage(bm, 0, 0); return x.getImageData(0, 0, bm.width, bm.height); };
  const A = await im(a), B = await im(b), C = c ? await im(c) : null;
  if (A.width !== B.width || A.height !== B.height) return { n: -1, size: [A.width, A.height, B.width, B.height] };
  let n = 0, noise = 0, strong = 0, maxd = 0, bb = [1e9, 1e9, 0, 0];
  for (let i = 0; i < A.data.length; i += 4) {
    const d = A.data[i] !== B.data[i] || A.data[i + 1] !== B.data[i + 1] || A.data[i + 2] !== B.data[i + 2];
    if (!d) continue;
    const nz = C && (A.data[i] !== C.data[i] || A.data[i + 1] !== C.data[i + 1] || A.data[i + 2] !== C.data[i + 2]);
    if (nz) { noise++; continue; }
    const dd = Math.max(Math.abs(A.data[i] - B.data[i]), Math.abs(A.data[i + 1] - B.data[i + 1]), Math.abs(A.data[i + 2] - B.data[i + 2])); maxd = Math.max(maxd, dd); if (dd > 24) strong++;
    n++; const p = i / 4, x = p % A.width, y = (p / A.width) | 0; bb = [Math.min(bb[0], x), Math.min(bb[1], y), Math.max(bb[2], x), Math.max(bb[3], y)];
  }
  return { n, noise, strong, maxd, bb };
}, [a.toString('base64'), b.toString('base64'), c && c.toString('base64')]);
const pxSame0 = async (a, b, c) => (await pxDiff(a, b, c)).n === 0;
const pxSame = async (a, b, c) => { const d = await pxDiff(a, b, c); return d.n === 0; };
const pxCount = async (a, b) => JSON.stringify(await pxDiff(a, b));
const MODES = [['light', 'light', 0, 0], ['dark', 'dark', 0, 0], ['hc', 'light', 1, 0], ['hcdark4', 'dark', 1, 1]];
const snap = () => {
  const els = [document.documentElement, ...document.documentElement.querySelectorAll('*')], out = [];
  for (const e of els) {
    let s = '';
    for (const ps of [null, '::before', '::after', '::marker', '::placeholder']) {
      const cs = getComputedStyle(e, ps);
      if (ps && (ps === '::marker' ? e.tagName !== 'LI' && e.tagName !== 'SUMMARY' : ps === '::placeholder' ? e.tagName !== 'INPUT' : cs.content === 'none')) continue;
      s += (ps || '') + '{';
      for (let i = 0; i < cs.length; i++) { const p = cs[i]; if (!p.startsWith('--')) s += p + ':' + cs.getPropertyValue(p) + ';'; }
      s += '}';
    }
    out.push(s);
  }
  return out;
};
const cover = () => {
  const res = [], walk = (rules, m) => { for (const r of rules) {
    if (r.cssRules && !r.selectorText) walk(r.cssRules, m + (r.conditionText || r.media?.mediaText || '') + '|');
    else if (r.selectorText) {
      const sel = r.selectorText.replace(/::?(-webkit-[\w-]+|before|after|placeholder|marker|backdrop|selection|first-line|first-letter)(\([^)]*\))?/g, '')
        .replace(/:(hover|focus-visible|focus-within|focus|active|visited)/g, '');
      let hit = false; try { hit = !!document.querySelector(sel.trim() || '*'); } catch (e) { hit = 'bad'; }
      res.push([m + r.selectorText, hit]);
    } } };
  walk(document.getElementById('css').sheet.cssRules, '');
  return res;
};
const css = (page, t) => page.evaluate(t => new Promise(r => { document.getElementById('css').textContent = t; requestAnimationFrame(() => requestAnimationFrame(r)); }), t);
for (const vp of (A.vp || 'desk,phone,small').split(',')) {
  const [w, h, touch] = VPS[vp];
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch, serviceWorkers: 'block' });
  await ctx.route(/workers\.dev/, r => r.abort());
  let page = await ctx.newPage(); const errs = [];
  page.on('pageerror', e => errs.push(String(e)));
  page.on('dialog', d => d.accept().catch(() => { }));
  const NEW = await (async () => { await page.goto(base); await page.waitForFunction(() => typeof me !== 'undefined' && me.id).catch(() => { }); await sleep(1200); return page.evaluate(() => document.getElementById('css').textContent); })();
  const ev = (...a) => page.evaluate(...a).catch(e => { errs.push(e.message.split('\n')[0]); });
  const click = async sel => { const el = await page.$(sel); if (!el || !(await el.isVisible().catch(() => false))) return false; try { await el.click({ timeout: 2000 }); return true; } catch { return false; } };
  const closeM = async () => { for (let i = 0; i < 4 && await page.$('#modalRoot .modal'); i++) { await page.keyboard.press('Escape'); await sleep(200); } };
  const home = async () => { await closeM(); await page.goto(base); await page.waitForFunction(() => typeof me !== 'undefined' && me.id).catch(() => { }); await sleep(700); };
  const st = () => page.evaluate(() => typeof T !== 'undefined' && T && { phase: T.phase, turn: turnSeat(T), me: mySeat(T), tricks: T.play.tricks.length, decl: T.contract && T.contract.declarer, modal: !!document.querySelector('#modalRoot .modal') }).catch(() => null);
  const playOn = async (stopAt = () => false, budget = 90000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < budget) {
      const s = await st(); if (!s) { await sleep(200); continue; }
      if (s.phase === 'done' || stopAt(s)) return s;
      if (s.modal) { await closeM(); continue; }
      await ev(() => {
        const m = mySeat(T), P = { N: 'S', S: 'N', E: 'W', W: 'E' }, ts = turnSeat(T);
        if (T.claim && T.claim.need && T.claim.need.includes(m) && !(T.claim.acc || {})[m]) return doAct('respond', true);
        if (T.phase === 'auction' && ts === m) { const r = botCall(T.hands[m], m, T.dealer, T.auction, T.vul); return doAct('call', typeof r === 'string' ? r : r && r.call || 'P'); }
        if (T.phase === 'play' && (ts === m || (T.contract.declarer === m && ts === P[m]))) { const L = myLegal(T, ts); if (L.length) doAct('card', ts, L[0]); }
      });
      await sleep(150);
    }
    console.log(`  ${vp}: playOn budget`); return st();
  };
  const shotP = async () => { await page.evaluate(() => scrollTo(0, 0)); return page.screenshot({ fullPage: true, animations: 'disabled', caret: 'hide' }); };
  const cmp = async name => { try { await cmp1(name); } catch (e) { console.log(`ERROR ${vp} ${name}: ${e.message.split('\n')[0]}`); if (page.isClosed()) { page = await ctx.newPage(); page.on('dialog', d => d.accept().catch(() => { })); await home(); } } };
  const cmp1 = async name => {
    await sleep(500);
    // wait until the page stops changing by itself (robots, timers), up to 15 s
    { let last = '', same = 0; for (let t = 0; t < 30 && same < 3; t++) { const h = await page.evaluate(() => document.body.innerHTML.length + ':' + document.body.innerHTML.slice(-2000)).catch(() => ''); same = h === last ? same + 1 : 0; last = h; await sleep(500); } }
    for (const [mn, scheme, hc, d4] of MODES) {
      if (vp === 'small' && mn === 'hc') continue;
      await page.emulateMedia({ colorScheme: scheme });
      await ev(([hc, d4]) => { const r = document.documentElement; if (hc) r.setAttribute('data-contrast', 'high'); else r.removeAttribute('data-contrast'); if (d4) r.setAttribute('data-deck', '4'); else r.removeAttribute('data-deck'); }, [hc, d4]);
      await css(page, NEW);
      let a, b, a2, sa, sb, sa2, tries = 0;
      do {
        if (tries) await sleep(700);
        await css(page, NEW);
        a = await page.evaluate(snap); sa = await shotP();
        await css(page, OLD);
        b = await page.evaluate(snap); sb = await shotP();
        await css(page, NEW);
        a2 = await page.evaluate(snap); sa2 = await shotP();
      } while (++tries < 4 && (a.length !== a2.length || a.length !== b.length || a.some((x, i) => x !== a2[i])));
      for (const [k, hit] of await page.evaluate(cover)) { if (allRules) allRules.add(k); if (hit) matched.add(k); }
      nCmp++;
      const diffs = [];
      if (a.length !== a2.length || a.some((x, i) => x !== a2[i])) { nUnstable++; console.log(`UNSTABLE ${vp} ${name} ${mn}: the page changed by itself (A/A)`); }
      if (a.length !== b.length) diffs.push(`element count ${a.length} vs ${b.length}`);
      else for (let i = 0; i < a.length; i++) if (a[i] !== b[i] && a[i] === a2[i]) {
        const pa = a[i].split(';'), pb = new Set(b[i].split(';'));
        const desc = await page.evaluate(i => { const e = [document.documentElement, ...document.documentElement.querySelectorAll('*')][i]; return e ? e.tagName + (e.id ? '#' + e.id : '') + (e.className && typeof e.className === 'string' ? '.' + e.className.trim().replace(/\s+/g, '.') : '') : '?'; }, i);
        diffs.push(desc + ' new-only: ' + pa.filter(x => !pb.has(x)).slice(0, 4).join('; ').slice(0, 300));
      }
      const shotSame = sa.equals(sb) || !sa.equals(sa2) && await pxSame(sa, sb, sa2);
      if (diffs.length) { nDiff++; console.log(`DIFF ${vp} ${name} ${mn}: ${diffs.length} elements: ${diffs.slice(0, 4).join(' || ')}`); }
      if (!sa.equals(sa2)) nNoisy++;
      if (!shotSame) { nShotDiff++; console.log(`SHOT ${vp} ${name} ${mn}: screenshots differ (${await pxCount(sa, sb)})`); if (OUT) { fs.writeFileSync(`${OUT}/${vp}-${name}-${mn}-new.png`, sa); fs.writeFileSync(`${OUT}/${vp}-${name}-${mn}-old.png`, sb); } }
      if (OUT && mn === 'light') fs.writeFileSync(`${OUT}/${vp}-${name}.png`, sa);
    }
    await page.emulateMedia({ colorScheme: 'light' }); await ev(() => { document.documentElement.removeAttribute('data-contrast'); document.documentElement.removeAttribute('data-deck'); });
    process.stdout.write(`${vp} ${name} ok\n`);
  };
  allRules = allRules || new Set();
  const ONLY = A.only ? A.only.split('+') : null, part = n => !ONLY || ONLY.includes(n);
  if (part('table')) {
  await cmp('home');
  if (await click('#home [data-options]')) { await sleep(700); await cmp('options'); await closeM(); }
  await click('#practiceBtn'); await sleep(1000);
  await playOn(s => s.phase === 'auction' && s.turn === s.me); await sleep(300); await cmp('auction');
  if (await click('#sideBtn')) { await sleep(400); await cmp('auction-side'); await click('#sideClose') || await click('#sideBtn'); await sleep(300); }
  if (await click('#moreBtn')) { await sleep(400); await cmp('more'); await click('#moreBtn'); await sleep(300); }
  if (await click('#hintBtn')) { await sleep(1200); await cmp('hint'); await closeM(); }
  let s;
  for (let b = 0; b < 6; b++) { s = await playOn(s => s.phase === 'play' && s.turn && (s.turn === s.me || s.decl === s.me && s.turn === { N: 'S', S: 'N', E: 'W', W: 'E' }[s.me])); if (s && s.phase === 'play') break; await closeM(); await click('#tableView [data-next]'); await sleep(1000); }
  await sleep(500); await cmp('play');
  await playOn(s => s.phase === 'play' && s.tricks >= 4); await sleep(400); await cmp('play4');
  if (await click('#lastTrickBtn')) { await sleep(400); await cmp('lasttrick'); await closeM(); }
  await playOn(); await sleep(1500); await cmp('done');
  if (await click('#tableView [data-record]') || await click('[data-record]')) { await sleep(1000); await cmp('record'); await closeM(); }
  if (await click('[data-review]')) { await sleep(900); for (let i = 0; i < 6; i++) { await page.keyboard.press('ArrowRight'); await sleep(120); } await cmp('review'); await closeM(); }
  }
  if (part('tools')) for (const id of ['bidPracticeBtn', 'convBtn', 'flashBtn', 'explorerBtn', 'drillsBtn', 'scoringBtn', 'progBtn', 'leadTrainerBtn', 'countingBtn', 'defenceBtn', 'declarerBtn', 'dealGenBtn', 'solverBtn', 'handEvalBtn', 'chalBtn', 'dailyBtn']) {
    await home(); if (!(await click('#' + id))) { console.log(`  ${vp}: no ${id}`); continue; }
    await sleep(2500); await cmp(id);
  }
  if (part('tools')) {
  await home(); await ev(() => PracticeModes.show()); await sleep(600); await cmp('practicemodes'); await closeM();
  await home(); await ev(() => typeof showSystemCard === 'function' && showSystemCard()); await sleep(800); await cmp('syscard'); await closeM();
  }
  if (errs.length) console.log(`  ${vp} page errors: ${errs.slice(0, 3).join(' | ')}`);
  await ctx.close();
}
await browser.close(); server.close();
const un = [...allRules].filter(k => !matched.has(k));
if (A.out) fs.writeFileSync(`${A.out}/unmatched.txt`, un.join('\n'));
console.log(`${nUnstable} unstable; ${nCmp} comparisons, ${nDiff} with computed-style differences, ${nShotDiff} with screenshot differences (${nNoisy} noisy in the A/A control, compared outside the noise); ${un.length} of ${allRules.size} rules never matched`);
