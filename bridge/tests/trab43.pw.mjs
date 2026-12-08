// Trainer A/B (round 43 trcls43): proves a change to the trainers' class names (js/ and style.css together) renders the
// same. Serves the OLD full build (another copy of bridge/, e.g. from git archive) and this one side by side, puts the
// same problem on both (the old page's problem, through JSON, shown by the screens' own functions), and compares the
// computed styles and boxes of every element (with ::before, ::after, ::marker; custom properties left out), the page structure
// (tags, ids and classes, old trainer prefixes mapped to the shared tr- names) and full-page screenshots, on the
// defence, declarer, counting and "Your mistakes" screens (problem, wrong answer, right answer, details open), at desk,
// phone and 320x568, in light, dark, high contrast and high contrast dark with the four-colour deck.
//   git archive <base> bridge | tar -x -C /tmp/old
//   NODE_PATH=<dir with playwright-core> node tests/trab43.pw.mjs --old=/tmp/old/bridge [--vp=desk,phone,small] [--out=dir]
import fs from 'node:fs'; import path from 'node:path';
import { chromium, args, serve, sleep } from './lib/pw.mjs';
const A = args();
if (!A.old) throw new Error('--old=<old bridge/ folder> is needed');
const sN = await serve(), sO = await serve({ root: path.resolve(A.old) });
const browser = await chromium.launch({ channel: 'chrome' });
const VPS = { desk: [1280, 800, false], phone: [390, 844, true], small: [320, 568, true] };
const MODES = [['light', 'light', 0, 0], ['dark', 'dark', 0, 0], ['hc', 'light', 1, 0], ['hcdark4', 'dark', 1, 1]];
const OUT = A.out; if (OUT) fs.mkdirSync(OUT, { recursive: true });
let nCmp = 0, nDiff = 0, nShot = 0, nUnstable = 0, nEls = 0;
const pxPage = await (await browser.newContext()).newPage();
const pxDiff = (a, b) => pxPage.evaluate(async ([a, b]) => {
  const im = async s => { const bm = await createImageBitmap(await (await fetch('data:image/png;base64,' + s)).blob()); const cv = new OffscreenCanvas(bm.width, bm.height), x = cv.getContext('2d'); x.drawImage(bm, 0, 0); return x.getImageData(0, 0, bm.width, bm.height); };
  const A = await im(a), B = await im(b);
  if (A.width !== B.width || A.height !== B.height) return { n: -1, size: [A.width, A.height, B.width, B.height] };
  let n = 0, strong = 0;
  for (let i = 0; i < A.data.length; i += 4) { const d = Math.max(Math.abs(A.data[i] - B.data[i]), Math.abs(A.data[i + 1] - B.data[i + 1]), Math.abs(A.data[i + 2] - B.data[i + 2])); if (d) { n++; if (d > 24) strong++; } }
  return { n, strong };
}, [a.toString('base64'), b.toString('base64')]);
const snap = () => {
  const els = [document.documentElement, ...document.documentElement.querySelectorAll('*')], st = [], sig = [];
  const norm = c => c.replace(/\b(dr|df|dc)-(head|table|mover|youc|hid|you|cards|tricks|win|auc|ok|bad|count|line|lines)\b/g, 'tr-$2').replace(/\b(df|dc)-deal\b/g, '').trim().split(/\s+/).filter(Boolean).join('.');
  for (const e of els) {
    let s = '';
    for (const ps of [null, '::before', '::after', '::marker']) {
      const cs = getComputedStyle(e, ps);
      if (ps && (ps === '::marker' ? e.tagName !== 'LI' && e.tagName !== 'SUMMARY' : cs.content === 'none')) continue;
      s += (ps || '') + '{';
      for (let i = 0; i < cs.length; i++) { const p = cs[i]; if (!p.startsWith('--')) s += p + ':' + cs.getPropertyValue(p) + ';'; }
      s += '}';
    }
    const r = e.getBoundingClientRect(); s += `box{${[r.x, r.y, r.width, r.height].map(v => Math.round(v * 100) / 100)}}`;
    st.push(s);
    sig.push(e.tagName + (e.id ? '#' + e.id : '') + (typeof e.className === 'string' && e.className ? '.' + norm(e.className) : '') + (e.open ? '[open]' : ''));
  }
  return { st, sig };
};
// the boards "Your mistakes" finds its problems in (as tests/drills.pw.mjs), saved in History as South's
const SEED = () => Stats.open().then(() => {
  const rand = seededRand('trab43');
  let n = 0;
  for (let b = 1; n < 12 && b < 200; b++) {
    const dealer = boardDealer(b), vul = boardVul(b), hands = deal(rand), auction = [];
    while (!auctionOver(auction)) { const s = auctionTurn(dealer, auction), r = botCall(hands[s], s, dealer, auction, vul); auction.push({ by: s, call: r.call }); }
    const contract = finalContract(auction);
    if (!contract || contract.declarer === 'N') continue;
    const t = { phase: 'play', contract, hands, play: { tricks: [] }, auction, dealer, vul, seats: {} };
    for (let k = 0; k < 52; k++) { const s = playTurn(t.play, contract); let c; try { c = botPlayH(t, s); } catch (e) { c = null; } const L = legalPlays(hands, t.play, contract, s); applyPlay(t.play, contract, s, L.includes(c) ? c : L[0]); }
    const declTricks = tricksWon(t.play, contract).decl;
    const h = { board: b, dealer, vul, hands, auction, contract, tricks: t.play.tricks, declTricks, scoreNS: scoreNS(contract, declTricks, vul) };
    const r = { id: `p:ab:${b}:${hands.N.join('')}`, date: 1765180800000 - (12 - n) * 6e4, seat: 'S', mode: 'practice', table: 'Practice', h };
    r.role = statsRole(r); r.score = statsMine(r, h.scoreNS);
    Stats.list.push(r); Stats.keys.add(r.id); Stats.put(r); n++;
  }
  // and four boards where South's call strayed from the robots' (bidding problems, as tests/drillbid.pw.mjs)
  for (let b = 1, m = 0; m < 4 && b < 400; b++) {
    const dealer = boardDealer(b), vul = boardVul(b), hands = deal(rand), auction = [];
    let slip = false;
    while (!auctionOver(auction)) {
      const s = auctionTurn(dealer, auction), r = botCall(hands[s], s, dealer, auction, vul);
      if (s === 'S' && !slip && rand() < 0.6) {
        const legal = legalCalls(dealer, auction), v = bidValue(r.call);
        const near = legal.filter(x => x !== r.call && (x === 'P' || (bidValue(x) >= 0 && v >= 0 && Math.abs(bidValue(x) - v) <= 5)));
        if (near.length) { auction.push({ by: s, call: near[Math.floor(rand() * near.length)] }); slip = true; continue; }
      }
      auction.push(r.alert ? { by: s, call: r.call, alert: r.alert } : { by: s, call: r.call });
    }
    if (!slip) continue;
    const contract = finalContract(auction), declTricks = contract ? contract.level + 6 : null;
    const h = { board: b, dealer, vul, hands, auction, contract, tricks: [], declTricks, scoreNS: contract ? scoreNS(contract, declTricks, vul) : 0 };
    const r = { id: `p:abb:${b}:${hands.N.join('')}`, date: 1765180800000 - (20 - m) * 6e4, seat: 'S', mode: 'practice', table: 'Practice', h };
    r.role = statsRole(r); r.score = statsMine(r, h.scoreNS);
    Stats.list.push(r); Stats.keys.add(r.id); Stats.put(r); m++; n++;
  }
  return n;
});

