// Round 40 perf40: the first dialog's layout on a 390x844 phone at 4x CPU, by part of the hand record. Each step opens
// modal() with one part and times it (the modal's focus forces the layout). The first step of a page pays any cold font
// lookups; the warm-up in js/app.js (when idle after start) should leave the first steps close to the later ones.
//   NODE_PATH=<dir with playwright-core> node tests/dialog40.pw.mjs [text,rows,auction,ddt,ttable,...]
import { chromium, serve, sleep } from './lib/pw.mjs';
const { close, base } = await serve(process.env.ROOT ? { root: process.env.ROOT } : {}); // ROOT=<another bridge dir> to compare
const browser = await chromium.launch({ channel: 'chrome' });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 3, serviceWorkers: 'block' });
const page = await ctx.newPage(); page.on('pageerror', e => console.log('ERR', String(e)));
await page.goto(base); await sleep(2000);
await page.tap('#practiceBtn'); await sleep(2500);
const cdp = await ctx.newCDPSession(page);
await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
const order = process.argv[2] ? process.argv[2].split(',') : ['text', 'rows', 'auction', 'ddt', 'ttable', 'rows', 'auction', 'ddt', 'ttable'];
for (const k of order) {
  const r = await page.evaluate(k => {
    const H = T.hands;
    const frag = {
      text: '<h3>Board 1</h3><p class="note">Dealer North. None vulnerable.</p><p>Some words here.</p>',
      rows: `<h3>B</h3><div class="replay"><div class="diagram"><div></div><div><div class="lbl">North</div>${rowsHTML(H.N)}</div><div></div><div><div class="lbl">West</div>${rowsHTML(H.W)}</div><div class="tr"></div><div><div class="lbl">East</div>${rowsHTML(H.E)}</div><div></div><div><div class="lbl">South</div>${rowsHTML(H.S)}</div><div></div></div></div>`,
      auction: '<h3>B</h3>' + auctionGridHTML(T, T.auction, T.dealer, T.vul, null),
      ddt: `<h3>B</h3><table class="ddt"><tr><td></td>${['N','S','H','D','C'].map(c => `<th scope="col" class="${isRed(c) ? 'red' : ''}">${SYM[c]}</th>`).join('')}</tr>${['N','S','E','W'].map(d => `<tr><th scope="row">${d}</th>${'12345'.split('').map(v => `<td class="mk">${v}</td>`).join('')}</tr>`).join('')}</table>`,
      ttable: `<h3>B</h3><table class="ttable"><tr><td></td>${SEATS.map(s => `<td>${s}</td>`).join('')}</tr>${[0,1,2,3,4,5,6,7,8,9,10,11,12].map(i => `<tr><td>${i + 1}</td>${SEATS.map(s => { const c = H[s][i]; return `<td class="${isRed(suitOf(c)) ? 'red' : ''} s-${suitOf(c)}">${SYM[suitOf(c)] + rankLabel(c[1])}</td>`; }).join('')}</tr>`).join('')}</table>`,
    }[k];
    closeModal(); document.body.offsetHeight;
    const t0 = performance.now(); modal(frag); const t1 = performance.now(); document.body.offsetHeight; const t2 = performance.now();
    return [k, +(t1 - t0).toFixed(1), +(t2 - t1).toFixed(1)];
  }, k);
  console.log(JSON.stringify(r)); await sleep(300);
}
await browser.close(); close();
