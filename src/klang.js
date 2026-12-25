/*
 * Klang - listens to an isolated guitar and suggests an HX Stomp preset with a similar tone.
 * Copyright (C) 2026 Jon Solberg
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * One file without dependencies or page access: works in a browser, a WebView, a worker and Node.
 *   analyse(samples, rate)            what the recording sounds like
 *   propose(target)                   a first recipe: blocks with settings, as plain JSON
 *   refine(recipe, target, heard)     a better recipe, after hearing yourself through the last one
 *   compare(target, heard)            how far apart two recordings are
 *   check(recipe, catalog)            keeps only blocks and settings the pedal really has
 *   toHlx(recipe, template)           writes the recipe into a preset exported from the pedal
 */
(function (root, make) {
  if (typeof module === 'object' && module.exports) module.exports = make(); else root.Klang = make();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const VERSION = '0.1.0';
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  const round = (x, n = 3) => Math.round(x * 10 ** n) / 10 ** n;
  const db = p => 10 * Math.log10(p + 1e-20);
  const sorted = a => Float64Array.from(a).sort();
  const pct = (s, q) => s.length ? s[Math.min(s.length - 1, Math.max(0, Math.round(q * (s.length - 1))))] : 0;
  const median = a => pct(sorted(a), .5);

  // ---------------------------------------------------------------- FFT (in place, size a power of two)
  const tables = new Map();
  function fft(re, im) {
    const n = re.length;
    let t = tables.get(n);
    if (!t) {
      const cos = new Float64Array(n / 2), sin = new Float64Array(n / 2), rev = new Uint32Array(n), bits = Math.log2(n);
      for (let i = 0; i < n / 2; i++) { cos[i] = Math.cos(2 * Math.PI * i / n); sin[i] = -Math.sin(2 * Math.PI * i / n); }
      for (let i = 0; i < n; i++) { let r = 0; for (let b = 0; b < bits; b++) r = r << 1 | i >> b & 1; rev[i] = r >>> 0; }
      tables.set(n, t = { cos, sin, rev });
    }
    for (let i = 0; i < n; i++) { const j = t.rev[i]; if (j > i) { let x = re[i]; re[i] = re[j]; re[j] = x; x = im[i]; im[i] = im[j]; im[j] = x; } }
    for (let size = 2; size <= n; size *= 2) {
      const half = size / 2, step = n / size;
      for (let i = 0; i < n; i += size) for (let j = 0, k = 0; j < half; j++, k += step) {
        const a = i + j, b = a + half, xr = re[b] * t.cos[k] - im[b] * t.sin[k], xi = re[b] * t.sin[k] + im[b] * t.cos[k];
        re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi;
      }
    }
  }
  const windows = new Map();
  function hann(n) { let w = windows.get(n); if (!w) { w = Float64Array.from({ length: n }, (_, i) => .5 - .5 * Math.cos(2 * Math.PI * i / n)); windows.set(n, w); } return w; }
  function power(x, at, n) {
    const re = new Float64Array(n), im = new Float64Array(n), w = hann(n);
    for (let i = 0; i < n; i++) re[i] = (x[at + i] || 0) * w[i];
    fft(re, im);
    const p = new Float64Array(n / 2 + 1);
    for (let i = 0; i <= n / 2; i++) p[i] = re[i] * re[i] + im[i] * im[i];
    return p;
  }

  // ---------------------------------------------------------------- what the recording sounds like
  /** Third-octave centres, 80 Hz to 8 kHz. */
  const BANDS = Array.from({ length: 21 }, (_, i) => 80 * 2 ** (i / 3));

  /** Balance of the frequencies in dB, without the overall level. */
  function spectrum(frames, hz) {
    const out = BANDS.map(f => {
      const a = Math.max(1, Math.floor(f / 2 ** (1 / 6) / hz)), b = Math.max(a + 1, Math.ceil(f * 2 ** (1 / 6) / hz));
      let s = 0;
      for (const p of frames) for (let i = a; i < b && i < p.length; i++) s += p[i];
      return db(s / frames.length);
    });
    const m = out.reduce((x, y) => x + y) / out.length;
    return out.map(v => v - m);
  }

  /** Which notes are played and how much, to tell if two recordings are of the same part. */
  function notesOf(frames, hz) {
    const out = new Float64Array(44);
    for (const p of frames) {
      const v = new Float64Array(44); let s = 0;
      for (let k = 0; k < 44; k++) { const f = 98 * 2 ** (k / 12), a = Math.max(1, Math.round(f * .975 / hz)), b = Math.max(a, Math.round(f * 1.025 / hz)); for (let i = a; i <= b; i++) v[k] = Math.max(v[k], p[i]); }
      for (let k = 0; k < 44; k++) { let m = 0, c = 0; for (let j = Math.max(0, k - 5); j <= Math.min(43, k + 5); j++) { m += Math.log(v[j] + 1e-12); c++; } const e = Math.max(0, Math.log(v[k] + 1e-12) - m / c); s += e * e; out[k] += 0; v[k] = e; }
      s = Math.sqrt(s) || 1; for (let k = 0; k < 44; k++) out[k] += v[k] / s;
    }
    const m = out.reduce((a, b) => a + b) / 44; let n = 0; for (let k = 0; k < 44; k++) { out[k] -= m; n += out[k] ** 2; } n = Math.sqrt(n) || 1;
    return Array.from(out, v => round(v / n));
  }

  /** Numbers that change with distortion, but little with the notes or the frequency balance. */
  function gainFeatures(x, active, frames, hz, n) {
    // the average balance is taken out first, so an equaliser or a cab doesn't look like distortion
    const bins = frames[0].length, mean = new Float64Array(bins);
    for (const p of frames) { let s = 0; for (let i = 1; i < bins; i++) s += p[i]; for (let i = 1; i < bins; i++) mean[i] += p[i] / (s + 1e-20); }
    const lo = Math.round(200 / hz), hi = Math.min(bins - 1, Math.round(5000 / hz)), env = new Float64Array(bins);
    for (let i = lo; i <= hi; i++) { const w = Math.max(3, Math.round(i * .15)); let s = 0, c = 0; for (let k = Math.max(1, i - w); k <= Math.min(bins - 1, i + w); k++) { s += mean[k]; c++; } env[i] = s / c + 1e-20; }
    const flat = [], flatHigh = [], valley = [], crest = [], mid = Math.round(1500 / hz);
    for (const p of frames) {
      const one = (a, b) => { let g = 0, s = 0, c = 0; for (let i = a; i <= b; i++) { const v = p[i] / env[i] + 1e-12; g += Math.log(v); s += v; c++; } return 10 / Math.LN10 * (g / c - Math.log(s / c)); };
      flat.push(one(lo, mid)); flatHigh.push(one(mid, hi));
      const v = []; for (let i = lo; i <= mid; i++) v.push(db(p[i] / env[i])); const s = sorted(v); valley.push(pct(s, .95) - pct(s, .3));
    }
    const lev = [];
    for (const at of active) { let s = 0, k = 0; for (let i = 0; i < n; i++) { const v = x[at + i] || 0; s += v * v; if (Math.abs(v) > k) k = Math.abs(v); } lev.push(db(s / n)); crest.push(20 * Math.log10(k + 1e-12) - db(s / n)); }
    const sl = sorted(lev), sc = sorted(crest);
    // how much the level falls within a note: distortion holds it up
    const falls = []; for (let i = 0; i + 4 < lev.length; i++) if (active[i + 4] - active[i] === 4 * (active[1] - active[0])) falls.push(Math.max(0, lev[i] - lev[i + 4]));
    return [median(flat), median(flatHigh), median(valley), pct(sc, .5), pct(sc, .9), pct(sl, .9) - pct(sl, .1), pct(sl, .95) - pct(sl, .5), falls.length ? median(falls) : 3];
  }
  /*GAIN*/ let GAIN = {"mean":[-16.953,-9.278,29.137,6.872,9.616,7.468,2.209,0.35],"dev":[7.405,5.131,8.605,1.505,1.685,5.907,1.78,0.608],"w":[0.41904,-0.02457,-0.0992,-0.13474,0.02035,-0.03472,-0.01686,-0.17813,-0.13236,-0.00608,-0.02983,-0.02254,-0.04088,-0.02105,0.05331,-0.01988,0.01272,-0.02317,-0.03829,-0.00529,0.023,0.01376,0.01116,0.02531,-0.01102,-0.02843,-0.02237,0.04944,-0.00272,0.0457,0.03238,-0.01862,-0.00126,-0.00087,-0.01976,0.00789,0.01505,-0.03472,0.02307,0.02333,0.01779,-0.00643,0.01833,0.01308,0.03061]}; /*GAIN*/
  function gainOf(f) {
    if (!GAIN) return .5;
    const z = f.map((v, i) => clamp((v - GAIN.mean[i]) / GAIN.dev[i], -3, 3)), q = [1, ...z]; for (let i = 0; i < z.length; i++) for (let j = i; j < z.length; j++) q.push(z[i] * z[j]);
    return clamp(q.reduce((s, v, i) => s + v * GAIN.w[i], 0), 0, 1);
  }

  /** An echo leaves a peak at its delay in the cepstrum, whatever is played. */
  function findDelay(x, rate) {
    let n = 1; while (n < rate * 2.8) n *= 2;
    if (x.length < n) return { found: false, sure: 0 };
    const sum = new Float64Array(n); let count = 0;
    for (let at = 0; at + n <= x.length && count < 40; at += n >> 1) {
      const p = power(x, at, n), re = new Float64Array(n), im = new Float64Array(n);
      let tot = 0; for (const v of p) tot += v; if (tot < 1e-9) continue;
      const top = Math.min(n / 2, Math.round(5000 / rate * n)), low = Math.round(100 / rate * n), floor = tot / p.length * 1e-7;
      let m = 0; for (let i = low; i < top; i++) m += Math.log(p[i] + floor); m /= top - low;
      for (let i = low; i < top; i++) re[i] = re[n - i] = Math.log(p[i] + floor) - m;
      fft(re, im);
      const scale = n / (2 * (top - low));
      for (let i = 0; i < n / 2; i++) sum[i] += re[i] / n * scale; count++;
    }
    if (!count) return { found: false, sure: 0 };
    const a = Math.round(.07 * rate), b = Math.min(n / 2 - 2, Math.round(1.3 * rate));
    for (let i = 0; i < n / 2; i++) sum[i] /= count;
    // the band limit widens the peak to a few samples: add them up
    const wide = Math.max(1, Math.round(rate / 10000)), at = i => { let s = 0; for (let k = -wide; k <= wide; k++) s = Math.max(s, sum[i + k] || 0); return s; };
    let s2 = 0; for (let i = a; i < b; i++) s2 += sum[i] * sum[i];
    const dev = Math.sqrt(s2 / (b - a)); let best = a;
    for (let i = a; i < b; i++) if (sum[i] > sum[best]) best = i;
    const sure = sum[best] / dev, c1 = at(best), c2raw = sum[2 * best] !== undefined && 2 * best < n / 2 ? [-2, -1, 0, 1, 2].reduce((m, k) => Math.abs(sum[2 * best + k]) > Math.abs(m) ? sum[2 * best + k] : m, 0) : 0;
    if (sure < 18 || c1 < .06) return { found: false, sure: round(sure, 1) };
    const wet = clamp(c1, 0, .95), feedback = clamp((2 * c2raw + wet * wet) / (2 * wet), 0, .85);
    return { found: true, sure: round(sure, 1), time: round(best / rate, 4), level: round(wet), feedback: round(feedback, 2) };
  }

  /** How fast the sound dies when the player stops it. Readable only if there are such places. */
  function findTail(x, rate) {
    const hop = Math.round(rate * .01), env = [];
    let lp = 0; const k = 1 - Math.exp(-2 * Math.PI * 400 / rate); // drops the lowest notes, which ring longest
    for (let i = 0; i + hop <= x.length; i += hop) { let s = 0; for (let j = 0; j < hop; j++) { lp += k * (x[i + j] - lp); const h = x[i + j] - lp; s += h * h; } env.push(db(s / hop)); }
    // smoothed, so the unevenness of a reverb doesn't end the measurement too early
    const m = env.map((_, i) => { let q = 0, c = 0; for (let k = -3; k <= 3; k++) if (env[i + k] !== undefined) { q += 10 ** (env[i + k] / 10); c++; } return db(q / c); });
    const top = pct(sorted(m), .95), floor = pct(sorted(m), .01), times = [];
    for (let i = 4; i < m.length - 20; i++) {
      if (m[i] < top - 20 || m[i] < m[i - 1] || m[i] < m[i + 1]) continue;
      let e = i; while (e + 5 < m.length && m[e + 5] < m[e] - .1 && m[e] > floor + 6) e++;
      const from = i + 4, len = e - from; if (len < 12 || m[from] - m[e] < 14) continue;
      let sx = 0, sy = 0, sxx = 0, sxy = 0; for (let j = 0; j <= len; j++) { sx += j; sy += m[from + j]; sxx += j * j; sxy += j * m[from + j]; }
      const slope = ((len + 1) * sxy - sx * sy) / ((len + 1) * sxx - sx * sx); if (slope < 0) times.push(-60 / slope * .01);
      i = e;
    }
    const s = sorted(times);
    return { places: s.length, readable: s.length >= 4, seconds: s.length ? round(pct(s, .2), 2) : null };
  }

  function mono(input) {
    if (input.length && typeof input[0] === 'object') { const n = input[0].length, out = new Float32Array(n); for (const c of input) for (let i = 0; i < n; i++) out[i] += c[i] / input.length; return out; }
    return input;
  }

  /** samples: one channel, or an array of channels. */
  function analyse(samples, rate) {
    let x = mono(samples);
    if (rate > 60000) { const f = Math.round(rate / 48000), y = new Float32Array(Math.floor(x.length / f)); for (let i = 0; i < y.length; i++) { let s = 0; for (let k = 0; k < f; k++) s += x[i * f + k]; y[i] = s / f; } x = y; rate /= f; }
    let peak = 0, e = 0; for (let i = 0; i < x.length; i++) { const v = Math.abs(x[i]); if (v > peak) peak = v; e += v * v; }
    if (x.length < rate * 3) throw new Error('At least three seconds of guitar are needed.');
    if (peak < 1e-4) throw new Error('The recording is silent.');
    const y = new Float32Array(x.length); for (let i = 0; i < x.length; i++) y[i] = x[i] / peak; x = y;
    const n = 4096, hop = 2048, starts = [], level = [];
    for (let at = 0; at + n <= x.length; at += hop) { let s = 0; for (let i = 0; i < n; i++) s += x[at + i] ** 2; starts.push(at); level.push(db(s / n)); }
    const top = pct(sorted(level), .95); let active = starts.filter((_, i) => level[i] > top - 30);
    const playing = active.length * hop / rate;
    if (active.length > 1500) active = active.filter((_, i) => i % Math.ceil(active.length / 1500) === 0);
    const frames = active.map(at => power(x, at, n)), hz = rate / n, features = gainFeatures(x, active, frames, hz, n);
    return { klang: VERSION, seconds: round(x.length / rate, 1), playing: round(playing, 1), balance: spectrum(frames, hz).map(v => round(v, 2)),
      gain: round(gainOf(features)), features: features.map(v => round(v)), notes: notesOf(frames, hz), delay: findDelay(x, rate), tail: findTail(x, rate) };
  }

  // ---------------------------------------------------------------- from a sound to blocks
  /** Amps from clean to high gain. The names are the pedal's own; check() verifies them. */
  const AMPS = [
    { to: .2, amp: 'HD2_AmpUSDeluxeNrm', cab: 'HD2_Cab1x12USDeluxe', name: 'US Deluxe Nrm', about: 'clean', drive: [.25, .5] },
    { to: .4, amp: 'HD2_AmpEssexA30', cab: 'HD2_Cab1x12BlueBell', name: 'Essex A30', about: 'edge of breakup', drive: [.35, .65] },
    { to: .6, amp: 'HD2_AmpBritPlexiBrt', cab: 'HD2_Cab4x12Greenback25', name: 'Brit Plexi Brt', about: 'crunch', drive: [.4, .75] },
    { to: .8, amp: 'HD2_AmpBrit2204', cab: 'HD2_Cab4x12Greenback25', name: 'Brit 2204', about: 'high gain', drive: [.4, .75] },
    { to: 1.01, amp: 'HD2_AmpCaliRectifire', cab: 'HD2_Cab4x12UberV30', name: 'Cali Rectifire', about: 'very high gain', drive: [.35, .7] }
  ];
  const EQ = { '62p5Hz': 62.5, '125Hz': 125, '250Hz': 250, '500Hz': 500, '1kHz': 1000, '2kHz': 2000, '4kHz': 4000, '8kHz': 8000 };
  /** Balance to expect from an electric guitar through an amp and a cab, before the equaliser. */
  /*USUAL*/ const USUAL = [-13.2,-7.8,-1.4,2.8,8,10.6,13.8,14,11.4,9.8,7.6,3.4,2.8,2.3,1.3,-0.6,-2.3,-6,-11.4,-18.2,-26.8]; /*USUAL*/
  const block = (type, model, name, params, why) => ({ type, model, name, on: true, params, why });

  const cabName = m => m.replace('HD2_Cab', '').replace(/^(\d+x1\d)/, '$1 ').replace(/([a-z]{2})([A-Z0-9])/g, '$1 $2').replace('USDeluxe', 'US Deluxe').replace('Uber V 30', 'Uber V30') + ' cab';
  /** Turns a wanted change per third-octave into the equaliser's sliders. */
  function sliders(delta, strength) {
    const out = {};
    for (const [k, f] of Object.entries(EQ)) { let s = 0, w = 0; BANDS.forEach((b, i) => { const g = Math.exp(-((Math.log2(b / f) / .55) ** 2)); s += g * delta[i]; w += g; }); out[k] = w > .05 ? s / w * strength : 0; }
    const v = Object.values(out).sort((a, b) => a - b), m = (v[3] + v[4]) / 2;
    for (const k in out) out[k] = out[k] - m;
    return out;
  }
  const tidy = o => { for (const k in o) o[k] = round(clamp(o[k], -12, 12), 1); return o; };

  function propose(target, options = {}) {
    const g = target.gain, a = AMPS.find(v => g < v.to), i = AMPS.indexOf(a), from = i ? AMPS[i - 1].to : 0, t = clamp((g - from) / (Math.min(1, a.to) - from), 0, 1);
    const blocks = [], notes = [];
    blocks.push(block('amp', a.amp, a.name, { Drive: round(mix(a.drive[0], a.drive[1], t), 2), Bass: .5, Mid: .5, Treble: .5, Presence: .5 }, `The distortion sounds like ${a.about}.`));
    blocks.push(block('cab', a.cab, cabName(a.cab), {}, 'A usual cab for this amp, with its normal settings.'));
    blocks.push(block('eq', 'HD2_EQGraphic10Band', '10 Band Graphic', tidy(sliders(target.balance.map((v, k) => v - USUAL[k]), .5)), 'Moves the frequency balance half way towards the recording. Listening to the pedal does the rest.'));
    if (target.delay.found) {
      const d = target.delay;
      blocks.push(block('delay', 'HD2_DelaySimpleDelay', 'Simple Delay', { Time: d.time, TempoSync1: false, Feedback: d.feedback, Mix: round(d.level / (1 + d.level), 2) }, `An echo after ${Math.round(d.time * 1000)} ms.`));
    }
    if (target.tail.readable && target.tail.seconds > .45) {
      const s = target.tail.seconds;
      // Plate decay to seconds, as measured by jasonhamilton/helix-modeler (MIT)
      const pts = [[.1, .97], [.4, 1.63], [.55, 2.53], [.7, 5.1]]; let dec = .1; for (let k = 0; k < 3; k++) if (s > pts[k][1]) dec = mix(pts[k][0], pts[k + 1][0], clamp((s - pts[k][1]) / (pts[k + 1][1] - pts[k][1]), 0, 1));
      blocks.push(block('reverb', 'HD2_ReverbPlate', 'Plate', { Decay: round(dec, 2), Mix: .2 }, `The sound dies away in about ${s} s. How much reverb there is can't be measured, so set Mix by ear.`));
    } else notes.push(target.tail.readable ? 'It sounds dry, so there is no reverb.' : 'The guitar never stops long enough to hear a reverb. Add one by ear if it needs it.');
    if (target.playing < 8) notes.push('There is little playing to go by. 15 seconds or more gives a safer result.');
    return { klang: VERSION, name: options.name || 'Klang', round: 0, gain: g, blocks, notes };
  }
  function mix(a, b, t) { return a + (b - a) * t; }

  /** Distances between two recordings: balance in dB, gain on a scale from 0 to 1. same: 1 when the same notes are played. */
  function compare(target, heard) {
    const delta = target.balance.map((v, i) => v - heard.balance[i]);
    const same = target.notes && heard.notes ? round(target.notes.reduce((s, v, i) => s + v * heard.notes[i], 0), 2) : null;
    return { same, balance: round(Math.sqrt(delta.reduce((s, v) => s + v * v, 0) / delta.length), 2), gain: round(target.gain - heard.gain), delta: delta.map(v => round(v, 1)) };
  }

  const SAME = .75;
  /** heard: analyse() of yourself playing the same part through the recipe. */
  function refine(recipe, target, heard) {
    const r = JSON.parse(JSON.stringify(recipe)), c = compare(target, heard), find = t => r.blocks.find(b => b.type === t), notes = [];
    if (c.same !== null && c.same < SAME) { r.notes = ["That doesn't sound like the same part, so nothing was changed. Other notes change the balance more than the amp does. Play the same part as the recording, in the same place on the neck."]; r.refused = true; return r; }
    delete r.refused; r.round = (recipe.round || 0) + 1;
    const amp = find('amp'), eq = find('eq'), delay = find('delay');
    if (amp) {
      // how much the knob does is learnt from the last round
      const last = recipe.last; let per = 1.2;
      if (last && Math.abs(amp.params.Drive - last.drive) > .03 && Math.abs(heard.gain - last.gain) > .01) per = clamp((amp.params.Drive - last.drive) / (heard.gain - last.gain), .4, 3);
      r.last = { drive: amp.params.Drive, gain: heard.gain };
      const want = amp.params.Drive + (Math.abs(c.gain) > .03 ? c.gain * per * .8 : 0);
      const n = AMPS.findIndex(a => a.amp === amp.model), up = want > .95 && c.gain > .08, down = want < .08 && c.gain < -.08, to = AMPS[n + (up ? 1 : down ? -1 : 0)];
      if (n >= 0 && (up || down) && to) {
        Object.assign(amp, { model: to.amp, name: to.name, why: `${AMPS[n].name} ${up ? "couldn't distort enough" : 'distorted too much'}.` }); amp.params.Drive = up ? .45 : .65; delete r.last;
        const cab = find('cab'); if (cab) { cab.model = to.cab; cab.name = cabName(to.cab); }
        notes.push(`Changed the amp to ${to.name}.`);
      } else amp.params.Drive = round(clamp(want, .05, 1), 2);
    }
    if (eq) { const s = sliders(c.delta, .75); for (const k in s) s[k] += eq.params[k] || 0; eq.params = tidy(s); eq.why = `Round ${r.round}: corrected from what the pedal sounded like.`; }
    if (delay && target.delay.found) {
      if (heard.delay.found && Math.abs(heard.delay.time - target.delay.time) < .01) delay.params.Mix = round(clamp(delay.params.Mix * target.delay.level / Math.max(.02, heard.delay.level), .05, .6), 2);
      else notes.push('The echo could not be heard in your recording, so it was left alone.');
    }
    if (heard.playing < 8) notes.push('Play for at least 15 seconds next time.');
    r.notes = notes; r.error = { balance: c.balance, gain: c.gain };
    return r;
  }

  /**
   * catalog: { model: { params: { name: [min, max] } } }, for instance from HX Edit's own files.
   * Returns the recipe with only what exists, and a list of what was removed.
   */
  function check(recipe, catalog) {
    const r = JSON.parse(JSON.stringify(recipe)), removed = [];
    r.blocks = r.blocks.filter(b => {
      const m = catalog[b.model]; if (!m) { removed.push(b.model); return false; }
      for (const k in b.params) { const p = m.params && m.params[k]; if (m.params && !p) { removed.push(b.model + '.' + k); delete b.params[k]; } else if (p && typeof b.params[k] === 'number') b.params[k] = clamp(b.params[k], p[0], p[1]); }
      return true;
    });
    return { recipe: r, removed };
  }

  /**
   * template: a preset (.hlx, parsed) exported from the same pedal, which gives the file its layout,
   * firmware version, inputs and outputs. Settings that the recipe leaves out get HX Edit's defaults.
   */
  function toHlx(recipe, template) {
    const doc = JSON.parse(JSON.stringify(template)), data = doc.data || doc, tone = data.tone;
    if (!tone || !tone.dsp0) throw new Error('The template is not an HX Stomp preset.');
    for (const d of ['dsp0', 'dsp1']) for (const k of Object.keys(tone[d] || {})) if (/^(block|cab)\d/.test(k)) delete tone[d][k];
    for (const k of ['controller', 'footswitch', 'variax']) if (tone[k] && k !== 'variax') for (const d of ['dsp0', 'dsp1']) if (tone[k][d]) tone[k][d] = {};
    let n = 0, amp = null; const on = {};
    for (const b of recipe.blocks) {
      if (b.type === 'cab') { tone.dsp0.cab0 = Object.assign({ '@model': b.model, '@enabled': true }, b.params); if (amp) { amp['@cab'] = 'cab0'; amp['@type'] = 3; } continue; }
      const key = 'block' + n, o = Object.assign({ '@model': b.model, '@enabled': b.on, '@position': n, '@path': 0, '@stereo': false, '@no_snapshot_bypass': false, '@type': b.type === 'amp' ? 1 : b.type === 'reverb' || b.type === 'delay' ? 7 : 0 }, b.params);
      tone.dsp0[key] = o; on[key] = b.on; if (b.type === 'amp') amp = o; n++;
    }
    for (let i = 0; i < 8; i++) { const s = tone['snapshot' + i]; if (s) { s.blocks = { dsp0: Object.assign({}, on) }; if (s.controllers) s.controllers = {}; } }
    (data.meta = data.meta || {}).name = String(recipe.name).slice(0, 16);
    return doc;
  }

  return { VERSION, BANDS, AMPS, analyse, propose, refine, compare, check, toHlx, _: { spectrum, findDelay, findTail, set gain(g) { GAIN = g; } } };
});
