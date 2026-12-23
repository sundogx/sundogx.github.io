// npm test: runs the test scripts at the same time (each in its own process) and prints their output in this order,
// as if run one after another. Fails if any of them fails. tests/sim.js shows only its last line (the stats).
// Usage: node tests/all.js [jobs=cores]
const { spawn } = require('child_process');
const os = require('os'), path = require('path');
const TESTS = [
  ['match8test.js'],
  ['challengetest.js'],
  ['claimresttest.js', '200'],
  ['declunblocktest.js'],
  ['declovertaketest.js'],
  ['play-heuristic-regression.js'],
  ['eqowntest.js'],
  ['cxcalltest.js'],
  ['ddpeopletest.js'],
  ['seatsincetest.mjs'],
  ['leadhumtest.js'],
  ['leadrufftest.js'],
  ['lebfittest.js'],
  ['lebexplain-edge.js'],
  ['bid-partner-regression.js'],
  ['bid-cue-raise-regression.js'],
  ['test.js'], ['rubbertest.js'], ['minitest.js', '200'], ['ddtest.js', '200'], ['bidfuzz.js', '1000'], ['describe.js', '500'], ['bidknobs.js'], ['bidsides.js'],
  ['rulesfuzz.js', '600'], ['sharetest.js'], ['dealgentest.js'], ['countingtest.js'], ['progresstest.js'], ['solvertest.js'], ['handevaltest.js'], ['picturetest.js', '120'], ['scoringtest.js'], ['defencetest.js', '15'], ['declarertest.js', '15'], ['missedtest.js'], ['drilltest.js'], ['drillbidtest.js'], ['flashcards.js'], ['convtest.js'], ['alerttest.js'], ['syscardtest.js'], ['bidreviewtest.js'], ['playfromtest.js'], ['claimnote32.js'], ['workerbuild.js'], ['sim.js', { last: true }],
];
// js/min/ (the minified copies the page loads) is committed, and later steps regenerate it, so check it first: a stale copy would ship old code.
{ const c = require('child_process').spawnSync(process.execPath, [path.join(__dirname, '..', 'build.mjs'), '--check'], { cwd: path.join(__dirname, '..'), encoding: 'utf8' });
  if (c.status !== 0) { process.stderr.write((c.stdout || '') + (c.stderr || '') + 'FAILED: js/min/ is stale. Run `node build.mjs` and commit js/min/.\n'); process.exit(1); } }
const J = Math.max(1, +process.argv[2] || os.cpus().length);
const res = TESTS.map(() => null);
let next = 0, shown = 0, failed = 0;
function show() { // print finished tests in list order
  while (shown < TESTS.length && res[shown]) {
    const [args, r] = [TESTS[shown], res[shown]];
    let out = r.out;
    if (args.some(a => a && a.last)) { const lines = out.split('\n').filter(Boolean); out = lines.length ? lines[lines.length - 1] + '\n' : ''; }
    process.stdout.write(out);
    if (r.code !== 0) { failed++; console.error(`FAILED (exit ${r.code}): node tests/${args.filter(a => typeof a === 'string').join(' ')}`); }
    shown++;
  }
  if (shown === TESTS.length) process.exitCode = failed ? 1 : 0;
}
function start() {
  if (next >= TESTS.length) return;
  const i = next++, args = TESTS[i].filter(a => typeof a === 'string');
  const p = spawn(process.execPath, [path.join(__dirname, args[0]), ...args.slice(1)], { cwd: path.join(__dirname, '..'), stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  p.stdout.on('data', d => { out += d; });
  p.stderr.on('data', d => { out += d; });
  p.on('close', code => { res[i] = { out, code: code === null ? 1 : code }; show(); start(); });
}
for (let k = 0; k < Math.min(J, TESTS.length); k++) start();
