// Convention practice (js/conventions.js) in real Chrome, phone (390 px) and desktop (1280 px), light and dark.
//   NODE_PATH=<dir with node_modules/playwright-core> node tests/conventions.pw.mjs [--shots=<dir>] [--headed]
// Home > Conventions opens Bidding practice on a Stayman deal; bidding the robots' calls through the bidding
// box (taps, then keys) gives a result whose convention part says the key call was right and counts it; a wrong call
// is counted wrong; the Deals menu changes the deal before your first call; Any deal goes back to random deals;
// Uncontested keeps E-W silent on a non-competitive convention; Options > Deals in practice > A convention deals a
// practice board whose robots' auction uses it; the home groups have no empty slot on a phone; no sideways scroll,
// no page errors.
import { chromium, serve, args, checks, sleep } from './lib/pw.mjs';
import fs from 'node:fs'; import path from 'node:path';
const A = args();
const srv = await serve();
const browser = await chromium.launch({ channel: 'chrome', headless: !A.headed });
const { check, done } = checks();
const shots = A.shots ? path.resolve(A.shots) : null; if (shots) fs.mkdirSync(shots, { recursive: true });

for (const [vp, scheme] of [['phone', 'light'], ['desktop', 'light'], ['phone', 'dark']]) {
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
  check(slots.map(s => s.n).join('/') === '4/2/5', `home groups 4/2/5 (${slots.map(s => s.n).join('/')})`);
  if (phone) check(slots[2].wide && !slots[0].wide && !slots[1].wide, 'phone: the odd last button (Deal setup) spans the row');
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
await browser.close(); await srv.close();
done();
