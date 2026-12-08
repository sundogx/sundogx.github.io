// Node setup shared by the trainer tests (defencetest, declarertest, missedtest, declunblocktest, declovertaketest):
// the page globals js/defence.js and js/declarer.js expect (engine, leads, bots, ddplay, DD_TRUMP) and the DD solver.
//   const { E, B, D, solver } = require('./lib/trainerenv.js');
//   const solve = await solver(), check = await solver(); // separate instances, one compiled module
const fs = require('fs'), path = require('path');
const JS = path.join(__dirname, '..', '..', 'js');
const E = require(path.join(JS, 'engine.js'));
Object.assign(globalThis, E);
Object.assign(globalThis, require(path.join(JS, 'leads.js')));
const B = require(path.join(JS, 'bots.js'));
globalThis.botCall = B.botCall; globalThis.botPlay = B.botPlay;
const D = require(path.join(JS, 'ddplay.js'));
Object.assign(globalThis, D); globalThis.DD_TRUMP = { S: 0, H: 1, D: 2, C: 3, N: 4 };
let mod = null;
async function solver() {
  mod = mod || await WebAssembly.compile(fs.readFileSync(path.join(JS, 'wasm', 'compiled.wasm')));
  return D.ddSolver(require(path.join(JS, 'wasm', 'compiled.js')), mod);
}
module.exports = { E, B, D, solver };