for (const vp of (A.vp || 'desk,phone,small').split(',')) {
  const [w, h, touch] = VPS[vp];
  const mk = async base => {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch, serviceWorkers: 'block' });
    await ctx.route(/workers\.dev/, r => r.abort());
    const page = await ctx.newPage(); page.errs = [];
    page.on('pageerror', e => page.errs.push(String(e).split('\n')[0]));
    page.on('dialog', d => d.accept().catch(() => { }));
    page.base = base; page.ctx = ctx; return page;
  };
  const pN = await mk(sN.base), pO = await mk(sO.base), P = [pO, pN];
  const both = (f, a) => Promise.all(P.map(p => p.evaluate(f, a)));
  const home = () => Promise.all(P.map(async p => { await p.goto(p.base); await p.waitForFunction(() => typeof me !== 'undefined' && me.id).catch(() => { }); await sleep(800); }));
  const settle = async () => { // both pages stop changing by themselves (workers, timers), up to 10 s
    let last = '', same = 0;
    for (let t = 0; t < 20 && same < 2; t++) { const hs = (await both(() => document.body.innerHTML.length + ':' + document.body.innerHTML.slice(-3000))).join('|'); same = hs === last ? same + 1 : 0; last = hs; await sleep(400); }
  };
  const openAll = () => both(() => { for (const d of document.querySelectorAll('details')) if (d.closest(':is(#defence, #declarer, #drills, #counting)')) d.open = true; });
  const cmp = async name => {
    await settle();
    for (const [mn, scheme, hc, d4] of MODES) {
      if (vp === 'small' && mn === 'hc') continue;
      for (const p of P) await p.emulateMedia({ colorScheme: scheme });
      await both(([hc, d4]) => new Promise(r => { const e = document.documentElement; if (hc) e.setAttribute('data-contrast', 'high'); else e.removeAttribute('data-contrast'); if (d4) e.setAttribute('data-deck', '4'); else e.removeAttribute('data-deck'); requestAnimationFrame(() => requestAnimationFrame(r)); }), [hc, d4]);
      const shot = p => p.evaluate(() => scrollTo(0, 0)).then(() => p.screenshot({ fullPage: true, animations: 'disabled', caret: 'hide' }));
      const a = await pN.evaluate(snap), b = await pO.evaluate(snap), a2 = await pN.evaluate(snap);
      const sa = await shot(pN), sb = await shot(pO);
      nCmp++; nEls += a.st.length;
      if (a.st.join() !== a2.st.join()) { nUnstable++; console.log(`UNSTABLE ${vp} ${name} ${mn}`); }
      const diffs = [];
      if (a.st.length !== b.st.length) diffs.push(`element count ${a.st.length} vs ${b.st.length}`);
      else for (let i = 0; i < a.st.length; i++) {
        if (a.sig[i] !== b.sig[i]) diffs.push(`structure ${a.sig[i]} vs ${b.sig[i]}`);
        else if (a.st[i] !== b.st[i]) { const pb = new Set(b.st[i].split(';')); diffs.push(a.sig[i] + ' new-only: ' + a.st[i].split(';').filter(x => !pb.has(x)).slice(0, 4).join('; ').slice(0, 300)); }
      }
      if (diffs.length) { nDiff++; console.log(`DIFF ${vp} ${name} ${mn}: ${diffs.length}: ${diffs.slice(0, 4).join(' || ')}`); }
      // a few anti-aliased pixels on rounded corners can flip between two renders of the same page: retake both up to 3 times
      let d = sa.equals(sb) ? { n: 0 } : await pxDiff(sa, sb);
      for (let k = 0; k < 3 && d.n; k++) { await sleep(300); const ra = await shot(pN), rb = await shot(pO); d = ra.equals(rb) ? { n: 0 } : await pxDiff(ra, rb); }
      if (d.n) { { nShot++; console.log(`SHOT ${vp} ${name} ${mn}: ${JSON.stringify(d)}`); if (OUT) { fs.writeFileSync(`${OUT}/${vp}-${name}-${mn}-new.png`, sa); fs.writeFileSync(`${OUT}/${vp}-${name}-${mn}-old.png`, sb); } } }
    }
    for (const p of P) await p.emulateMedia({ colorScheme: 'light' });
    await both(() => { document.documentElement.removeAttribute('data-contrast'); document.documentElement.removeAttribute('data-deck'); });
    console.log(`${vp} ${name} ok`);
  };
  const clickBoth = sel => Promise.all(P.map(p => p.click(sel, { timeout: 5000 })));

  // defence and declarer: the old page's problem on both; asked, wrong answer, right answer
  for (const [btn, S, K, tab, pre] of [['defenceBtn', 'DF', 'DF_K', 'dfTable', 'df'], ['declarerBtn', 'DC', 'DC_K', 'dcTable', 'dc']]) {
    await home(); await clickBoth('#' + btn);
    await Promise.all(P.map(p => p.waitForFunction(S => window[S] ? window[S].phase === 'ask' : eval(S).phase === 'ask', S, { timeout: 60000 })));
    const pj = await pO.evaluate(S => JSON.stringify(eval(S).p), S);
    const show = () => both(([K, pj]) => { trShow(eval(K), JSON.parse(pj)); }, [K, pj]);
    const p = JSON.parse(pj), best = p.dd[p.best[0]], wrong = p.legal.find(c => p.dd[c] !== best);
    await show(); await sleep(300); await cmp(pre + '-ask'); await openAll(); await cmp(pre + '-ask-open');
    if (wrong) { await clickBoth(`#${tab} .rk.play[data-play="${wrong}"]`); await sleep(500); await openAll(); await cmp(pre + '-wrong'); }
    await show(); await sleep(300); await clickBoth(`#${tab} .rk.play[data-play="${p.best[0]}"]`); await sleep(500); await openAll(); await cmp(pre + '-right');
  }
  // counting (its classes did not change; the screen is checked all the same)
  await home(); await clickBoth('#countingBtn');
  await Promise.all(P.map(p => p.waitForFunction(() => CT.d, null, { timeout: 60000 })));
  const cj = await pO.evaluate(() => JSON.stringify(CT.d));
  await both(cj => ctShow(JSON.parse(cj)), cj); await sleep(500); await openAll(); await cmp('ct-watch');
  // Your mistakes: the same History on both, the old page's problem and solution on both
  await home(); await both(SEED); await clickBoth('#drillsBtn');
  await Promise.all(P.map(p => p.waitForFunction(() => DR.sol && !drToScan().length && !drBidToScan().length, null, { timeout: 120000 })));
  const items = await pO.evaluate(() => JSON.stringify(drS().items));
  const cur = await pO.evaluate(() => JSON.stringify({ cur: DR.cur, sol: DR.sol }));
  const drShowIt = ([items, cur]) => { const s = drS(); s.items = JSON.parse(items); const c = JSON.parse(cur); DR.cur = s.items.find(i => i.k === c.cur.k) || c.cur; DR.sol = c.sol; DR.pick = null; DR.solErr = false; drRender(); };
  await both(drShowIt, [items, cur]); await sleep(400); await cmp('dr-ask'); await openAll(); await cmp('dr-ask-open');
  const c0 = JSON.parse(cur), wrongDr = c0.sol && Object.keys(c0.sol).find(k => c0.sol[k] < Math.max(...Object.values(c0.sol)));
  if (wrongDr) { await both(c => drChoose(c), wrongDr); await sleep(400); await openAll(); await cmp('dr-wrong'); }
  const bid = await pO.evaluate(() => { const it = drS().items.find(i => i.kind === 'bid'); return it && it.k; });
  if (bid) {
    await both(k => { DR.cur = drS().items.find(i => i.k === k); DR.pick = null; DR.sol = null; drRender(); }, bid); await sleep(400); await cmp('dr-bid');
    await clickBoth('[data-drcall="P"]').catch(e => console.log('  no pass button: ' + e.message.split('\n')[0])); await sleep(4000); await openAll(); await cmp('dr-bid-answer');
  } else console.log(`  ${vp}: no bidding problem`);
  for (const p of P) if (p.errs.length) console.log(`  ${vp} ${p === pN ? 'new' : 'old'} page errors: ${p.errs.slice(0, 3).join(' | ')}`);
  await pN.ctx.close(); await pO.ctx.close();
}
await browser.close(); sN.server.close(); sO.server.close();
console.log(`${nCmp} comparisons (${nEls} elements), ${nDiff} with computed-style or structure differences, ${nShot} with screenshot differences, ${nUnstable} unstable`);
process.exit(nDiff || nShot ? 1 : 0);
