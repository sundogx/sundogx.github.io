// Convention practice (js/conventions.js) in real Chrome, phone (390 px) and desktop (1280 px), light and dark.
//   NODE_PATH=<dir with node_modules/playwright-core> node tests/conventions.pw.mjs [--opening-only] [--shots=<dir>] [--headed]
// Home > Conventions opens Bidding practice on a Stayman deal; bidding the robots' calls through the bidding
// box (taps, then keys) gives a result whose convention part says the key call was right and counts it; a wrong call
// is counted wrong; the Deals menu changes the deal before your first call; Any deal goes back to random deals;
// Uncontested keeps E-W silent on a non-competitive convention; Options > Deals in practice > A convention deals a
// practice board whose robots' auction uses it; the home groups have no empty slot on a phone; no sideways scroll,
// no page errors; the idle first-deal search on page load runs only for a convention used in the last 14 days.
import { chromium, serve, args, checks, sleep, ROOT } from './lib/pw.mjs';
import fs from 'node:fs'; import path from 'node:path';
const A = args();
const srv = await serve({
  route(p, req, res) {
    // Exercise the owned source in the page and worker without rebuilding the shared minified files.
    if (p !== '/js/min/conventions.js') return false;
    res.writeHead(200, { 'content-type': 'text/javascript' });
    fs.createReadStream(path.join(ROOT, 'js/conventions.js')).pipe(res);
    return true;
  },
});
const browser = await chromium.launch({ channel: 'chrome', headless: !A.headed });
const { check, done } = checks();
const shots = A.shots ? path.resolve(A.shots) : null; if (shots) fs.mkdirSync(shots, { recursive: true });

{
  console.log('-- opening a convention deal');
  const ctx = await browser.newContext({ serviceWorkers: 'block' });
  const page = await ctx.newPage(); const errs = [];
  page.on('pageerror', e => errs.push(String(e)));
  await page.goto(srv.base, { waitUntil: 'load' });
  await page.waitForFunction(() => typeof Conv !== 'undefined');
  // Hold actual replies at the page boundary so keyboard and pointer actions come first.
  await page.evaluate(() => {
    const worker = Conv.worker(), receive = worker.onmessage, send = worker.postMessage.bind(worker);
    worker.postMessage = message => send({ ...message, seed: 'opening-regression', ms: 5000 });
    window.convReplies = [];
    worker.onmessage = event => window.convReplies.push(() => receive.call(worker, event));
  });
  const launch = page.locator('#convBtn');
  const status = page.getByRole('status').filter({ hasText: 'Looking for a Stayman deal' });
  const release = async () => {
    await page.waitForFunction(() => window.convReplies.length > 0, null, { timeout: 5000 });
    await page.evaluate(() => window.convReplies.shift()());
  };
  await launch.press('Enter');
  check(await status.isVisible() && await launch.evaluate(el => el === document.activeElement), 'pending search announces loading and keeps focus on Conventions');
  await page.keyboard.press('Tab');
  await release();
  check(await page.evaluate(() => !BP.on && !Conv.opening && document.activeElement.id === 'flashBtn') && await status.count() === 0, 'Tab cancels the opening and a late reply leaves focus on the next control');

  if (!await page.evaluate(() => BP.on)) {
    const other = page.locator('#flashBtn');
    await other.hover();
    // Some pointer activations leave focus behind. Deliver the reply before the eventual click.
    await other.evaluate(el => el.addEventListener('mousedown', e => e.preventDefault(), { once: true }));
    await launch.press('Enter');
    await page.mouse.down();
    await release();
    check(await page.evaluate(() => !BP.on && !Conv.opening && document.activeElement.id === 'convBtn') && await status.count() === 0, 'pointer down on another control cancels before focus or click');
    await page.mouse.move(0, 0);
    await page.mouse.up();
  }
  if (!await page.evaluate(() => BP.on)) {
    await launch.press('Enter');
    await page.keyboard.press('Escape');
    check(await page.evaluate(() => !Conv.opening && document.activeElement.id === 'convBtn') && await status.count() === 0, 'Escape clears loading and keeps focus on Conventions');
    await page.waitForTimeout(1600);
    check(await page.evaluate(() => !BP.on && !Conv.wFail), 'a canceled opening never runs its timeout fallback or disables the worker');
    if (!await page.evaluate(() => BP.on)) {
      await launch.press('Enter');
      await release();
      check(await page.evaluate(() => !BP.on && !!Conv.opening) && await status.isVisible(), 'the canceled reply cannot clear or open a newer search');
      await release();
      check(await page.evaluate(() => BP.on && BP.conv?.id === 'stayman' && document.activeElement.closest('#bpBox')) && await status.count() === 0, 'the current reply opens its deal, clears loading and focuses the bidding box');
    }
  }
  check(errs.length === 0, `opening search: no page errors (${errs.join(' | ')})`);
  await ctx.close();
}

