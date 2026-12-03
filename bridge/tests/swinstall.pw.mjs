// The service worker installs under tests/lib/pw.mjs serve({ realConfig: true }) (fixes29b): sw.js's install checks each
// file's bytes against its HASH, so the stand-in config.js that serve() gives by default makes every install fail
// (also checked here, so a test that needs the worker knows to pass realConfig).
//   NODE_PATH=<dir with node_modules/playwright-core> node tests/swinstall.pw.mjs
import { chromium, serve, checks } from './lib/pw.mjs';
const browser = await chromium.launch({ channel: 'chrome' });
const C = checks(), { check } = C;
for (const real of [false, true]) {
  const srv = await serve({ realConfig: real });
  const ctx = await browser.newContext({ serviceWorkers: 'allow' });
  await ctx.route(/workers\.dev/, r => r.abort()); // the real config.js's game server: not reached from the test
  const page = await ctx.newPage();
  await page.goto(srv.base, { waitUntil: 'load' });
  // the registration ends with an active worker, or its installing worker turns redundant (install failed)
  const st = await page.evaluate(() => new Promise(res => {
    const t0 = Date.now();
    const poll = async () => {
      const r = await navigator.serviceWorker.getRegistration();
      const w = r && (r.installing || r.waiting);
      if (r && r.active && !w) return res('activated');
      if (w && !w.__on) { w.__on = 1; w.addEventListener('statechange', () => { if (w.state === 'redundant') res('redundant'); }); }
      if ((!r || (!r.active && !w)) && Date.now() - t0 > 3000) return res('redundant'); // a failed first install drops the registration
      if (Date.now() - t0 > 90000) return res('timeout');
      setTimeout(poll, 300);
    };
    poll();
  }));
  check(real ? st === 'activated' : st === 'redundant', `serve({ realConfig: ${real} }): service worker ${st} (expected ${real ? 'activated' : 'redundant'})`);
  await ctx.close(); await srv.close();
}
await browser.close();
C.done();
