/* Klang: does it get closer? A pretend pedal it knows nothing about, and different playing on each side.
 * node test/loop.js <folder with dry WAV files> [rounds]   SPDX-License-Identifier: GPL-3.0-or-later */
'use strict';
const fs = require('fs'), path = require('path'), K = require('../src/klang.js'), W = require('../src/wav.js'), S = require('../tools/sim.js');
const dir = process.argv[2], files = fs.readdirSync(dir).filter(f => /\.wav$/i.test(f)).sort(), held = files.slice(Math.floor(files.length * .7)), r = S.rng(77), N = +process.argv[3] || 16;
const load = f => { const w = W(fs.readFileSync(path.join(dir, f))); return { x: w.channels[0].slice(0, w.rate * 12), rate: w.rate }; };
// the pretend pedal: every amp has its own voice and its own idea of what the Drive knob does
const voice = {}; K.AMPS.forEach((a, i) => { voice[a.amp] = Object.assign(S.randomAmp(r, ['fold', 'diode']), { base: i * 9 - 4, range: 26 + r() * 10 }); });
function pedal(recipe, x, rate) {
  let y = x; const get = t => recipe.blocks.find(b => b.type === t), a = get('amp'), v = voice[a.model];
  y = S.amp(y, rate, Object.assign({}, v, { drive: v.base + v.range * a.params.Drive ** 1.4 }));
  const e = get('eq'), F = { '62p5Hz': 62.5, '125Hz': 125, '250Hz': 250, '500Hz': 500, '1kHz': 1000, '2kHz': 2000, '4kHz': 4000, '8kHz': 8000 }; for (const k in F) y = S.biquad(y, rate, 'peak', F[k], 1.4, e.params[k] || 0);
  const d = get('delay'); if (d) y = S.delay(y, rate, d.params.Time, d.params.Mix, d.params.Feedback);
  const q = get('reverb'); if (q) y = S.reverb(y, rate, 1 + q.params.Decay * 3, q.params.Mix, r);
  return y;
}
const avg = a => a.reduce((x, y) => x + y, 0) / a.length, same = [], ROUNDS = 5;
const trace = process.argv.includes('trace');
function run(samePart) {
  const log = Array.from({ length: ROUNDS }, () => []); let better = 0; r.seed && 0;
  for (let i = 0; i < N; i++) {
    const q = S.rng(900 + i), A = load(held[i % held.length]), B = samePart ? A : load(held[(i + 5) % held.length]), p = S.randomAmp(q, ['soft', 'hard', 'uneven', 'cubic']);
    let t = S.amp(A.x, A.rate, p); if (i % 3 === 0) t = S.delay(t, A.rate, .2 + q() * .4, .3, .3); t = S.noise(t, -50, q);
    const T = K.analyse(t, A.rate); if (!samePart) same.push(K.compare(T, K.analyse(S.noise(S.amp(B.x, B.rate, p), -50, q), B.rate)).balance);
    let recipe = K.propose(T); const row = [];
    for (let k = 0; k < ROUNDS; k++) {
      const H = K.analyse(S.noise(pedal(recipe, B.x, B.rate), -55, q), B.rate), real = samePart ? H : K.analyse(S.noise(pedal(recipe, A.x, A.rate), -55, q), A.rate), c = K.compare(T, real);
      const a = recipe.blocks[0], v = voice[a.model], drive = v.base + v.range * a.params.Drive ** 1.4; // the true drive, which only the test knows
      if (trace) console.log(i, k, a.name.padEnd(15), 'knob', a.params.Drive, 'drive', drive.toFixed(0), 'wanted', p.drive.toFixed(0), 'heard', H.gain, 'target', T.gain);
      log[k].push([c.balance, Math.abs(drive - p.drive)]); row.push(c.balance); if (k < ROUNDS - 1) recipe = K.refine(recipe, T, H);
    }
    if (Math.min(row[3], row[2]) < row[0]) better++;
  }
  console.log(samePart ? '\nYou play the same part:' : '\nYou play something else:'); console.log('round   tone error dB   drive error dB'); log.forEach((l, k) => console.log(String(k).padEnd(8), avg(l.map(v => v[0])).toFixed(2).padStart(10), avg(l.map(v => v[1])).toFixed(1).padStart(15))); console.log(`Closer than the first guess: ${better} of ${N}`);
}
run(true); run(false);
console.log(`\nDifferent notes alone change the balance by ${avg(same).toFixed(1)} dB.`);
