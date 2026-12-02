// The registry of js/bidding.js test knobs (round 24). Every BID_OFF('name') switch and BID_K('name') knob the code
// reads must have one row in the KNOB REGISTRY comment block of js/bidding.js, with its default and the functions
// that read it; every row must still be read. Usage: node tests/bidknobs.js [bidding.js]   (exit 1 on a mismatch)
//   node tests/bidknobs.js [bidding.js] --write   rewrites the name/default/where columns, keeping each row's note.
const fs = require('fs'), path = require('path');
const F = path.resolve(process.argv.slice(2).find(a => !a.startsWith('--')) || path.join(__dirname, '../js/bidding.js'));
const WRITE = process.argv.includes('--write');
const src = fs.readFileSync(F, 'utf8'), lines = src.split('\n');
const B0 = '// BEGIN KNOB REGISTRY', B1 = '// END KNOB REGISTRY';
const i0 = lines.findIndex(l => l.startsWith(B0)), i1 = lines.findIndex(l => l.startsWith(B1));
if (i0 < 0 || i1 < i0) { console.error('no KNOB REGISTRY block in ' + F); process.exit(1); }
// knobs used by the code (outside the registry block)
const used = {}; let fn = '(top)';
lines.forEach((l, i) => {
  if (i >= i0 && i <= i1) return;
  const m = l.match(/^(?:function\s+(\w+)|const\s+(\w+)\s*=)/); if (m) fn = m[1] || m[2];
  for (const r of [...l.matchAll(/(BID_K|(?<![\w.])K)\(['"](\w+)['"](?:,\s*([^)]+))?\)(\s*\?\?\s*(\(BID_OFF\('\w+'\) \? [\d.]+ : [\d.]+\)|[\w.]+))?/g), ...l.matchAll(/(BID_OFF)\('(\w+)'\)/g)]) {
    const t = r[1] === 'BID_OFF' ? 'off' : 'k', key = t + ' ' + r[2];
    const u = used[key] = used[key] || { t, n: r[2], d: new Set(), f: new Set() };
    u.d.add(t === 'off' ? '-' : (r[5] || r[3] || 'off').trim().replace(/\s+/g, '')); u.f.add(fn);
  }
});
// vulK(ctx, 'name') reads BID_OFF(name), BID_OFF(name + 'L') and BID_OFF(name + 'S')
for (const l of lines) for (const r of l.matchAll(/vulK\(ctx, '(\w+)'\)/g)) for (const n of [r[1], r[1] + 'L', r[1] + 'S']) {
  const key = 'off ' + n; used[key] = used[key] || { t: 'off', n, d: new Set(['-']), f: new Set(['vulK']) };
}
const row = /^\/\/\s+(off|k)\s+(\w+)\s+(\S+)\s+(\S+)\s*(.*)$/;
const reg = {};
for (const l of lines.slice(i0 + 1, i1)) { const m = l.match(row); if (m) reg[m[1] + ' ' + m[2]] = { d: m[3], f: m[4], note: m[5] }; }
const exp = u => ({ d: [...u.d].join('|'), f: [...u.f].join(',') });
let bad = 0;
const keys = Object.keys(used).sort((a, b) => a.localeCompare(b));
for (const k of keys) {
  const e = exp(used[k]), r = reg[k];
  if (!r) { bad++; if (!WRITE) console.log('MISSING row: ' + k + ' ' + e.d + ' ' + e.f); }
  else if (r.d !== e.d || r.f !== e.f) { bad++; if (!WRITE) console.log('STALE row: ' + k + ' has ' + r.d + ' ' + r.f + ', code ' + e.d + ' ' + e.f); }
}
for (const k of Object.keys(reg)) if (!used[k]) { bad++; if (!WRITE) console.log('DEAD row (no longer read): ' + k); }
if (WRITE) {
  const head = lines.slice(i0 + 1, i1).filter(l => !row.test(l));
  const out = keys.map(k => { const e = exp(used[k]), u = used[k]; return ('//   ' + u.t.padEnd(4) + u.n.padEnd(9) + ' ' + e.d.padEnd(18) + ' ' + e.f.padEnd(26) + ' ' + ((reg[k] && reg[k].note) || '(new: add a note)')).trimEnd(); });
  fs.writeFileSync(F, [...lines.slice(0, i0 + 1), ...head, ...out, ...lines.slice(i1)].join('\n'));
  console.log('wrote ' + keys.length + ' rows');
} else {
  console.log(JSON.stringify({ knobs: keys.length, off: keys.filter(k => k[0] === 'o').length, k: keys.filter(k => k[0] === 'k').length, mismatches: bad }));
  if (bad) { console.log('bidknobs: js/bidding.js KNOB REGISTRY is out of step: run node tests/bidknobs.js --write and add a note to new rows'); process.exit(1); }
}
