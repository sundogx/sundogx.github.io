// Hand evaluation (js/handeval.js) with the four-colour deck option (round 31): its diamonds and clubs take the
// option's colours like every other screen (orange diamonds, green clubs). They were plain red and black: the screen's
// suit symbols and hand rows had no s-D / s-C class.
//   NODE_PATH=<dir with node_modules/playwright-core> node tests/hedeck31.pw.mjs
import { chromium, serve, checks, sleep } from './lib/pw.mjs';
const srv = await serve(); const b = await chromium.launch({ channel: 'chrome', headless: !process.env.HEADED });
const C = checks(), { check } = C;
try {
  const page = await b.newPage({ viewport: { width: 1280, height: 800 } });
  const errs = []; page.on('pageerror', e => errs.push(String(e)));
  await page.goto(srv.base, { waitUntil: 'load' });
  await page.waitForFunction(() => typeof startHandEval === 'function', null, { timeout: 10000 });
  await page.evaluate(() => { document.documentElement.setAttribute('data-deck', '4'); startHandEval(); }); await sleep(300);
  await page.click('[data-heans="0"]'); await sleep(200); // one answer, so the explanations show suit symbols too
  const col = await page.evaluate(() => {
    const rows = [...document.querySelectorAll('.he-hand tbody tr')], c = el => el ? getComputedStyle(el).color : null;
    return { dSym: c(rows[2].querySelector('th span')), dCards: c(rows[2].querySelector('td.rk')), cSym: c(rows[3].querySelector('th span')), cCards: c(rows[3].querySelector('td.rk')) };
  });
  const orange = 'rgb(224, 101, 0)';
  check(col.dSym === orange && col.dCards === orange, `four-colour deck: the diamonds are orange (${col.dSym}, ${col.dCards})`);
  check(col.cSym !== 'rgb(0, 0, 0)' && col.cSym === col.cCards && /^rgb\(\d+, 1[0-9]{2}, \d+\)$/.test(col.cSym), `four-colour deck: the clubs are green (${col.cSym}, ${col.cCards})`);
  check(!errs.length, 'no page errors ' + errs.join(' | '));
} finally { await b.close(); srv.close(); C.done(); }
