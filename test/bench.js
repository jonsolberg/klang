/* Runs the bench against simulated pedals: node test/bench.js. SPDX-License-Identifier: GPL-3.0-or-later */
'use strict';
const assert = require('assert'), fs = require('fs'), path = require('path'), B = require('../src/bench.js'), K = require('../src/klang.js'), S = require('../tools/sim.js'), W = require('../src/wav.js'), T = B.Tonex;
(async () => {
  for (let i = 0; i < 300; i++) { const d = Uint8Array.from({ length: 1 + i }, () => i % 3 ? Math.random() * 256 : 0x7D + (Math.random() < .5)); assert.deepStrictEqual([...T.unframe([...T.frame(d)].slice(1, -1))], [...d]); }
  const w = W(fs.readFileSync(path.join(__dirname, '../bench/guitar.wav'))), clip = w.channels[0]; assert.strictEqual(w.rate, 48000);
  for (const id of ['hx', 'iridium', 'tonex']) {
    const { port, audio, rig } = B.sim(id), p = new B.DRIVERS[id](port), s = new B.Session(p, audio, clip), r = S.rng(7), t = Date.now(), before = rig.mem && JSON.stringify(rig.mem), state = rig.state && [...rig.state()];
    console.log(`\n${id}: ${await p.connect()}`); if (p.copy) await p.copy(); await p.amp(0);
    for (const k of ['path', 'repeat', 'response', 'tour']) { const o = await s[k](); console.log(k.padEnd(9), o.ok ? 'pass' : 'FAIL', o.text); assert(o.ok); }
    let ok = 0; for (let i = 0; i < 4; i++) { const o = await s.hidden(r); console.log('hidden   ', o.ok ? 'pass' : 'FAIL', o.text); ok += o.ok; } assert(ok >= 3);
    let n = 0; await s.collect(12, [{ name: 'guitar', x: clip }], async (name, y, info) => { assert(y.length === clip.length && Object.keys(info.settings).length === p.controls.length); n++; }, null, r); assert.strictEqual(n, 12);
    await p.restore(); if (before) { const now = rig.mem; JSON.parse(before).forEach((q, i) => q.forEach((v, k) => assert(Math.abs(v - now[i][k]) < 1e-5, `preset ${i} setting ${k} was not put back`))); assert.deepStrictEqual([...rig.state()], state); console.log('restored  pass Everything was put back.'); }
    console.log(`${s.count} recordings, ${((Date.now() - t) / 1000).toFixed(0)} s`);
  }
  // a broken control, a silent cable and a noisy one must be noticed
  { const { port, audio } = B.sim('hx'), send = port.send, p = new B.HX(port); port.send = d => d[1] === 14 ? 0 : send(d); const s = new B.Session(p, audio, clip); await s.path(); await s.repeat(); const o = await s.response(); assert(!o.ok && !o.controls.Mid.ok && o.controls.Bass.ok); }
  await assert.rejects(new B.Session({}, { play: async (x, t) => new Float32Array(x.length + t) }, clip).path(), /Nothing came back/);
  await assert.rejects(new B.Session({}, { play: async (x, t) => Float32Array.from({ length: x.length + t }, () => Math.random() * .1) }, clip).path(), /noise/);
  await assert.rejects(new B.TonexOne({ send() {} }).connect(), /did not answer/);
  const tpl = { data: { device: 1, meta: {}, tone: { dsp0: { inputA: { '@input': 1 } }, dsp1: {}, snapshot0: { blocks: {} } } } }, h = B.HX.presets(tpl); assert(h.length === 5 && h.every((q, i) => q.doc.data.tone.dsp0.inputA['@input'] === 6 && q.doc.data.tone.dsp0.block0['@model'] === K.AMPS[i].amp && q.doc.data.tone.controller.dsp0.block0.Drive['@cc'] === 12));
  console.log('\nFaults are noticed, and the HX Stomp presets are right.');
})().catch(e => { console.error(e); process.exit(1); });
