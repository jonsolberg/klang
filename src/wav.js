/* Klang: reads WAV files in Node. SPDX-License-Identifier: GPL-3.0-or-later */
'use strict';
module.exports = function readWav(buf) {
  const v = new DataView(buf.buffer, buf.byteOffset, buf.byteLength), id = p => String.fromCharCode(v.getUint8(p), v.getUint8(p + 1), v.getUint8(p + 2), v.getUint8(p + 3));
  if (buf.length < 44 || id(0) !== 'RIFF' || id(8) !== 'WAVE') throw new Error('Not a WAV file. Convert it first, for instance with: ffmpeg -i song.mp3 song.wav');
  let p = 12, f = null;
  while (p + 8 <= buf.length) {
    const size = v.getUint32(p + 4, true), at = p + 8;
    if (id(p) === 'fmt ') { f = { kind: v.getUint16(at, true), ch: v.getUint16(at + 2, true), rate: v.getUint32(at + 4, true), bits: v.getUint16(at + 14, true) }; if (f.kind === 0xFFFE) f.kind = v.getUint16(at + 24, true); }
    if (id(p) === 'data' && f) {
      const B = f.bits / 8, n = Math.floor(Math.min(size, buf.length - at) / B / f.ch), out = Array.from({ length: f.ch }, () => new Float32Array(n));
      const get = f.kind === 3 ? (B === 8 ? q => v.getFloat64(q, true) : q => v.getFloat32(q, true)) : B === 2 ? q => v.getInt16(q, true) / 32768 : B === 3 ? q => (v.getInt8(q + 2) * 65536 + v.getUint16(q, true)) / 8388608 : B === 4 ? q => v.getInt32(q, true) / 2147483648 : q => v.getUint8(q) / 128 - 1;
      for (let i = 0; i < n; i++) for (let c = 0; c < f.ch; c++) out[c][i] = get(at + (i * f.ch + c) * B);
      return { channels: out, rate: f.rate };
    }
    p = at + size + (size & 1);
  }
  throw new Error('The WAV file has no sound in it.');
};
