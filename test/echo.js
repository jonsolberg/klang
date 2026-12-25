/* Klang: are echoes and tails found, and only when they are there?   SPDX-License-Identifier: GPL-3.0-or-later */
'use strict';
const fs = require('fs'), path = require('path'), K = require('../src/klang.js'), W = require('../src/wav.js'), S = require('../tools/sim.js');
const dir = process.argv[2], files = fs.readdirSync(dir).filter(f => /\.wav$/i.test(f)).sort(), r = S.rng(5), N = Math.min(files.length, +process.argv[3] || 40);
let hit = 0, miss = 0, wrong = 0, falseAlarm = 0; const sureDry = [], tails = [];
for (let i = 0; i < N; i++) {
  const w = W(fs.readFileSync(path.join(dir, files[i]))), x = S.amp(w.channels[0].slice(0, w.rate * 14), w.rate, S.randomAmp(r, ['soft', 'hard', 'uneven'])), dry = K._.findDelay(x, w.rate);
  if (dry.found) falseAlarm++; sureDry.push(dry.sure);
  const time = .08 + r() * .7, mix = .12 + r() * .3, d = K._.findDelay(S.delay(x, w.rate, time, mix, r() * .5), w.rate);
  if (!d.found) miss++; else if (Math.abs(d.time - time) < .003) hit++; else wrong++;
  const sec = [.5, 1.2, 2.5][i % 3]; tails.push([0, K._.findTail(x, w.rate)], [sec, K._.findTail(S.reverb(x, w.rate, sec, .25, r), w.rate)]);
}
console.log(`Echo: found ${hit} of ${N}, wrong time ${wrong}, missed ${miss}. False alarms on dry guitar: ${falseAlarm} of ${N}. Highest certainty on dry: ${Math.max(...sureDry)}`);
for (const s of [0, .5, 1.2, 2.5]) { const t = tails.filter(v => v[0] === s), q = t.filter(v => v[1].readable).map(v => v[1].seconds).sort((a, b) => a - b); console.log(`Tail ${s || 'dry'} s: readable ${q.length} of ${t.length}, middle ${q[q.length >> 1]}, range ${q[0]} to ${q[q.length - 1]}`); }
