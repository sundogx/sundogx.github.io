// Round-30 walkthrough: every home screen at 390 and 1280 px, light and dark. Reports page errors, console errors,
// failed requests, horizontal overflow and layout shift per screen; screenshots to --shots=<dir>.
// --offline: install the service worker first (real config.js), then go offline, reload and walk the screens.
import { chromium, args, serve, checks, sleep } from './lib/pw.mjs';
const A = args(); const SHOTS = A.shots;
const OFF = !!A.offline;
const srv = await serve({ realConfig: OFF });
const browser = await chromium.launch({ channel: 'chrome', headless: !A.headed });
const C = checks(), { check } = C;
const SCREENS = ['practiceBtn', 'dailyBtn', 'bidPracticeBtn', 'convBtn', 'flashBtn', 'explorerBtn', 'drillsBtn', 'scoringBtn', 'progBtn', 'leadTrainerBtn', 'countingBtn', 'defenceBtn', 'declarerBtn', 'dealGenBtn'];
try {
  for (const [vl, vp] of [['390', { width: 390, height: 844 }], ['1280', { width: 1280, height: 800 }]]) for (const scheme of OFF ? ['light'] : ['light', 'dark']) {
    const ctx = await browser.newContext({ serviceWorkers: OFF ? 'allow' : 'block', viewport: vp, colorScheme: scheme, isMobile: vl === '390', hasTouch: vl === '390' });
    await ctx.route(/workers\.dev/, r => r.abort());
    await ctx.addInitScript(() => { window.__cls = 0; new PerformanceObserver(l => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__cls += e.value; }).observe({ type: 'layout-shift', buffered: true }); });
    const page = await ctx.newPage();
    let errs = [];
    const benign = e => OFF && /api\/|workers\.dev|ERR_INTERNET_DISCONNECTED|Failed to fetch|Failed to load resource/.test(e);
    page.on('pageerror', e => errs.push('pageerror ' + e));
    page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') errs.push(m.type() + ' ' + m.text() + (m.location() && m.location().url ? ' @' + m.location().url : '')); });
    page.on('requestfailed', r => { if (!/workers\.dev/.test(r.url())) errs.push('reqfail ' + r.url() + ' ' + r.failure()?.errorText); });
    page.on('response', r => { if (r.status() >= 400) errs.push('http ' + r.status() + ' ' + r.url()); });
    await page.goto(srv.base); await sleep(1500);
    if (OFF) {
      await page.waitForFunction(() => navigator.serviceWorker && navigator.serviceWorker.controller, null, { timeout: 30000 }).catch(() => { });
      check(await page.evaluate(() => !!navigator.serviceWorker.controller), `${vl} ${scheme}: service worker controls the page`);
      await sleep(3000); await ctx.setOffline(true); errs = []; await page.reload(); await sleep(2000);
      check(!errs.filter(e => !/api\/|workers\.dev|ERR_INTERNET_DISCONNECTED/.test(e)).length, `${vl} ${scheme}: offline reload: ${errs.join(' | ')}`);
    }
    for (const id of SCREENS) {
      errs = [];
      await page.evaluate(() => { window.__cls = 0; });
      const vis = await page.evaluate(id => { const b = document.getElementById(id); return !!(b && b.offsetParent); }, id);
      if (!vis) { check(false, `${vl} ${scheme} ${id}: button not visible`); continue; }
      await page.click('#' + id); await sleep(2500);
      const r = await page.evaluate(() => ({ cls: Math.round(window.__cls * 1000) / 1000, ow: document.documentElement.scrollWidth - innerWidth, modal: !!document.querySelector('#modalRoot .modal, #modalRoot > *') }));
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/${vl}-${scheme}-${id}.png` });
      check(!errs.filter(e => !benign(e)).length && r.ow <= 0 && r.cls < 0.1, `${vl} ${scheme} ${id}: cls ${r.cls} overflow ${r.ow} ${errs.join(' | ')}`);
      await page.keyboard.press('Escape'); await sleep(200);
      await page.evaluate(() => goHome()); await sleep(600);
    }
    await ctx.close();
  }
} finally { await browser.close(); srv.close(); C.done(); }
