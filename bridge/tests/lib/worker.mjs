// Run src/worker.js (the Cloudflare Worker: Lobby, TableRoom, BoardStore) in Node, for server tests and benches.
// Bundles it with esbuild (from wrangler's install) and a stub for 'cloudflare:workers' (DurableObject keeps ctx and env),
// and gives a mock Durable Object storage that counts rows. Used by tests/robotsplit.mjs, matchsync.mjs, dailypost.mjs,
// serverbench.mjs.
//   import { bundleWorker, workerAt, currentWorker, MockStorage, ROOT } from './lib/worker.mjs';
//   const OLD = await workerAt('bebf03f');           // src/worker.js at a commit (git show), bundled and imported
//   const NEW = await currentWorker();                // the working tree's src/worker.js
//   const NEW2 = await currentWorker('\nexport { BoardStore };');  // extra source appended (export internals)
//   const room = new NEW.TableRoom({ storage: new MockStorage(), ... }, env);
// Each bundle has its own copy of game.js (its own caches and warm-up state, like a fresh isolate).
import { execFileSync } from 'child_process';
import fs from 'fs'; import os from 'os'; import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
export const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..'); // bridge/
const stub = { name: 'cf', setup(b) {
  b.onResolve({ filter: /^cloudflare:workers$/ }, () => ({ path: 'cf', namespace: 'cf' }));
  b.onLoad({ filter: /.*/, namespace: 'cf' }, () => ({ contents: 'export class DurableObject { constructor(ctx, env) { this.ctx = ctx; this.env = env; } }' }));
} };
// The Workers runtime global that src/worker.js uses for its auto-response; Node has none.
globalThis.WebSocketRequestResponsePair ??= class { constructor(a, b) { this.a = a; this.b = b; } };
let n = 0;
// Bundle worker source text (resolved against src/, so its imports of ./game.js etc. are the working tree's) and import it.
export async function bundleWorker(contents, name = 'worker') {
  const esbuild = require('esbuild');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bridge-worker-'));
  const out = path.join(tmp, `${name}-${n++}.mjs`);
  try {
    await esbuild.build({ stdin: { contents, resolveDir: path.join(ROOT, 'src'), sourcefile: name + '.js' }, bundle: true, format: 'esm', platform: 'neutral', outfile: out, plugins: [stub], logLevel: 'error' });
    return await import(pathToFileURL(out).href);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}
export const workerSourceAt = commit => execFileSync('git', ['show', commit + ':bridge/src/worker.js'], { cwd: ROOT }).toString();
export const workerAt = (commit, extra = '') => bundleWorker(workerSourceAt(commit) + extra, 'old');
export const currentWorker = (extra = '') => bundleWorker(fs.readFileSync(path.join(ROOT, 'src/worker.js'), 'utf8') + extra, 'new');
// src/game.js (the bundle `node build.mjs` writes: rules + robots, as the server runs them).
export const game = () => import(pathToFileURL(path.join(ROOT, 'src/game.js')).href);

// Mock Durable Object storage: values structured-cloned in and out (as the real one), rows read and written counted,
// one alarm (alarms = how many times it was set).
export class MockStorage {
  constructor() { this.m = new Map(); this.read = 0; this.written = 0; this.alarm = null; this.alarms = 0; }
  async get(k) {
    if (Array.isArray(k)) { const r = new Map(); for (const x of k) if (this.m.has(x)) { r.set(x, structuredClone(this.m.get(x))); this.read++; } return r; }
    this.read++; return structuredClone(this.m.get(k));
  }
  async put(k, v) {
    if (typeof k === 'object') { for (const [a, b] of Object.entries(k)) { this.m.set(a, structuredClone(b)); this.written++; } }
    else { this.m.set(k, structuredClone(v)); this.written++; }
  }
  async delete(k) { for (const x of [].concat(k)) { this.m.delete(x); this.written++; } }
  async list({ prefix = '', limit = Infinity } = {}) {
    const ks = [...this.m.keys()].filter(k => k.startsWith(prefix)).sort().slice(0, limit);
    this.read += ks.length; return new Map(ks.map(k => [k, structuredClone(this.m.get(k))]));
  }
  async deleteAll() { this.m.clear(); }
  async setAlarm(at) { this.alarm = at; this.written++; this.alarms++; }
  async getAlarm() { return this.alarm; }
  async deleteAlarm() { this.alarm = null; }
}
