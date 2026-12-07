// South's own calls after a key-card answer (round 34 kb6x) and illegal calls (round 34 above34) show their reading
// in the live auction: the call's title and, on a tap, the explanation bubble. The auction is put in place and the
// pane drawn in one step, so the robots never act on it.
//   node tests/humexpl35.pw.mjs
import { chromium, args, serve, checks, sleep } from './lib/pw.mjs';
const A = args();
const srv = await serve();
const browser = await chromium.launch({ channel: 'chrome', headless: !A.headed });
const C = checks(), { check } = C;
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: 'block' });
const page = await ctx.newPage(); const errs = [];
page.on('pageerror', e => errs.push(String(e)));
await page.goto(srv.base); await sleep(600);
await page.click('#practiceBtn');
for (let k = 0; k < 80; k++) { await sleep(150); if (await page.evaluate(() => typeof T !== 'undefined' && T && T.phase === 'auction' && !!T.dealer)) break; }
const CASES = [
  ['1H P 4N P 5C P 5S', /^Your robot partner reads this as: Asks for the spades king/],
  ['1H P 4N P 5C P 6C', /^Your robot partner reads this as: To play: slam in clubs or hearts/],
  ['1D P 2D P 4H P 4N P 6N', /^Your robot partner reads this as: To play: small slam in notrump/],
  ['1H P 4N P 5C P 7S', /^Your robot partner reads this as: To play: grand slam in spades/],
  ['1S P 1H', /^Your robot partner reads this as: Illegal call: not higher than 1♠/],
];
for (const [line, re] of CASES) {
  const r = await page.evaluate(line => {
    const ORDER = ['N', 'E', 'S', 'W'], calls = line.split(' ');
    // passes before the opening so that South makes the last call
    while (ORDER[(ORDER.indexOf(T.dealer) + calls.length - 1) % 4] !== 'S') calls.unshift('P');
    const auc = calls.map((c, k) => ({ call: c, by: ORDER[(ORDER.indexOf(T.dealer) + k) % 4] }));
    const old = T.auction, oldPhase = T.phase;
    T.auction = auc; T.phase = 'auction';
    let out;
    try {
      renderAuctionPane(T);
      const el = document.querySelector(`#pane-auction .agrid [data-ai="${auc.length - 1}"]`);
      out = { me: mySeat(T), title: el && el.getAttribute('title') };
      if (el) { hideExplain(); el.click(); const p = document.getElementById('explainPop'); out.pop = p && p.textContent; hideExplain(); }
    } finally { T.auction = old; T.phase = oldPhase; renderAuctionPane(T); }
    return out;
  }, line);
  check(r.me === 'S' && re.test(r.title || '') && r.pop === r.title, `${line}: title "${r.title}", bubble "${r.pop}"`);
}
check(!errs.length, 'no page errors ' + errs.join(' / '));
await browser.close(); await srv.close(); process.exit(C.done() ? 1 : 0);
