// Round 40 perf40: the first practice table's cost on a 390x844 phone at 4x CPU, after the home page has been idle 3 s.
// Prints [[click ms, layout left after the click ms], ...] for the first and a second opening (the second is warm).
//   NODE_PATH=<dir with playwright-core> [ROOT=<another bridge dir>] node tests/firsttable40.pw.mjs
import { chromium, serve, sleep } from './lib/pw.mjs';
const { close, base } = await serve(process.env.ROOT ? { root: process.env.ROOT } : {});
const browser = await chromium.launch({ channel: 'chrome' });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 3, serviceWorkers: 'block' });
await ctx.addInitScript(() => { let s = 99; Math.random = () => ((s = (s * 1103515245 + 12345) >>> 0) / 4294967296); });
const page = await ctx.newPage(); page.on('pageerror', e => console.log('ERR', String(e)));
await page.goto(base); await sleep(3000);
const cdp = await ctx.newCDPSession(page);
await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
const out = [];
for (let i = 0; i < 2; i++) {
  out.push(await page.evaluate(() => { document.body.offsetHeight; const t0 = performance.now(); $('practiceBtn').click(); const t1 = performance.now(); document.body.offsetHeight; return [+(t1 - t0).toFixed(1), +(performance.now() - t1).toFixed(1)]; }));
  await sleep(2500); await page.evaluate(() => goHome()); await sleep(1500);
}
console.log(JSON.stringify(out));
await browser.close(); close();
