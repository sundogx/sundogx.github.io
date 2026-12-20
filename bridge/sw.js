// Lets the app open without a signal (practice with robots still works) and start fast.
// Cache first: every file comes from the copy saved for its version, and a saved copy is never replaced, so a page
// and the solver workers it starts always run one version. A new version reaches people only through a new CACHE
// name (bump it on every deploy): the browser then installs a new service worker, which fetches the files that changed (their bytes must match HASH, or the install fails and is tried again later; the others are copied from the last version when their bytes match HASH)
// and takes over at once. Pages that were open keep being served from their old copy (and so do the workers they
// start), are told a new version is ready and reload themselves at a safe moment (app.js, "feature: swreload");
// the old copy is deleted once no page or worker uses it. The game server (/api) is never cached.
const CACHE = 'bridge-v245';
// The page and the solver workers run the minified copies in js/min/ (build.mjs). The two 512 px icons are only read
// when the app is installed (online), so they are fetched then, not on every first visit (-64 kB). /* feature: perf8, perf10 */
const CORE = ['./', 'style.min.css', 'config.js', 'manifest.webmanifest', 'icon-192.png', 'apple-touch-icon.png', 'js/dds-worker.js', 'js/min/engine.js', 'js/min/par.js', 'js/min/bidding.js', 'js/min/leads.js', 'js/min/bots.js', 'js/min/ddplay.js', 'js/min/table.js', 'js/min/net.js', 'js/min/analysis.js', 'js/min/benbridge.js', 'js/min/deals.js', 'js/min/stats.js', 'js/min/leaks.js', 'js/min/chatsym.js', 'js/min/daily.js', 'js/min/bidpractice.js', 'js/min/card.js', 'js/min/bx.js', 'js/min/explorer.js', 'js/min/flashcards.js', 'js/min/notify.js', 'js/min/share.js', 'js/min/played.js', 'js/min/suitorder.js', 'js/min/autoplay.js', 'js/min/showpoints.js', 'js/min/skip.js', 'js/min/leadtrainer.js', 'js/min/playfrom.js', 'js/min/rubber.js', 'js/min/minibridge.js', 'js/min/learn.js', 'js/min/dealgen.js', 'js/min/app.js', 'js/min/ux.js', 'js/wasm/compiled.js', 'js/wasm/compiled.wasm'];
self.addEventListener('install', e => {
  // 'reload' skips the browser's HTTP cache, so a new version really fetches the new files
  // On a first visit (no older copy saved) the page has just downloaded these files, so the browser's own cache may
  // supply them instead of downloading them all twice. /* feature: perf */
  e.waitUntil(caches.keys().then(async keys => {
    const mode = keys.some(isVersion) ? 'reload' : 'default';
    const c = await caches.open(CACHE), prev = await prevCache(keys), again = keys.includes(CACHE);
    pinsAtInstall = new Set(Object.keys((await meta()).pins));
    await Promise.all(CORE.map(async u => {
      // A second install of the same CACHE (sw.js changed without a new CACHE name, or an install that failed is tried
      // again) must not replace saved files that open pages may still use: it only fills in missing ones.
      if (again && await c.match(u)) return;
      // A file that did not change since the previous version (HASH, below: its content hash, written by build.mjs)
      // is copied from that version's saved copy instead of being downloaded again: compiled.wasm (112 kB gzip) and
      // the icons change rarely, a deploy usually touches a few scripts. The copy is used only if its bytes really
      // hash to the new HASH, so each version's copy still holds exactly that version's files. /* feature: perf20 */
      if (prev && HASH[u]) {
        try {
          const r = await prev.match(u);
          if (r && r.ok) {
            const buf = await r.arrayBuffer();
            if (await sha(buf) === HASH[u]) return c.put(u, new Response(buf, { status: r.status, statusText: r.statusText, headers: r.headers }));
          }
        } catch (err) { }
      }
      // A downloaded file must hash to HASH too: GitHub Pages' CDN may still hand out the old file for up to 10 minutes
      // after a deploy (max-age=600), and the HTTP cache may too. One more try past the HTTP cache, then the install
      // fails (nothing is kept for good under this CACHE) and the browser tries again later. A file not in HASH is
      // saved as it comes. The page itself ('./') may be rewritten on the way (antivirus HTTPS scanning, company
      // proxies), which would fail every install for those people. Compare unexpected HTML against every retained
      // version: during rapid deploys the CDN can serve a page older than the immediate predecessor. /* feature: perf21 */
      const html = u === './' || u.endsWith('.html');
      let oldHtmlHashes;
      for (const m of HASH[u] ? [mode, 'reload'] : [mode]) {
        const res = await fetch(new Request(u, { cache: m }));
        if (!res.ok) throw new TypeError('install: ' + u + ' ' + res.status);
        if (!HASH[u]) return c.put(u, res);
        const keep = res.clone(), got = await sha(await res.arrayBuffer());
        if (got === HASH[u]) return c.put(u, keep);
        if (html) {
          oldHtmlHashes ??= await Promise.all(keys.filter(k => isVersion(k) && k !== CACHE).map(async cacheName => {
            const old = await caches.match(u, { cacheName });
            return old?.ok ? sha(await old.arrayBuffer()) : null;
          }));
          if (!oldHtmlHashes.includes(got)) return c.put(u, keep);
        }
      }
      throw new TypeError('install: ' + u + ' is not the file this version expects (an older copy?)');
    }));
    // the old worker must not have deleted this copy meanwhile (prune, below, leaves an installing version alone)
    if (!(await caches.has(CACHE))) throw new TypeError('install: ' + CACHE + ' was deleted');
  }).then(() => { pinsReady = new Promise(r => { pinned = r; }); return self.skipWaiting(); }));
});
// Pages already open switch to this worker as soon as it is activating, and Chrome hands it their requests then, even
// before the activate event below has pinned them to their version: so after install, requests wait for those pins
// (pinsReady). Without the wait, an old page's script or solver binary asked for in that moment came from the new
// version (tests/swhash.pw.js). /* feature: perf20 */
let pinsReady = Promise.resolve(), pinned = () => { }, pinsAtInstall = new Set();
// the newest earlier version's saved copy (the files the new version may copy)
async function prevCache(keys) {
  const m = await meta(), old = keys.filter(k => isVersion(k) && k !== CACHE);
  if (!old.length) return null;
  return caches.open(m.current && old.includes(m.current) ? m.current : old.sort((a, b) => num(a) - num(b)).pop());
}
const sha = buf => crypto.subtle.digest('SHA-256', buf).then(d => [...new Uint8Array(d)].slice(0, 8).map(b => b.toString(16).padStart(2, '0')).join(''));
const META = 'bridge-meta'; // { current: CACHE of the active worker, pins: { client id: the older CACHE it was loaded from } }
const isVersion = k => k.startsWith('bridge-') && k !== META; // BEN's models ('ben-models-…') are not ours
const num = k => +(k.match(/\d+$/) || [0])[0];
// The pins live in Cache storage: the browser stops an idle service worker and its variables go with it.
let metaP = null, saveChain = Promise.resolve();
function meta() {
  return metaP || (metaP = caches.match('meta', { cacheName: META }).then(r => r ? r.json() : null).catch(() => null)
    .then(m => (m && typeof m === 'object' && m.pins ? m : { current: null, pins: {} })));
}
function saveMeta(m) {
  return saveChain = saveChain.then(() => caches.open(META)).then(c => c.put('meta', new Response(JSON.stringify(m), { headers: { 'content-type': 'application/json' } }))).catch(() => { });
}
// the app's pages and workers (blob workers have blob: addresses), not other pages on the same site
const ours = c => c.url.startsWith(self.registration.scope) || c.url.startsWith('blob:' + location.origin);
const allClients = () => self.clients.matchAll({ type: 'all', includeUncontrolled: true }).then(cs => cs.filter(ours));
// forget pages and workers that have closed, and delete old copies nobody uses any more
const pinnedAt = new Map(); // a worker pinned as its script is fetched isn't listed among the clients until it has loaded (a few seconds' grace)
async function prune() {
  const m = await meta(), live = new Set((await allClients()).map(c => c.id));
  let changed = false;
  for (const id of Object.keys(m.pins)) {
    if (live.has(id)) pinnedAt.delete(id);
    else if (!(Date.now() - (pinnedAt.get(id) || 0) < 10000)) { delete m.pins[id]; pinnedAt.delete(id); changed = true; }
  }
  if (changed) await saveMeta(m);
  // While a newer version installs, its copy is being filled: the old worker deletes nothing then (a page opened
  // meanwhile says hello and runs this), and never a copy newer than its own (tests/swprune.pw.js). /* feature: perf21 */
  const r = self.registration;
  if (r.installing || r.waiting) return;
  const keep = new Set([CACHE, ...Object.values(m.pins)]);
  await Promise.all((await caches.keys()).filter(k => isVersion(k) && !keep.has(k) && !(num(k) > num(CACHE))).map(k => caches.delete(k)));
}
self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    let m, open;
    // Read the pins afresh: install read them (prevCache) maybe minutes ago, and meanwhile the previous worker may have
    // pinned a worker started by a page of an even older version (tests/swrace.pw.js). /* feature: perf21 */
    metaP = null;
    try {
      m = await meta(); const old = (await caches.keys()).filter(k => isVersion(k) && k !== CACHE);
      const all = await allClients(), live = new Set(all.map(c => c.id));
      open = old.length ? all : [];
      // a pin the old worker made during the install, for a worker that may still be loading (not listed yet), gets
      // the same few seconds' grace here (older pins of closed pages and workers do not)
      for (const id of Object.keys(m.pins)) if (!live.has(id) && !pinsAtInstall.has(id) && !pinnedAt.has(id)) pinnedAt.set(id, Date.now());
      if (old.length) {
        // everything open now was loaded from the previous version: keep serving it that version
        const prev = m.current && old.includes(m.current) ? m.current : old.sort((a, b) => num(a) - num(b)).pop();
        for (const c of open) if (!m.pins[c.id]) m.pins[c.id] = prev;
      }
      m.current = CACHE;
    } finally { pinned(); }
    await saveMeta(m);
    await prune();
    await self.clients.claim();
    // pages opened with the previous version reload themselves at a safe moment
    for (const c of open) if (c.type === 'window' && m.pins[c.id]) c.postMessage({ type: 'updated', version: CACHE });
  })());
});
self.addEventListener('message', e => {
  if (!e.data || e.data.type !== 'hello' || !e.source) return;
  // a page has loaded (an old one may just have reloaded): tidy up, and tell an old page it missed the news
  e.waitUntil(meta().then(m => { if (m.pins[e.source.id]) e.source.postMessage({ type: 'updated', version: CACHE }); }).then(prune));
});
// Which saved copy serves a request: the one its page or worker was loaded from.
const guess = new Map(); // blob worker id -> CACHE name, for this run of the service worker
async function cacheFor(e, m) {
  if (e.request.mode === 'navigate') return CACHE; // a (re)loaded page is new: the current version
  const id = e.clientId;
  if (m.pins[id]) {
    // a worker started by an old page: Chrome names its parent page as the client of the worker's script request
    if (e.request.destination === 'worker' && e.resultingClientId && !m.pins[e.resultingClientId]) { m.pins[e.resultingClientId] = m.pins[id]; pinnedAt.set(e.resultingClientId, Date.now()); saveMeta(m); }
    return m.pins[id];
  }
  if (!id || !Object.keys(m.pins).length) return CACHE;
  // A blob worker (the play solver, Learn) loads its scripts without a request that names its page. If every
  // page open is an old one on the same version, it belongs to one of them; with old and new pages open at once
  // there is no telling, and it gets the current version.
  if (!guess.has(id)) {
    const cs = await allClients(), me = cs.find(c => c.id === id);
    let v = CACHE;
    if (me && me.url.startsWith('blob:')) {
      const wins = new Set(cs.filter(c => c.type === 'window').map(c => m.pins[c.id] || CACHE));
      if (wins.size === 1) v = [...wins][0];
    }
    guess.set(id, v);
    if (v !== CACHE) { m.pins[id] = v; pinnedAt.set(id, Date.now()); saveMeta(m); }
  }
  return guess.get(id);
}
let pruneAt = 0;
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.includes('/api/') || url.pathname.includes('/ben/models/')) return; // BEN's models: the BEN worker caches them itself
  e.respondWith((async () => {
    await pinsReady;
    const m = await meta();
    let name = await cacheFor(e, m);
    if (name !== CACHE && !(await caches.has(name))) name = CACHE;
    if (name !== CACHE && Date.now() - pruneAt > 60000) { pruneAt = Date.now(); e.waitUntil(prune()); }
    const key = e.request.mode === 'navigate' ? './' : e.request;
    // A named match reads the selected version in one Cache Storage call.
    const hit = await caches.match(key, { cacheName: name });
    if (hit) return hit;
    // not saved (a file outside CORE, e.g. BEN's scripts): fetch it, and keep it for offline use in the current
    // version's copy only if that copy doesn't have it yet (never replace a saved file mid-session)
    const res = await fetch(e.request);
    if (res.status === 200 && res.type === 'basic' && name === CACHE) {
      const keep = res.clone();
      e.waitUntil(caches.open(name).then(c => c.put(key, keep)).catch(() => { }));
    }
    return res;
  })().catch(() => Response.error()));
});
CORE.push('js/min/drills.js'); // feature: drills (its own line, so CORE above merges cleanly)
CORE.push('js/min/trainer.js'); // feature: trainer (helpers shared by counting, defence, declarer)
CORE.push('js/min/counting.js'); // feature: counting (its own line, so CORE above merges cleanly)
CORE.push('js/drbid-worker.js'); // feature: perf11 (the Your mistakes bidding check's worker)
CORE.push('js/min/scoring.js'); // feature: scoring
CORE.push('js/ltdeal-worker.js'); // feature: perf12 (Lead practice deal worker)
CORE.push('js/min/defence.js'); // feature: defence
CORE.push('js/min/declarer.js'); // feature: declarer
CORE.push('js/min/conventions.js'); // feature: conventions (Convention practice)
CORE.push('js/min/bidreview.js'); // feature: bidreview (your bidding against the robots' in the hand record)
CORE.push('js/min/render.js'); // the page's main script, part 1 (js/render.js, then js/app.js); one push per line: build.mjs reads them for HASH
CORE.push('js/min/progress.js'); // feature: progress (Your progress)
CORE.push('js/conv-worker.js'); // feature: convworker29 (Convention practice's deal search worker)
CORE.push('js/syscard-worker.js');
CORE.push('js/compare-worker.js');
CORE.push('js/min/solver.js'); // feature: solver (Double-dummy solver)
CORE.push('js/min/handeval.js'); // feature: handeval (Hand evaluation practice)
CORE.push('js/min/picture.js'); // feature: picture (an image of a hand record)
CORE.push('js/min/match8.js'); // feature: match8 (an 8-board match against the robots)
CORE.push('js/min/challenge.js'); // feature: challenge (challenge a friend: the same boards, compared in IMPs)
CORE.push('js/min/claimrest.js'); // feature: claimrest (Claim the rest when every card left is a winner)
CORE.push('js/min/showed.js'); // feature: showed (what the bidding showed, every hand summed up)
CORE.push('js/min/session.js'); // feature: session (the last practice session summed up on the home page)
// GENERATED by build.mjs (the content hash of each CORE file, for install above). Do not edit by hand. /* feature: perf20 */
const HASH = {"./":"db33516b235ee1c1","style.min.css":"f9dd4d6c7262b7ab","config.js":"4a8b6bcf2e51c046","manifest.webmanifest":"10aa300be674c1a0","icon-192.png":"fcb25d648d3b0db6","apple-touch-icon.png":"6d2f9111558059fb","js/dds-worker.js":"5618d9e799c2dc2d","js/min/engine.js":"ece018b63ad4b75c","js/min/par.js":"d9baa6902fc31a4d","js/min/bidding.js":"50a4f3fc16dd7239","js/min/leads.js":"f05f30388554a943","js/min/bots.js":"f2965cbbed9b9313","js/min/ddplay.js":"70ddf1d7ee7bb949","js/min/table.js":"0f62ffa83bfc8b3f","js/min/net.js":"5f03d412d67bcce9","js/min/analysis.js":"478bdfc759db2100","js/min/benbridge.js":"645fbe27776576b0","js/min/deals.js":"cbc5fd65831c61db","js/min/stats.js":"f3c4f6bb7c284da6","js/min/leaks.js":"59b59c99a66d1e14","js/min/chatsym.js":"67d0ad1d26c1185f","js/min/daily.js":"03e2e336c5b940c9","js/min/bidpractice.js":"4cea2552ccfd5720","js/min/card.js":"70b7c0f8fcb05595","js/min/bx.js":"d38dd3d7b5c98621","js/min/explorer.js":"5cd202021add08e6","js/min/flashcards.js":"48c64cc8679a811a","js/min/notify.js":"9560740cc043ff6b","js/min/share.js":"f54f2d1cbd35b5e7","js/min/played.js":"ad1528c1932e5223","js/min/suitorder.js":"f7f32be7ec4573d6","js/min/autoplay.js":"40466b63bf91046f","js/min/showpoints.js":"351c45d0e1e23dea","js/min/skip.js":"ec6264d8011962cc","js/min/leadtrainer.js":"d3ac40c8fb31a8b5","js/min/playfrom.js":"2e59bc238172074d","js/min/rubber.js":"385142a81f982253","js/min/minibridge.js":"73ac68382fb46438","js/min/learn.js":"984d4bcf2b270675","js/min/dealgen.js":"9b41cf80b3442968","js/min/app.js":"9a70be69833f1c85","js/min/ux.js":"d5b18cf0462eb054","js/wasm/compiled.js":"3487df17fb6db7da","js/wasm/compiled.wasm":"69191cddcdeafac9","js/min/drills.js":"0dacdd176345dd52","js/min/trainer.js":"41597dbf2af40cab","js/min/counting.js":"c2e65b473c2534c1","js/drbid-worker.js":"1f3b195ee016903a","js/min/scoring.js":"4313b732974369af","js/ltdeal-worker.js":"8c1df5e32ff498dc","js/min/defence.js":"a332618a0e5734ee","js/min/declarer.js":"240fd894b9796bf4","js/min/conventions.js":"7f32cd3e2c31c9bb","js/min/bidreview.js":"e1668c334f8a92ff","js/min/render.js":"fad9a11b58d26b0f","js/min/progress.js":"99b594abcf819149","js/conv-worker.js":"b8cc928c0b9d9174","js/syscard-worker.js":"f3d77b95f7bb7c9a","js/compare-worker.js":"0246050fe6fbefe5","js/min/solver.js":"9d30864468fd58f2","js/min/handeval.js":"fee2bf29324f5fd4","js/min/picture.js":"ac77e46fe37aa189","js/min/match8.js":"9fe45d3e48350501","js/min/challenge.js":"45850f382672749b","js/min/claimrest.js":"11b593f2c37fd511","js/min/showed.js":"0a04ca38f11251b1","js/min/session.js":"81ceaa88d8b1f251"};