if (!A['opening-only']) for (const [vp, scheme] of [['phone', 'light'], ['desktop', 'light'], ['phone', 'dark']]) {
  const phone = vp === 'phone', W = phone ? 390 : 1280;
  console.log(`-- ${W} px ${scheme}`);
  const ctx = await browser.newContext({ viewport: phone ? { width: 390, height: 844 } : { width: 1280, height: 800 }, hasTouch: phone, isMobile: phone, serviceWorkers: 'block', colorScheme: scheme });
  const page = await ctx.newPage(); const errs = [];
  page.on('pageerror', e => errs.push(String(e.stack || e).split('\n').slice(0, 2).join(' ')));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push('console: ' + m.text()); });
  const tap = sel => phone ? page.tap(sel, { timeout: 5000 }) : page.click(sel, { timeout: 5000 });
  const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  await page.goto(srv.base, { waitUntil: 'load' });
  await page.waitForFunction(() => typeof Conv !== 'undefined');
  await page.evaluate(() => { Conv.MS = 5000; }); // no random fallback on a busy machine
  await sleep(800);

  // home: the button, and the groups (4/3/4) with no empty slot on a phone
  check(await page.isVisible('#convBtn'), 'home: Convention practice button');
  const slots = await page.evaluate(() => [...document.querySelectorAll('.modes .mbtns')].map(g => { const bs = [...g.children].filter(b => b.offsetParent); const last = bs[bs.length - 1]; return { n: bs.length, wide: Math.abs(last.getBoundingClientRect().width - g.getBoundingClientRect().width) < 2 }; }));
  check(slots.map(s => s.n).join('/') === '4/2/6', `home groups 4/2/6 (${slots.map(s => s.n).join('/')})`);
  if (phone) check(!slots.some(s => s.wide), 'phone: no empty slot, no button spans the row (r30: the Double-dummy solver made Card play even)');
  if (phone) { const y = await page.evaluate(() => Math.round(document.getElementById('leadTrainerBtn').getBoundingClientRect().top)); check(y < 844 - 40, `phone: Card play's first row starts above the fold (y ${y})`); }
  else check(!slots.some(s => s.wide), 'desktop: no button spans the row');
  if (shots && scheme === 'light') await page.screenshot({ path: path.join(shots, `${W}-conv-home.png`) });

  // Convention practice: Stayman the first time
  await tap('#convBtn');
  await page.waitForFunction(() => BP.on && BP.conv, null, { timeout: 5000 });
  check(await page.evaluate(() => BP.conv.id === 'stayman' && document.getElementById('bpConv').value === 'stayman'), 'opens Bidding practice on a Stayman deal');
  check(await page.evaluate(() => /Stayman deal/.test(document.getElementById('bpInfo').textContent)), 'the info line names the convention');
  check(await page.evaluate(() => Conv.at('stayman', Conv.auction(BP.hands, BP.dealer, BP.vul, BP.unc)) >= 0), 'the robots\' auction on the deal uses Stayman for N-S');
  // bid the robots' calls through the box: taps for the first call, keys (Tab/Enter on the focused box) are a11y's; here taps
  const bidRobots = async (wrongAtKey) => {
    for (let guard = 0; guard < 30; guard++) {
      const st = await page.evaluate(w => {
        if (BP.done) return null;
        const r = botCall(BP.hands.S, 'S', BP.dealer, BP.auction, BP.vul).call;
        if (!w) return r;
        const au = BP.conv && Conv.auction(BP.hands, BP.dealer, BP.vul, BP.unc), key = au ? Conv.key(au, Conv.at(BP.conv.id, au)) : -1;
        if (BP.auction.length !== key) return r;
        return legalCalls(BP.dealer, BP.auction).find(c => c !== r && /^[1-7]/.test(c)) || legalCalls(BP.dealer, BP.auction).find(c => c !== r);
      }, wrongAtKey);
      if (!st) return;
      if (st === 'P' || st === 'X' || st === 'XX') await tap(`[data-bpcall="${st}"]`);
      else { await tap(`[data-bplevel="${st[0]}"]`); await tap(`[data-bpcall="${st}"]`); }
    }
  };
  await bidRobots(false);
  await page.waitForSelector('.cv-res', { timeout: 15000 });
  check(await page.evaluate(() => !!document.querySelector('.cv-res .cv-ok') && /Stayman/.test(document.querySelector('.cv-res h2').textContent)), 'result: the convention part says your key call was right');
  // the explanation is the robots' alert on this deal: "asks for a 4-card major" uncontested, "4 cards in an unbid major..." after an overcall (round 27: was deal-dependent)
  check(await page.evaluate(() => { const au = BP.robotAuction && BP.robotAuction.length ? BP.robotAuction : BP.conv.auction, a = au[Conv.at('stayman', au)]; return document.querySelectorAll('.cv-res .cv-hl').length >= 1 && /^Stayman: /.test(a.alert) && document.querySelector('.cv-res').textContent.includes(a.alert); }), 'result: the convention call highlighted and explained');
  check(await page.evaluate(() => { const s = JSON.parse(localStorage.getItem('bridge-conv-score')); return s.stayman.n === 1 && s.stayman.right === 1; }), 'tally: Stayman 1 of 1');
  check(await page.evaluate(() => localStorage.getItem('bridge-conv') === 'stayman'), 'choice kept (bridge-conv)');
  check(await overflow() <= 0, 'no sideways scroll (result)');
  if (shots) await page.screenshot({ path: path.join(shots, `${W}-${scheme}-conv-result.png`), fullPage: true });
  // the result is drawn again (DD poll) without counting twice
  await page.evaluate(() => bpRenderResult());
  check(await page.evaluate(() => JSON.parse(localStorage.getItem('bridge-conv-score')).stayman.n === 1), 'drawn again: counted once');

  // next deal by key, then a wrong call at the key point
  await page.keyboard.press('n');
  await page.waitForFunction(() => !BP.done && BP.conv && BP.conv.id === 'stayman');
  await bidRobots(true);
  await page.waitForSelector('.cv-res', { timeout: 15000 });
  check(await page.evaluate(() => !!document.querySelector('.cv-res .cv-no')), 'a different call at the key point: shown wrong');
  check(await page.evaluate(() => { const s = JSON.parse(localStorage.getItem('bridge-conv-score')); return s.stayman.n === 2 && s.stayman.right === 1; }), 'tally: Stayman 1 of 2');

  // the Deals menu: a new choice replaces the deal before your first call
  await page.keyboard.press('n');
  await page.waitForFunction(() => !BP.done);
  const before = await page.evaluate(() => BP.auction.some(a => a.by === 'S'));
  if (!before) {
    await page.selectOption('#bpConv', 'twosuit');
    check(await page.evaluate(() => BP.conv && BP.conv.id === 'twosuit' && !BP.unc), 'Deals menu: Michaels/Unusual deal at once');
    check(await page.evaluate(() => Conv.at('twosuit', Conv.auction(BP.hands, BP.dealer, BP.vul, false)) >= 0), 'its robots\' auction has the two-suited overcall');
  }
  // Any deal: random deals again
  await page.selectOption('#bpConv', '');
  if (await page.evaluate(() => BP.done)) await page.keyboard.press('n');
  await page.waitForFunction(() => !BP.done);
  check(await page.evaluate(() => BP.conv === null || BP.auction.some(a => a.by === 'S')), 'Any deal: no convention');
  // Uncontested on a non-competitive convention: E-W pass in the robots' auction
  await page.evaluate(() => { document.getElementById('bpUnc').checked = true; document.getElementById('bpUnc').dispatchEvent(new Event('change')); });
  await page.selectOption('#bpConv', 'transfer');
  if (await page.evaluate(() => BP.done || BP.auction.some(a => a.by === 'S'))) { await page.evaluate(() => { BP.done = true; }); await page.keyboard.press('n'); }
  await page.waitForFunction(() => BP.conv && BP.conv.id === 'transfer');
  check(await page.evaluate(() => BP.unc && Conv.auction(BP.hands, BP.dealer, BP.vul, true).every(a => a.by === 'N' || a.by === 'S' || a.call === 'P') && Conv.at('transfer', Conv.auction(BP.hands, BP.dealer, BP.vul, true)) >= 0), 'Uncontested transfer deal: E-W pass');
  check(await page.evaluate(() => document.getElementById('bpUncNote').hidden), 'Uncontested with a non-competitive convention: no note');
  // round 26: Uncontested ticked and a competitive convention chosen: a note by the tick says it is not used
  await page.selectOption('#bpConv', 'negx');
  check(await page.evaluate(() => { const n = document.getElementById('bpUncNote'); return !n.hidden && /Negative doubles/.test(n.textContent) && n.getBoundingClientRect().width > 0; }), 'Uncontested + Negative doubles: the note by the tick says it is ignored');
  await page.evaluate(() => { document.getElementById('bpUnc').checked = false; document.getElementById('bpUnc').dispatchEvent(new Event('change')); });
  check(await page.evaluate(() => document.getElementById('bpUncNote').hidden), 'tick off: the note goes');
  if (await page.evaluate(() => BP.done || BP.auction.some(a => a.by === 'S'))) { await page.evaluate(() => { BP.done = true; }); await page.keyboard.press('n'); }
  await page.selectOption('#bpConv', '');
  check(errs.length === 0, `no page errors (${errs.join(' | ')})`);
  await tap('#bpLeave');

  // Options > Deals in practice > A convention > Jacoby 2NT, then a practice board
  if (vp === 'desktop' || scheme === 'light') {
    await tap('.mast [data-options]');
    await page.waitForSelector('#optDeals');
    check(await page.evaluate(() => !!document.querySelector('#optDeals option[value="conv"]') && document.getElementById('optDealConv').style.display === 'none'), 'Options: "A convention" in Deals in practice, its menu hidden');
    await page.selectOption('#optDeals', 'conv');
    check(await page.evaluate(() => document.getElementById('optDealConv').style.display === ''), 'its menu shown');
    await page.selectOption('#optConv', 'j2nt');
    check(await page.evaluate(() => Prefs.deals === 'conv' && Prefs.dealConv === 'j2nt'), 'saved in Prefs');
    if (shots && scheme === 'light') await page.screenshot({ path: path.join(shots, `${W}-conv-options.png`) });
    await page.keyboard.press('Escape');
    await tap('#practiceBtn');
    await page.waitForFunction(() => T && T.local && T.hands && T.hands.S && T.hands.S.length === 13, null, { timeout: 5000 });
    check(await page.evaluate(() => Conv.at('j2nt', Conv.auction(T.hands, T.dealer, T.vul, false)) >= 0), 'practice board: the robots\' auction uses Jacoby 2NT');
    check(errs.length === 0, `no page errors (${errs.join(' | ')})`);
  }
  await ctx.close();
}
// round 29: the search runs in js/conv-worker.js. A seed gives the same deal, auction and tries as Conv.find on the page;
// Bidding practice's next deal comes from the worker; a tap elsewhere while the first deal is looked for cancels the
// opening; without the worker the deal is found on the page as before
if (!A['opening-only']) {
  console.log('-- worker');
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  const page = await ctx.newPage(); const errs = [];
  page.on('pageerror', e => errs.push(String(e)));
  await page.goto(srv.base, { waitUntil: 'load' });
  await page.waitForFunction(() => typeof Conv !== 'undefined');
  const same = await page.evaluate(async () => {
    const out = []; Conv.MS = 1e9;
    for (const [id, dealer, vul, unc] of [['stayman', 'N', 'None', false], ['negx', 'E', 'NS', false], ['transfer', 'S', 'All', true], ['leb', 'W', 'EW', false]]) {
      const here = Conv.find(id, dealer, vul, { unc, ms: 1e9, rand: seededRand('t:' + id) });
      const there = await new Promise(res => { const q = Conv.ask(id, dealer, vul, unc, 't:' + id); q.cb = res; });
      out.push(JSON.stringify(here) === JSON.stringify(there) && !!here);
    }
    return out;
  });
  check(same.every(Boolean), `worker: a seed gives the same deal as on the page (${same.join(' ')})`);
  await page.evaluate(() => { Conv.MS = 5000; Conv.pre = null; });
  await page.click('#convBtn');
  await page.waitForFunction(() => BP.on && BP.conv, null, { timeout: 8000 });
  // to the end of the auction: the next deal is asked of the worker, and swapped in when it answers
  await page.evaluate(() => { while (!BP.done) bpCall(botCall(BP.hands.S, 'S', BP.dealer, BP.auction, BP.vul).call); });
  check(await page.evaluate(() => !!(BP.next && (BP.next.cvq || BP.next.conv))), 'the next deal is asked of the worker as the auction ends');
  await page.waitForFunction(() => BP.next && BP.next.conv, null, { timeout: 8000 }).catch(() => { });
  check(await page.evaluate(() => !!(BP.next && BP.next.conv && Conv.at('stayman', BP.next.conv.auction) >= 0)), 'its answer is swapped in: a Stayman deal');
  await page.keyboard.press('n');
  check(await page.evaluate(() => !BP.done && BP.conv && BP.conv.id === 'stayman' && Conv.at('stayman', Conv.auction(BP.hands, BP.dealer, BP.vul, BP.unc)) >= 0), 'Next shows it');
  await page.evaluate(() => document.getElementById('bpLeave').click());
  // a tap on another button while the first deal is looked for: the opening is cancelled
  await page.evaluate(() => { BP.next = null; Conv.pre = null; Conv.drop(); document.getElementById('convBtn').click(); document.getElementById('practiceBtn').click(); });
  await sleep(1800);
  check(await page.evaluate(() => !BP.on && !Conv.opening), 'a tap elsewhere while the deal is looked for cancels the opening');
  await page.goto(srv.base, { waitUntil: 'load' });
  await page.waitForFunction(() => typeof Conv !== 'undefined');
  await page.evaluate(() => { Conv.drop(); Conv.wFail = true; Conv.MS = 5000; });
  await page.evaluate(() => document.getElementById('convBtn').click());
  check(await page.evaluate(() => BP.on && BP.conv && BP.conv.id === 'stayman'), 'without the worker: opens at once, the deal found on the page');
  // the idle first-deal search a few seconds after the page loads: only for a convention used in the last 14 days (polish29: it started the worker on every visit)
  for (const [ago, want] of [[20, false], [1, true]]) {
    await page.evaluate(ago => { localStorage.setItem('bridge-conv', 'stayman'); localStorage.setItem('bridge-conv-t', String(Date.now() - ago * 864e5)); }, ago);
    await page.goto(srv.base, { waitUntil: 'load' });
    await sleep(5500);
    const st = await page.evaluate(() => ({ w: !!Conv.w, pre: !!Conv.pre }));
    check(st.w === want && st.pre === want, `last used ${ago} days ago: ${want ? 'the first deal is looked for in idle time' : 'no worker started on page load'} ${JSON.stringify(st)}`);
  }
  {
    await page.evaluate(() => localStorage.setItem('bridge-conv-t', '0'));
    await page.evaluate(() => document.getElementById('convBtn').click());
    await page.waitForFunction(() => BP.on, null, { timeout: 5000 });
    check(await page.evaluate(() => Date.now() - +localStorage.getItem('bridge-conv-t') < 60e3), 'opening Convention practice records the use (bridge-conv-t)');
  }
  check(errs.length === 0, `no page errors (${errs.join(' | ')})`);
  await ctx.close();
}
await browser.close(); await srv.close();
done();
