// Run against a loopback server with isolated, in-memory versions of the production service worker.
// NODE_PATH=<dir with playwright-core> node tests/offline-update-edge.pw.mjs
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { chromium, serve } from './lib/pw.mjs';

const source = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
const assets = JSON.parse(source.match(/^const CORE = (\[[^\]]*\])/m)[1].replaceAll("'", '"'));
for (const [, asset] of source.matchAll(/^CORE\.push\('([^']+)'\)/gm)) assets.push(asset);
const app = 'js/min/app.js';
const worker = 'js/dds-worker.js';
const wasm = 'js/wasm/compiled.wasm';
const hash = body => createHash('sha256').update(body).digest('hex').slice(0, 16);

function release(version) {
  const files = Object.fromEntries(assets.map(asset => [asset, 'fixture']));
  files['./'] = `<!doctype html><html data-version="${version}"><script src="${app}"></script></html>`;
  files[app] = `self.appVersion = ${version};`;
  files[worker] = `self.onmessage = async () => postMessage([${version}, await (await fetch('wasm/compiled.wasm')).text()]);`;
  files[wasm] = String(version);
  const hashes = Object.fromEntries(assets.map(asset => [asset, hash(files[asset])]));
  files['sw.js'] = source.replace(/^const CACHE = .*$/m, `const CACHE = 'bridge-v${version}';`)
    .replace(/^const HASH = .*$/m, `const HASH = ${JSON.stringify(hashes)};`);
  return files;
}

const releases = [101, 102, 103, 104].map(release);
let deployed = 0;
let staleHtml = false;
let offline = false;
let staleRequests = 0;
const server = await serve({
  route(path, req, res) {
    if (offline) { req.socket.destroy(); return true; }
    const asset = path === '/' ? './' : path.slice(1);
    const stale = staleHtml && asset === './';
    if (stale) staleRequests++;
    const body = releases[stale ? 0 : deployed][asset];
    res.writeHead(body === undefined ? 404 : 200, {
      'cache-control': 'no-store',
      'content-type': asset === './' ? 'text/html' :
        asset.endsWith('.js') ? 'text/javascript' : 'application/octet-stream'
    });
    res.end(body);
    return true;
  }
});

const browser = await chromium.launch({ channel: 'chrome' });
try {
  const context = await browser.newContext();
  const first = await context.newPage();
  await first.goto(server.base);
  await first.evaluate(() => navigator.serviceWorker.register('sw.js').then(() => undefined));
  await first.waitForFunction(() => navigator.serviceWorker.controller?.state === 'activated');

  const update = page => page.evaluate(async () => {
    const registration = await navigator.serviceWorker.getRegistration();
    const finished = new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('service worker update timed out')), 10000);
      registration.addEventListener('updatefound', () => {
        const installing = registration.installing;
        const check = () => {
          if (['activated', 'redundant'].includes(installing.state)) {
            clearTimeout(timeout);
            resolve(installing.state);
          }
        };
        installing.addEventListener('statechange', check);
        check();
      }, { once: true });
    });
    const [state] = await Promise.all([finished, registration.update()]);
    return state;
  });
  const open = async () => {
    const page = await context.newPage();
    await page.goto(server.base);
    return page;
  };
  const probe = async page => page.evaluate(async workerPath => {
    const worker = new Worker(workerPath);
    try {
      let timeout;
      const versions = await new Promise((resolve, reject) => {
        timeout = setTimeout(() => reject(new Error('worker version probe timed out')), 5000);
        worker.onmessage = event => resolve(event.data);
        worker.onerror = event => reject(new Error(event.message));
        worker.postMessage('probe');
      }).finally(() => clearTimeout(timeout));
      return [Number(document.documentElement.dataset.version), self.appVersion, ...versions.map(Number)];
    } finally {
      worker.terminate();
    }
  }, worker);
  const expectVersion = async (page, version) => {
    assert.deepEqual(await probe(page), Array(4).fill(version), 'HTML, app, worker and worker dependency agree');
  };

  deployed = 1;
  assert.equal(await update(first), 'activated');
  const second = await open();
  deployed = 2;
  staleHtml = true;
  // The CDN can serve the root from two releases ago even when the immediate predecessor is cached.
  const staleState = await update(second);
  const afterStale = await open();
  const staleResult = await probe(afterStale);
  await afterStale.close();
  assert.deepEqual({ state: staleState, versions: staleResult }, {
    state: 'redundant', versions: [102, 102, 102, 102]
  }, 'a stale root must leave the last coherent version active');
  assert.equal(staleRequests, 2, 'the mismatched root was retried');

  staleHtml = false;
  assert.equal(await update(second), 'activated', 'retry the same release after the CDN catches up');
  const third = await open();
  deployed = 3;
  assert.equal(await update(third), 'activated');

  offline = true;
  const fourth = await open();
  await Promise.all([first, second, third, fourth].map((page, i) => expectVersion(page, 101 + i)));
  await first.reload();
  await expectVersion(first, 104);
  console.log('Four rapid versions stayed coherent offline, including after the oldest tab reloaded.');
} finally {
  await browser.close();
  await server.close();
}
