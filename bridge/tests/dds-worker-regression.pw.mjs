// Exercise the real DDS worker in Chrome, holding WASM instantiation open across the first job.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chromium, serve } from './lib/pw.mjs';

const probe = String.raw`
const instantiate = WebAssembly.instantiate.bind(WebAssembly);
let instances = 0;
let warmSamples = 0;
let warmSolves = 0;
let release;
const gate = new Promise(resolve => { release = resolve; });
WebAssembly.instantiate = async (...args) => {
  instances++;
  if (instances === 1) self.postMessage({ probe: 'starting' });
  await gate;
  return instantiate(...args);
};
const sample = ddSample;
ddSample = (...args) => {
  if (args.length === 2) warmSamples++;
  return sample(...args);
};
const runSolve = ddRun;
ddRun = (instance, job) => {
  if (job.hands[job.mover].length === 4) warmSolves++;
  return runSolve(instance, job);
};
const sampleLead = leadSample;
leadSample = (view, solve, opts) => sampleLead(view, solve, { ...opts, rand: seededRand('dds-worker-lead') });
const handle = self.onmessage;
const pending = [];
self.onmessage = async e => {
  if (e.data.probe === 'flush') {
    release();
    await Promise.all(pending.splice(0));
    self.postMessage({ probe: 'flushed', instances, warmSamples, warmSolves });
  } else {
    if (e.data.warm) Math.random = seededRand('dds-worker-warmup');
    pending.push(handle(e));
  }
};
`;
const source = readFileSync(new URL('../js/dds-worker.js', import.meta.url), 'utf8');
const srv = await serve({
  route(file, _req, res) {
    if (file !== '/probe.html' && file !== '/js/dds-worker-probe.js') return false;
    res.setHeader('content-type', file.endsWith('.js') ? 'text/javascript' : 'text/html');
    res.end(file.endsWith('.js') ? source + '\n' + probe : '<!doctype html><title>DDS worker probe</title>');
    return true;
  },
});

let browser;
try {
  browser = await chromium.launch({ channel: 'chrome' });
  const page = await browser.newPage({ serviceWorkers: 'block' });
  await page.goto(srv.base + 'probe.html');
  for (const name of ['engine', 'bidding', 'leads', 'bots', 'ddplay']) {
    await page.addScriptTag({ url: srv.base + 'js/min/' + name + '.js' });
  }
  const result = await page.evaluate(async () => {
    const h = deal(seededRand('dds-worker-regression'));
    const table = {
      hands: h,
      auction: ['1N', 'P', 'P', 'P'].map((call, i) => ({ call, by: SEATS[(2 + i) % 4] })),
      contract: { level: 1, strain: 'N', declarer: 'S', doubled: 0 },
      vul: 'None',
      play: { tricks: [] },
    };
    const leadSamples = ddView(table, 'W');
    const wasm = await WebAssembly.compileStreaming(fetch('js/wasm/compiled.wasm'));

    async function run(warm) {
      const worker = new Worker('js/dds-worker-probe.js');
      try {
        const messages = [];
        let notify, fail;
        const failed = new Promise((_, reject) => { fail = reject; });
        worker.onmessage = ({ data }) => { messages.push(data); if (notify) notify(); };
        worker.onerror = e => fail(new Error(e.message));
        const waitFor = async probe => {
          await Promise.race([failed, new Promise(resolve => {
            const check = () => { if (messages.some(m => m.probe === probe)) resolve(); };
            notify = check;
            check();
          })]);
          return messages.splice(0);
        };

        if (warm) {
          worker.postMessage({ wasm });
          worker.postMessage({ warm: true });
          await waitFor('starting');
        }
        worker.postMessage({ k: 1, leadSamples, opts: { k: 2, minK: 2 } });
        worker.postMessage({ probe: 'flush' });
        const first = await waitFor('flushed');
        worker.postMessage({ warm: true });
        worker.postMessage({ k: 2, h, st: 'H' });
        worker.postMessage({ probe: 'flush' });
        return [first, await waitFor('flushed')];
      } finally {
        worker.terminate();
      }
    }

    return Promise.race([
      (async () => ({ warm: await run(true), cold: await run(false) }))(),
      new Promise((_, reject) => setTimeout(() => reject(new Error('DDS worker timed out')), 20000)),
    ]);
  });

  for (const [path, [first, second]] of Object.entries(result)) {
    const lead = first.filter(m => m.k === 1);
    assert.equal(lead.length, 3);
    assert(lead.slice(0, -1).every(m => m.result && Object.keys(m.result).length > 0));
    assert.deepEqual(lead.at(-1), { k: 1, results: lead.slice(0, -1).map(m => m.result) });

    const strain = second.filter(m => m.k === 2);
    assert.deepEqual(strain.slice(0, -1).map(m => m.decl), ['N', 'E', 'S', 'W']);
    assert(strain.slice(0, -1).every(m => m.st === 'H' && Number.isInteger(m.v) && m.v >= 0 && m.v <= 13));
    assert.deepEqual(strain.at(-1), { k: 2, st: 'H', done: true });

    for (const [i, batch] of [first, second].entries()) {
      assert.deepEqual(batch.filter(m => m.k), result.cold[i].filter(m => m.k));
      const { instances, warmSamples, warmSolves } = batch.find(m => m.probe === 'flushed');
      assert.equal(instances, 1, `${path} job ${i + 1}: WASM instances`);
      assert.equal(warmSamples, 0, `${path} job ${i + 1}: synthetic samples`);
      assert.equal(warmSolves, path === 'warm' ? 1 : 0, `${path} job ${i + 1}: warm solves`);
    }
  }
  console.log('DDS warm/first-lead overlap, cold fallback, late warm, and strain results passed');
} finally {
  await browser?.close();
  await srv.close();
}
