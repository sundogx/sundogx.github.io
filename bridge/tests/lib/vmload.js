// Load a page script from js/ the way index.html does: its top-level functions become globals (or live in a given
// vm context), and its trailing `if (typeof module ...) module.exports = ...` line is dropped so nothing is exported.
// Use for functions the page has but the module export leaves out (describeCall, explorer, flashcards, analysis.js).
//   const { loadPage } = require('./lib/vmload.js');
//   loadPage('bidding.js');                       // into this process's global scope (vm.runInThisContext)
//   const ctx = pageContext({ parScore });        // a fresh context: globalThis + engine.js exports + extras
//   loadPage('analysis.js', ctx);
const fs = require('fs'), path = require('path'), vm = require('vm');
const JS = path.join(__dirname, '..', '..', 'js');
const source = f => fs.readFileSync(path.isAbsolute(f) ? f : path.join(JS, f), 'utf8').replace(/^if \(typeof module[^\n]*$/m, '');
function loadPage(file, ctx) {
  const code = source(file), opts = { filename: path.basename(file) };
  return ctx ? vm.runInContext(code, ctx, opts) : vm.runInThisContext(code, opts);
}
// A context with what page scripts expect: the engine's functions as globals and a stub window.
function pageContext(extra = {}) {
  const ctx = vm.createContext({ ...globalThis, window: { addEventListener() { } }, console });
  Object.assign(ctx, require(path.join(JS, 'engine.js')), extra);
  return ctx;
}
module.exports = { loadPage, pageContext, source, JS };
