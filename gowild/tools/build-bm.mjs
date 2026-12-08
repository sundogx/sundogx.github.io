// Rebuilds the bookmarklet in install.html from gowild.user.js. Usage: node tools/build-bm.mjs .
import fs from 'node:fs';
const dir = process.argv[2] || '.';
const src = fs.readFileSync(dir + '/gowild.user.js', 'utf8');
const code = src.split('\n').filter(l => !/^\s*\/\//.test(l)).map(l => l.trim()).filter(Boolean).join('\n');
new Function(code); // syntax check
const href = 'javascript:' + encodeURIComponent(code + '\nvoid 0');
const html = fs.readFileSync(dir + '/install.html', 'utf8');
const repl = `<!--BOOKMARKLET--><a class="bm" href="${href}" onclick="if(location.protocol!=='javascript:'){alert('Drag this button to your bookmarks bar.');return false}">GoWild Reader</a><!--/BOOKMARKLET-->`;
if (!/<!--BOOKMARKLET-->[\s\S]*?<!--\/BOOKMARKLET-->/.test(html)) throw new Error('marker not found');
const out = html.replace(/<!--BOOKMARKLET-->[\s\S]*?<!--\/BOOKMARKLET-->/, repl);
fs.writeFileSync(dir + '/install.html', out);
fs.writeFileSync(process.argv[3] || '/dev/null', href);
console.log('bookmarklet bytes', href.length);
