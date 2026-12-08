// Rotate Defence practice with a long, playable suit in East's hand.
// NODE_PATH=<dir containing playwright-core> node tests/bridge-rotation-edge.pw.mjs
import { chromium, checks, serve } from './lib/pw.mjs';

const browser = await chromium.launch({ channel: 'chrome' });
const server = await serve();
const { check, done } = checks();
try {
  const page = await browser.newPage({
    viewport: { width: 568, height: 320 },
    isMobile: true,
    hasTouch: true,
    serviceWorkers: 'block',
  });
  const errors = [];
  page.on('pageerror', error => errors.push(error.stack || error.message));

  // Load the source stylesheet in memory because the page normally inlines a generated copy.
  await page.route(server.base, async route => {
    const response = await route.fetch();
    const html = await response.text();
    await route.fulfill({
      response,
      body: html.replace(/<style id="css">[\s\S]*?<\/style>/, '<link rel="stylesheet" href="style.css">'),
    });
  });
  await page.goto(server.base);
  await page.locator('#defenceBtn').tap();
  await page.evaluate(() => {
    // Keep the normal renderer and answer handler, with a fixed position instead of a random worker deal.
    dfDrop();
    const legal = ['HK', 'HQ', 'HJ', 'HT', 'H9', 'H8', 'H7'];
    const best = ['H8', 'H7'];
    const tricksByCard = Object.fromEntries(legal.map(card => [card, best.includes(card) ? 3 : 2]));
    dfShow({
      dealer: 'S',
      vul: 'None',
      seat: 'E',
      contract: { level: 1, strain: 'N', declarer: 'S', doubled: 0 },
      auction: [{ by: 'S', call: '1N' }, { by: 'W', call: 'P' }, { by: 'N', call: 'P' }, { by: 'E', call: 'P' }],
      hands: {
        N: 'SA SQ S9 S5 HA H4 CA CQ C9 C5 DA D9 D5'.split(' '),
        E: 'SJ S8 HK HQ HJ HT H9 H8 H7 CK C8 DQ D8'.split(' '),
        W: 'SK ST S7 S6 H6 H3 CJ CT C7 C6 DK DT D7'.split(' '),
        S: 'S4 S3 S2 H5 H2 C4 C3 C2 DJ D6 D4 D3 D2'.split(' '),
      },
      tricks: [
        { cards: [{ seat: 'W', card: 'C6' }, { seat: 'N', card: 'CA' }, { seat: 'E', card: 'C8' }, { seat: 'S', card: 'C2' }] },
        { cards: [{ seat: 'N', card: 'HA' }] },
      ],
      won: { def: 0, decl: 1 },
      legal,
      best,
      dd: tricksByCard,
      samp: { n: 1, avg: tricksByCard },
      kind: { id: 'follow', title: 'Follow suit' },
      robot: 'H7',
      lines: [],
    });
  });

  const lastHeart = page.locator('#dfTable [data-play="H7"]');
  for (const [width, height] of [[568, 320], [320, 568], [568, 320], [320, 568]]) {
    await page.setViewportSize({ width, height });
    const bounds = await lastHeart.evaluate(card => {
      const doc = document.documentElement;
      return {
        pageWidth: doc.scrollWidth,
        viewportWidth: doc.clientWidth,
        right: card.getBoundingClientRect().right,
      };
    });
    check(bounds.pageWidth === bounds.viewportWidth && bounds.right <= bounds.viewportWidth,
      `${width}×${height}: page width ${bounds.pageWidth}, rightmost heart ends at ${bounds.right.toFixed(1)} px`);
  }

  await lastHeart.tap({ timeout: 3000 });
  check(await page.locator('#dfResult .tr-ok').isVisible() && await page.evaluate(() => DF.pick === 'H7'),
    'tapping the last heart at 320 px displays the result for that card');
  check(!errors.length, `no page errors${errors.length ? ' — ' + errors.join(' | ') : ''}`);
} finally {
  await browser.close();
  await server.close();
}
done();
