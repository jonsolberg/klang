#!/usr/bin/env node
/* Klang on the command line, and as a small web service.   SPDX-License-Identifier: GPL-3.0-or-later */
'use strict';
const fs = require('fs'), path = require('path'), http = require('http'), K = require('./src/klang.js'), readWav = require('./src/wav.js');
const [, , cmd, ...rest] = process.argv, opt = {}, args = []; for (let i = 0; i < rest.length; i++) rest[i].startsWith('--') ? opt[rest[i].slice(2)] = rest[++i] : args.push(rest[i]);
const hear = f => { const w = readWav(fs.readFileSync(f)); return K.analyse(w.channels, w.rate); }, read = f => JSON.parse(fs.readFileSync(f, 'utf8'));
function show(r) { console.log(`\n${r.name}, round ${r.round}`); for (const b of r.blocks) console.log(`  ${b.name.padEnd(17)} ${Object.entries(b.params).map(([k, v]) => k + ' ' + v).join(', ')}\n${' '.repeat(20)}${b.why}`); for (const n of r.notes) console.log('  * ' + n); if (r.error) console.log(`  Before this change: ${r.error.balance} dB off in balance, ${r.error.gain} in distortion.`); }
function save(r) { const o = opt.out || 'klang.json'; fs.writeFileSync(o, JSON.stringify(r, null, 2)); console.log('\nSaved ' + o); if (opt.template) { const h = o.replace(/\.json$/, '') + '.hlx'; fs.writeFileSync(h, JSON.stringify(K.toHlx(r, read(opt.template)), null, 1)); console.log('Saved ' + h); } }
/** POST a WAV to /analyse, or JSON to /propose {target}, /refine {recipe,target,heard}, /compare, /hlx {recipe,template}. */
function serve(port) {
  http.createServer((q, s) => {
    const send = (code, body, type = 'application/json') => { s.writeHead(code, { 'Content-Type': type }); s.end(type === 'application/json' ? JSON.stringify(body) : body); };
    if (q.method === 'GET') { const f = { '/': ['index.html', 'text/html; charset=utf-8'], '/src/klang.js': ['src/klang.js', 'text/javascript; charset=utf-8'], '/bench.html': ['bench.html', 'text/html; charset=utf-8'], '/src/bench.js': ['src/bench.js', 'text/javascript; charset=utf-8'], '/bench/guitar.wav': ['bench/guitar.wav', 'audio/wav'] }[q.url.split('?')[0]] || (/^\/img\/[a-z0-9]+\.webp$/.test(q.url.split('?')[0]) && fs.existsSync(path.join(__dirname, q.url.split('?')[0])) ? [q.url.split('?')[0].slice(1), 'image/webp'] : null); return f ? send(200, fs.readFileSync(path.join(__dirname, f[0])), f[1]) : send(404, { error: 'Not found' }); }
    const parts = []; let size = 0; q.on('data', c => { size += c.length; if (size > 200e6) q.destroy(); else parts.push(c); });
    q.on('end', () => { try { const body = Buffer.concat(parts); if (q.url === '/analyse') { const w = readWav(body); return send(200, K.analyse(w.channels, w.rate)); } const j = JSON.parse(body);
      const f = { '/propose': () => K.propose(j.target, j.options), '/refine': () => K.refine(j.recipe, j.target, j.heard), '/compare': () => K.compare(j.target, j.heard), '/hlx': () => K.toHlx(j.recipe, j.template) }[q.url]; f ? send(200, f()) : send(404, { error: 'Not found' }); } catch (e) { send(400, { error: e.message }); } });
  }).listen(port, opt.host || '127.0.0.1', () => console.log(`Klang is at http://${opt.host || 'localhost'}:${port}`));
}
try {
  if (cmd === 'listen' && args[0]) console.log(JSON.stringify(hear(args[0]), null, 2));
  else if (cmd === 'match' && args[0]) { const r = K.propose(hear(args[0]), { name: opt.name }); show(r); save(r); }
  else if (cmd === 'refine' && args.length === 3) { const r = K.refine(read(args[0]), hear(args[1]), hear(args[2])); show(r); save(r); }
  else if (cmd === 'serve') serve(+opt.port || 8088);
  else console.log(`Klang ${K.VERSION}\n\n  node klang.js match guitar.wav [--name NAME] [--out recipe.json] [--template exported.hlx]\n  node klang.js refine recipe.json guitar.wav me-through-the-pedal.wav [--out ...] [--template ...]\n  node klang.js listen guitar.wav\n  node klang.js serve [--port 8088] [--host 0.0.0.0]`);
} catch (e) { console.error(e.message); process.exitCode = 1; }
