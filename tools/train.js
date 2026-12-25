/* Klang: teaches the engine to judge distortion, from dry guitar through simulated amps.
 * node tools/train.js <folder with dry WAV files>   SPDX-License-Identifier: GPL-3.0-or-later */
'use strict';
const fs = require('fs'), path = require('path'), K = require('../src/klang.js'), W = require('../src/wav.js'), S = require('./sim.js');
const dir = process.argv[2], files = fs.readdirSync(dir).filter(f => /\.wav$/i.test(f)).sort(), cut = Math.floor(files.length * .7), r = S.rng(11);
const load = f => { const w = W(fs.readFileSync(path.join(dir, f))), n = Math.min(w.channels[0].length, w.rate * 9); return { x: w.channels[0].slice(0, n), rate: w.rate }; };
const mixTwo = (a, b) => Float32Array.from(a, (v, i) => v + (b[i] || 0)); // two takes on top of each other stand in for chords
function make(list, count, curves) {
  const rows = [];
  for (let i = 0; i < count; i++) {
    const a = load(list[r() * list.length | 0]); let x = a.x; if (r() < .4) x = mixTwo(x, load(list[r() * list.length | 0]).x);
    const p = S.randomAmp(r, curves); let y = S.amp(x, a.rate, p); if (r() < .4) y = S.reverb(y, a.rate, .4 + r() * 2, r() * .35, r); if (r() < .7) y = S.noise(y, -70 + r() * 30, r);
    const t = K.analyse(y, a.rate); rows.push({ f: t.features, g: p.drive / 54, balance: t.balance, curve: p.curve });
  }
  return rows;
}
function solve(A, b) { const n = b.length, M = A.map((q, i) => [...q, b[i]]); for (let i = 0; i < n; i++) { let p = i; for (let j = i; j < n; j++) if (Math.abs(M[j][i]) > Math.abs(M[p][i])) p = j;[M[i], M[p]] = [M[p], M[i]]; for (let j = 0; j < n; j++) if (j !== i) { const q = M[j][i] / M[i][i]; for (let k = i; k <= n; k++) M[j][k] -= q * M[i][k]; } } return M.map((q, i) => q[n] / q[i]); }
const train = make(files.slice(0, cut), 700, ['soft', 'hard', 'uneven', 'cubic']), m = train[0].f.length;
const mean = Array.from({ length: m }, (_, i) => train.reduce((s, v) => s + v.f[i], 0) / train.length), dev = mean.map((q, i) => Math.sqrt(train.reduce((s, v) => s + (v.f[i] - q) ** 2, 0) / train.length));
const ex = f => { const z = f.map((v, i) => Math.max(-3, Math.min(3, (v - mean[i]) / dev[i]))), q = [1, ...z]; for (let i = 0; i < m; i++) for (let j = i; j < m; j++) q.push(z[i] * z[j]); return q; };
const X = train.map(v => ex(v.f)), n = X[0].length, A = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => X.reduce((s, q) => s + q[i] * q[j], 0) + (i === j && i ? 8 : 0))), B = Array.from({ length: n }, (_, i) => X.reduce((s, q, k) => s + q[i] * train[k].g, 0));
const w = solve(A, B).map(v => +v.toFixed(5)), gain = { mean: mean.map(v => +v.toFixed(3)), dev: dev.map(v => +v.toFixed(3)), w };
const usual = K.BANDS.map((_, i) => +(train.reduce((s, v) => s + v.balance[i], 0) / train.length).toFixed(1));
const guess = f => Math.max(0, Math.min(1, ex(f).reduce((s, v, i) => s + v * w[i], 0)));
const score = (name, rows) => { const e = rows.map(v => Math.abs(guess(v.f) - v.g)).sort((a, b) => a - b), base = rows.map(v => Math.abs(.5 - v.g)).reduce((a, b) => a + b) / rows.length; console.log(name.padEnd(46), 'mean error', (e.reduce((a, b) => a + b) / e.length).toFixed(3), ' 90 % within', e[Math.floor(e.length * .9)].toFixed(3), ' (always guessing the middle:', base.toFixed(3) + ')'); };
score('Known amp types, new playing', make(files.slice(cut), 150, ['soft', 'hard', 'uneven', 'cubic']));
score('Amp types it never heard, new playing', make(files.slice(cut), 150, ['fold', 'diode']));
let src = fs.readFileSync(path.join(__dirname, '../src/klang.js'), 'utf8');
src = src.replace(/\/\*GAIN\*\/[^]*?\/\*GAIN\*\//, () => `/*GAIN*/ let GAIN = ${JSON.stringify(gain)}; /*GAIN*/`).replace(/\/\*USUAL\*\/[^]*?\/\*USUAL\*\//, () => `/*USUAL*/ const USUAL = ${JSON.stringify(usual)}; /*USUAL*/`);
fs.writeFileSync(path.join(__dirname, '../src/klang.js'), src);
