/* Klang: simple simulated rigs, only for training and testing. SPDX-License-Identifier: GPL-3.0-or-later */
'use strict';
const TAU = 2 * Math.PI;
const rng = s => () => { s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
function biquad(x, rate, type, f, q, gain = 0) {
  const A = 10 ** (gain / 40), w = TAU * Math.min(f, rate * .45) / rate, c = Math.cos(w), al = Math.sin(w) / (2 * q); let b0, b1, b2, a0, a1, a2;
  if (type === 'lp') { b0 = b2 = (1 - c) / 2; b1 = 1 - c; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al; }
  else if (type === 'hp') { b0 = b2 = (1 + c) / 2; b1 = -1 - c; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al; }
  else { b0 = 1 + al * A; b1 = a1 = -2 * c; b2 = 1 - al * A; a0 = 1 + al / A; a2 = 1 - al / A; }
  const y = new Float32Array(x.length); let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) { const v = (b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0; x2 = x1; x1 = x[i]; y2 = y1; y1 = v; y[i] = v; }
  return y;
}
const F = 4, TAPS = 12 * F, SINC = Float64Array.from({ length: TAPS * 2 + 1 }, (_, i) => { const t = (i - TAPS) / F; return (t ? Math.sin(Math.PI * t) / (Math.PI * t) : 1) * (.5 + .5 * Math.cos(Math.PI * (i - TAPS) / TAPS)); });
/** Runs a curve at four times the rate, so it doesn't fold high overtones back. */
function shape(x, fn) {
  const n = x.length * F, up = new Float32Array(n), y = new Float32Array(x.length);
  for (let i = 0; i < n; i++) { const base = Math.floor(i / F), fr = i - base * F; let s = 0; for (let k = -11; k <= 12; k++) { const j = base + k; if (j >= 0 && j < x.length) s += x[j] * SINC[TAPS + fr - k * F] || 0; } up[i] = fn(s); }
  for (let i = 0; i < x.length; i++) { let s = 0; for (let k = -TAPS; k <= TAPS; k++) { const j = i * F + k; if (j >= 0 && j < n) s += up[j] * SINC[TAPS + k]; } y[i] = s / F; }
  return y;
}
const CURVES = {
  soft: v => Math.tanh(v), hard: v => Math.max(-1, Math.min(1, v)), uneven: v => v > 0 ? Math.tanh(v) : Math.tanh(v * .6) / .75,
  cubic: v => { const c = Math.max(-1.5, Math.min(1.5, v)); return c - c * c * c * 4 / 27; }, fold: v => v / Math.sqrt(1 + v * v), diode: v => Math.sign(v) * (1 - Math.exp(-Math.abs(v)))
};
/** drive in dB over a peak-normalised guitar. */
function amp(x, rate, p) {
  let k = 0; for (const v of x) k = Math.max(k, Math.abs(v));
  let y = Float32Array.from(x, v => v / k); y = biquad(y, rate, 'hp', p.tight, .7); y = biquad(y, rate, 'peak', p.pf, .7, p.pg);
  const g = 10 ** (p.drive / 20);
  if (p.stages === 2) { const a = Math.sqrt(g); y = shape(y, v => CURVES[p.curve](v * a)); y = biquad(y, rate, 'hp', 60, .7); y = shape(y, v => CURVES[p.curve](v * a)); }
  else y = shape(y, v => CURVES[p.curve](v * g));
  for (const [f, q, d] of p.eq) y = biquad(y, rate, 'peak', f, q, d);
  y = biquad(biquad(biquad(y, rate, 'hp', p.lo, .8), rate, 'lp', p.hi, .8), rate, 'lp', p.hi * 1.1, .7);
  k = 0; for (const v of y) k = Math.max(k, Math.abs(v)); for (let i = 0; i < y.length; i++) y[i] /= k || 1;
  return y;
}
function randomAmp(r, curves) {
  return { drive: r() * 54, curve: curves[r() * curves.length | 0], stages: r() < .4 ? 2 : 1, tight: 50 + r() * 200, pf: 500 + r() * 1200, pg: r() * 10 - 2,
    eq: [[200 * 2 ** r(), .8, r() * 10 - 5], [700 * 2 ** r(), .8, r() * 14 - 9], [2500 * 2 ** (r() * .8), .9, r() * 12 - 4]], lo: 60 + r() * 60, hi: 3800 + r() * 3000 };
}
function delay(x, rate, time, mix, fb) { const d = Math.round(time * rate), y = Float32Array.from(x), w = new Float32Array(x.length); for (let i = d; i < x.length; i++) { w[i] = x[i - d] + fb * w[i - d]; y[i] = (1 - mix) * x[i] + mix * w[i]; } return y; }
function reverb(x, rate, seconds, mix, r) {
  const y = new Float32Array(x.length), out = Float32Array.from(x, v => v * (1 - mix)); let e = 0;
  for (let k = 0; k < 8; k++) { const d = Math.round((.029 + r() * .05) * rate), g = 10 ** (-3 * d / rate / seconds), b = new Float32Array(x.length); for (let i = 0; i < x.length; i++) { b[i] = x[i] + (i >= d ? g * b[i - d] : 0); if (i >= d) y[i] += b[i - d] * (k % 2 ? 1 : -1); } }
  let z = y; for (const t of [.005, .0017]) { const d = Math.round(t * rate), q = new Float32Array(x.length); for (let i = 0; i < x.length; i++) q[i] = -.7 * z[i] + (i >= d ? z[i - d] + .7 * q[i - d] : 0); z = q; }
  let ex = 0; for (let i = 0; i < x.length; i++) { ex += x[i] ** 2; e += z[i] ** 2; } const s = Math.sqrt(ex / (e || 1)); for (let i = 0; i < x.length; i++) out[i] += z[i] * s * mix; return out;
}
function noise(x, level, r) { const g = 10 ** (level / 20); return Float32Array.from(x, v => v + g * (r() + r() + r() - 1.5)); }
module.exports = { rng, amp, randomAmp, delay, reverb, noise, biquad, CURVES };
