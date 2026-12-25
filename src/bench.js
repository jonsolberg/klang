/* Klang Bench: drives an amp pedal, plays a dry guitar through it and measures what comes back.
 * SPDX-License-Identifier: GPL-3.0-or-later
 * The TONEX One messages follow Builty/TonexOneController (Apache 2.0) and vit3k/tonex_controller. */
(function (root, make) { if (typeof module === 'object' && module.exports) module.exports = make(require('./klang.js')); else root.Bench = make(root.Klang); })(typeof self !== 'undefined' ? self : this, function (K) {
  'use strict';
  const RATE = 48000, sleep = ms => new Promise(r => setTimeout(r, ms)), clamp = (v, a, b) => Math.max(a, Math.min(b, v)), db = v => 20 * Math.log10(Math.max(v, 1e-9)), f1 = v => v.toFixed(1);
  const peak = x => { let p = 0; for (const v of x) { const a = Math.abs(v); if (a > p) p = a; } return p; }, rms = x => { let s = 0; for (const v of x) s += v * v; return Math.sqrt(s / (x.length || 1)); };

  // ---------------------------------------------------------------- TONEX One messages
  const Tonex = {
    P: { GATE: 1, COMP: 6, BASS: 11, MID: 13, TREBLE: 16, GAIN: 20, VOLUME: 21, PRESENCE: 34, DEPTH: 35, REVERB: 37, MOD: 64, DELAY: 95 }, COUNT: 109,
    crc(d) { let c = 0xFFFF; for (const b of d) { c ^= b; for (let i = 0; i < 8; i++) c = c & 1 ? c >> 1 ^ 0x8408 : c >> 1; } return ~c & 0xFFFF; },
    frame(d) { const c = Tonex.crc(d), o = [0x7E]; for (const b of [...d, c & 255, c >> 8]) if (b === 0x7E || b === 0x7D) o.push(0x7D, b ^ 0x20); else o.push(b); o.push(0x7E); return Uint8Array.from(o); },
    unframe(d) { const o = []; for (let i = 0; i < d.length; i++) o.push(d[i] === 0x7D ? d[++i] ^ 0x20 : d[i]); if (o.length < 3) throw new Error('short'); const c = o.pop() << 8 | o.pop(); if (c !== Tonex.crc(o)) throw new Error('checksum'); return Uint8Array.from(o); },
    value(d, at) { const b = d[at]; if (b === 0x81 || b === 0x82) return [d[at + 1] | d[at + 2] << 8, at + 3]; if (b === 0x80) return [d[at + 1], at + 2]; return [b, at + 1]; },
    parse(d) { if (d[0] !== 0xB9 || d[1] !== 0x03) throw new Error('header'); let at = 2, type, size; [type, at] = Tonex.value(d, at); [size, at] = Tonex.value(d, at); [, at] = Tonex.value(d, at); if (d.length - at !== size) throw new Error('length'); return { type, body: d.slice(at) }; },
    find(d, m) { for (let i = 0; i + m.length <= d.length; i++) if (m.every((v, k) => d[i + k] === v)) return i + m.length; return -1; },
    HELLO: [0xB9, 0x03, 0x00, 0x82, 0x04, 0x00, 0x80, 0x0B, 0x01, 0xB9, 0x02, 0x02, 0x0B],
    STATE: [0xB9, 0x03, 0x00, 0x82, 0x06, 0x00, 0x80, 0x0B, 0x03, 0xB9, 0x02, 0x81, 0x06, 0x03, 0x0B],
    details: n => [0xB9, 0x03, 0x81, 0x00, 0x03, 0x82, 0x06, 0x00, 0x80, 0x0B, 0x03, 0xB9, 0x04, 0x0B, 0x01, n, 0x00],
    param(i, v) { const f = new Uint8Array(new Float32Array([v]).buffer); return [0xB9, 0x03, 0x81, 0x09, 0x03, 0x82, 0x0A, 0x00, 0x80, 0x0B, 0x03, 0xB9, 0x04, 0x02, 0x00, i, 0x88, ...f]; },
    setState: b => [0xB9, 0x03, 0x81, 0x06, 0x03, 0x82, b.length & 255, b.length >> 8, 0x80, 0x0B, 0x03, ...b],
    preset(b) {
      const n = Tonex.find(b, [0xB9, 0x04, 0xB9, 0x02, 0xBC, 0x21]), p = Tonex.find(b, [0xBA, 0x03, 0xBA, 0x6D]), v = new DataView(b.buffer, b.byteOffset, b.length), params = [];
      let name = ''; if (n >= 0) for (let i = n; i < Math.min(n + 32, b.length) && b[i]; i++) name += String.fromCharCode(b[i]);
      if (p >= 0) for (let i = 0, at = p; i < Tonex.COUNT && b[at] === 0x88; i++, at += 5) params.push(v.getFloat32(at + 1, true));
      return { name: name.trim(), params };
    }
  };

  // ---------------------------------------------------------------- the pedals
  /** port: { send(bytes), onmessage } — a MIDI port, a serial port or a simulated pedal */
  function midi(port, channel) { return { cc: (n, v) => port.send(Uint8Array.of(0xB0 | channel, n, clamp(Math.round(v), 0, 127))), pc: n => port.send(Uint8Array.of(0xC0 | channel, n)) }; }
  const HX_CC = { Drive: 12, Bass: 13, Mid: 14, Treble: 15, Presence: 16 };
  class HX {
    constructor(port, o = {}) { this.port = port; this.first = o.first || 0; this.m = midi(port, o.channel || 0); this.controls = Object.keys(HX_CC); this.amps = K.AMPS.map(a => a.name); }
    async connect() { return 'USB MIDI is open.'; }
    async amp(i) { this.m.pc(this.first + i); await sleep(this.wait || 0); }
    async set(k, v) { this.m.cc(HX_CC[k], v * 127); }
    async restore() {}
    /** Five presets, one for each amp Klang uses. Input from USB 5/6, and the knobs on MIDI CC 12 to 16. */
    static presets(template, usb = true) {
      return K.AMPS.map((a, i) => {
        const doc = K.toHlx({ name: `Bench ${i + 1} ${a.name}`, blocks: K.propose({ gain: i ? (K.AMPS[i - 1].to + a.to) / 2 : a.to / 2, balance: K.BANDS.map(() => 0), delay: {}, tail: {}, playing: 20 }).blocks.filter(b => b.type === 'amp' || b.type === 'cab') }, template), tone = (doc.data || doc).tone, block = tone.dsp0.block0;
        for (const [k, cc] of Object.entries(HX_CC)) if (k in block) { block[k] = .5; ((tone.controller = tone.controller || {}).dsp0 = tone.controller.dsp0 || {}).block0 = Object.assign(tone.controller.dsp0.block0 || {}, { [k]: { '@controller': 8, '@cc': cc, '@min': 0, '@max': 1, '@snapshot_disable': false } }); }
        if (tone.dsp0.inputA) tone.dsp0.inputA['@input'] = usb ? 6 : 1;
        return { name: `Bench ${i + 1} ${a.name}.hlx`, doc };
      });
    }
  }
  const IR_CC = { Drive: 13, Bass: 14, Middle: 15, Treble: 16, Level: 12 };
  class Iridium {
    constructor(port, o = {}) { this.port = port; this.m = midi(port, o.channel || 0); this.controls = ['Drive', 'Bass', 'Middle', 'Treble']; this.amps = ['round', 'chime', 'punch']; }
    async connect() { const m = this.m; m.cc(102, 127); m.cc(21, 0); m.cc(17, 0); m.cc(IR_CC.Level, 64); return 'USB MIDI is open. The pedal is on, with the room off.'; }
    async amp(i) { this.m.cc(19, i + 1); this.m.cc(20, i * 3); await sleep(this.wait || 0); }
    async set(k, v) { this.m.cc(IR_CC[k], v * 127); }
    async restore() {}
  }
  const TX = { Gain: 'GAIN', Bass: 'BASS', Mid: 'MID', Treble: 'TREBLE', Presence: 'PRESENCE' };
  class TonexOne {
    constructor(port) { this.port = port; this.controls = Object.keys(TX); this.amps = Array.from({ length: 20 }, (_, i) => `Preset ${i + 1}`); this.buf = []; this.wants = []; this.backup = []; this.touched = new Map(); this.bad = 0; port.onmessage = d => this.feed(d); }
    feed(d) {
      for (const b of d) { if (b !== 0x7E) { this.buf.push(b); continue; } if (!this.buf.length) continue; const raw = this.buf; this.buf = [];
        try { const m = Tonex.parse(Tonex.unframe(raw)); if (m.type === 0x0306) this.state = m.body.slice(); this.wants = this.wants.filter(w => !(w.type === m.type && (w.ok(m.body), true))); } catch (e) { this.bad++; } }
    }
    ask(msg, type, ms = 2500) { return new Promise((ok, no) => { const w = { type, ok: b => { clearTimeout(t); ok(b); } }, t = setTimeout(() => { this.wants = this.wants.filter(q => q !== w); no(new Error('The pedal did not answer. Close the TONEX software and try again.')); }, ms); this.wants.push(w); this.port.send(Tonex.frame(msg)); }); }
    async connect() {
      await this.ask(Tonex.HELLO, 2); this.original = (await this.ask(Tonex.STATE, 0x0306)).slice();
      return `The pedal answered. Preset ${this.current() + 1} is selected.`;
    }
    current() { const s = this.state, n = s.length; return s[n - [18, 16, 14][s[n - 11]] || n - 18]; }
    async read(i) { return Tonex.preset(await this.ask(Tonex.details(i), 0x0304)); }
    /** Reads every preset. Nothing is changed before this copy exists. */
    async copy(progress) { for (let i = 0; i < 20; i++) { this.backup[i] = await this.read(i); if (this.backup[i].params.length !== Tonex.COUNT) { this.backup = []; throw new Error('Could not read the settings of preset ' + (i + 1) + ', so nothing was changed. The pedal may have another firmware than expected.'); } if (this.backup[i].name) this.amps[i] = this.backup[i].name; if (progress) progress(i + 1, 20); } return this.backup; }
    async param(i, v) { const a = this.at; if (a !== undefined && this.backup[a] && this.backup[a].params.length) { if (!this.touched.has(a)) this.touched.set(a, new Set()); this.touched.get(a).add(i); } await this.port.send(Tonex.frame(Tonex.param(i, v))); await sleep(this.gap || 0); }
    async select(i) { const s = this.state, n = s.length; s[n - [18, 16, 14][s[n - 11]]] = i; s[n - 12] = 0; await this.port.send(Tonex.frame(Tonex.setState(s))); await sleep(this.wait || 0); this.at = i; }
    async amp(i) { if (!this.backup.length) await this.copy(); await this.undo(); await this.select(i); for (const k of ['GATE', 'COMP', 'REVERB', 'MOD', 'DELAY']) await this.param(Tonex.P[k], 0); }
    async set(k, v) { await this.param(Tonex.P[TX[k]], v * 10); }
    /** Puts back every setting that was changed in the preset now selected. */
    async undo() { const a = this.at, t = this.touched.get(a); if (t) { const p = this.backup[a].params; for (const i of [...t]) if (p[i] !== undefined) { await this.port.send(Tonex.frame(Tonex.param(i, p[i]))); await sleep(this.gap || 0); } this.touched.delete(a); } }
    async restore() { await this.undo(); if (this.original) { this.state = this.original.slice(); await this.port.send(Tonex.frame(Tonex.setState(this.original))); await sleep(this.wait || 0); this.at = undefined; } }
  }

  // ---------------------------------------------------------------- simulated pedals, for trying the page without one
  function biquad(x, type, f, q, g = 0) {
    const A = 10 ** (g / 40), w = 2 * Math.PI * f / RATE, c = Math.cos(w), al = Math.sin(w) / (2 * q); let b0, b1, b2, a0, a1 = -2 * c, a2;
    if (type === 'lp') { b0 = b2 = (1 - c) / 2; b1 = 1 - c; a0 = 1 + al; a2 = 1 - al; } else if (type === 'hp') { b0 = b2 = (1 + c) / 2; b1 = -1 - c; a0 = 1 + al; a2 = 1 - al; } else { b0 = 1 + al * A; b1 = a1; b2 = 1 - al * A; a0 = 1 + al / A; a2 = 1 - al / A; }
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0; const y = new Float32Array(x.length); for (let i = 0; i < x.length; i++) { const v = (b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0; x2 = x1; x1 = x[i]; y2 = y1; y1 = v; y[i] = v; } return y;
  }
  class SimRig {
    constructor(id) { this.id = id; this.s = { amp: 0, drive: .5, bass: .5, mid: .5, treble: .5, presence: .5 }; this.latency = 1213; this.noise = 3e-5; }
    render(x, tail) {
      const s = this.s, a = s.amp, n = x.length + tail; let y = new Float32Array(n); y.set(x);
      y = biquad(y, 'hp', 70 + (a * 53) % 160, .7); y = biquad(y, 'pk', 600 + (a * 370) % 900, .7, 3 + (a * 2.7) % 6); const g = 10 ** ((s.drive * 40 + 4 + (a * 6.3) % 22) / 20), odd = a % 3;
      for (let i = 0; i < n; i++) { const v = y[i] * g; y[i] = odd === 1 && v < 0 ? Math.tanh(v * .6) / .75 : odd === 2 ? v / Math.sqrt(1 + v * v) : Math.tanh(v); }
      for (const [f, q, v] of [[110, .7, s.bass], [650, .7, s.mid], [2400, .8, s.treble], [4200, .9, s.presence]]) y = biquad(y, 'pk', f, q, (v - .5) * 20);
      y = biquad(y, 'pk', 400 + (a * 211) % 700, .8, -(a * 1.9) % 8); y = biquad(biquad(y, 'hp', 80, .8), 'lp', 4200 + (a * 700) % 2400, .8);
      const o = new Float32Array(n); for (let i = 0; i < n; i++) o[i] = (i >= this.latency ? y[i - this.latency] * .35 : 0) + this.noise * (Math.random() * 2 - 1); return o;
    }
  }
  /** Speaks the same language as the pedal: MIDI for the HX Stomp and the Iridium, framed messages for the TONEX One. */
  function simPort(id, rig) {
    const port = { onmessage: null, send: null }, s = rig.s;
    if (id === 'tonex') {
      const st = Uint8Array.from({ length: 160 }, (_, i) => i * 7 & 127), n = st.length; st[n - 18] = 0; st[n - 16] = 1; st[n - 14] = 2; st[n - 11] = 0; st[n - 12] = 0; let state = st, buf = [];
      const mem = rig.mem = Array.from({ length: 20 }, (_, i) => { const p = new Array(Tonex.COUNT).fill(0); p[Tonex.P.GAIN] = (i * 3) % 10; p[Tonex.P.BASS] = p[Tonex.P.MID] = p[Tonex.P.TREBLE] = p[Tonex.P.PRESENCE] = 5; p[Tonex.P.REVERB] = 1; return p; });
      const cur = () => state[n - [18, 16, 14][state[n - 11]]], sync = () => { const p = mem[cur()], P = Tonex.P; Object.assign(s, { amp: cur(), drive: p[P.GAIN] / 10, bass: p[P.BASS] / 10, mid: p[P.MID] / 10, treble: p[P.TREBLE] / 10, presence: p[P.PRESENCE] / 10 }); }; rig.state = () => state; sync();
      const reply = (type, body) => { const d = Tonex.frame([0xB9, 0x03, ...type, 0x82, body.length & 255, body.length >> 8, 0x80, 0x0B, ...body]), k = d.length >> 1; setTimeout(() => { port.onmessage(d.slice(0, k)); port.onmessage(d.slice(k)); }, 1); };
      port.send = async d => { for (const b of d) { if (b !== 0x7E) { buf.push(b); continue; } if (!buf.length) continue; const m = Tonex.unframe(buf); buf = [];
        if (m[2] === 0 && m[4] === 4) reply([0x02], [1, 2, 3, 0x7E, 0x7D]); else if (m[2] === 0) reply([0x81, 0x06, 0x03], state);
        else if (m[3] === 0) { const i = m[15], name = [...`Sim amp ${i + 1}`].map(c => c.charCodeAt(0)), b2 = [1, 2, 0xB9, 0x04, 0xB9, 0x02, 0xBC, 0x21, ...name, ...new Array(32 - name.length).fill(0), 5, 0xBA, 0x03, 0xBA, 0x6D]; for (const v of mem[i]) b2.push(0x88, ...new Uint8Array(new Float32Array([v]).buffer)); reply([0x81, 0x04, 0x03], b2); }
        else if (m[3] === 9) { mem[cur()][m[15]] = new DataView(m.buffer, m.byteOffset).getFloat32(17, true); sync(); } else if (m[3] === 6) { state = m.slice(11); sync(); } } };
    } else port.send = async d => { const [a, n, v] = d, k = (a & 0xF0) === 0xB0 ? n : -1; if ((a & 0xF0) === 0xC0) { s.amp = n; Object.assign(s, { drive: .5, bass: .5, mid: .5, treble: .5, presence: .5 }); }
      const map = id === 'hx' ? { 12: 'drive', 13: 'bass', 14: 'mid', 15: 'treble', 16: 'presence' } : { 13: 'drive', 14: 'bass', 15: 'mid', 16: 'treble' }; if (map[k]) s[map[k]] = v / 127; if (id === 'iridium' && k === 19) s.amp = v - 1; };
    return port;
  }
  function sim(id) { const rig = new SimRig(id), port = simPort(id, rig); return { rig, port, audio: { sim: true, async play(x, tail) { await sleep(5); return rig.render(x, tail); } } }; }

  // ---------------------------------------------------------------- measuring
  const DRIVERS = { hx: HX, iridium: Iridium, tonex: TonexOne };
  class Session {
    /** audio: { play(x, tail) -> what came back, from the moment playing started } */
    constructor(pedal, audio, clip, o = {}) { Object.assign(this, { pedal, audio, clip, level: o.level === undefined ? -12 : o.level, latency: null, floor: null, noise: null, stopped: false }); this.step = o.step || (() => {}); this.count = 0; }
    stop() { this.stopped = true; }
    check() { if (this.stopped) throw Object.assign(new Error('Stopped.'), { stopped: true }); }
    at(x) { const k = 10 ** (this.level / 20) / (peak(x) || 1); return Float32Array.from(x, v => v * k); }
    async record(x) { this.check(); const n = Math.round(RATE * .5), y = await this.audio.play(this.at(x), n + (this.latency || RATE * .5)); this.count++; this.check(); return y.slice(this.latency || 0, (this.latency || 0) + x.length); }
    async measure() { const y = await this.record(this.clip); if (rms(y) < 3e-4) throw new Error('Almost no sound came back.'); const a = K.analyse(y, RATE); a.level = db(rms(y)); return a; }
    dist(a, b) { let s = 0; for (let i = 0; i < a.balance.length; i++) s += (a.balance[i] - b.balance[i]) ** 2; return Math.sqrt(s / a.balance.length) + 8 * Math.abs(a.gain - b.gain); }
    async all(v) { for (const k of this.pedal.controls) await this.pedal.set(k, v[k] === undefined ? .5 : v[k]); await sleep(this.pedal.settle || 0); }

    async path() {
      const n = Math.round(RATE * .25), x = Float32Array.from({ length: n }, (_, i) => { const t = i / n; return Math.sin(2 * Math.PI * .25 * 300 * (2 ** (3 * t) - 1) / (3 * Math.LN2)) * Math.min(1, i / 48, (n - i) / 480); });
      this.latency = 0; let y; try { y = await this.audio.play(this.at(x), RATE); } finally { this.latency = null; } this.check();
      const p = peak(y); if (p < 1e-3) throw new Error('Nothing came back. Check the cable, the inputs and the volume.');
      let at = 0; while (at < y.length && Math.abs(y[at]) < p * .1) at++;
      const floor = rms(y.slice(0, Math.max(200, at - 480))); this.floor = db(floor); if (db(p) - this.floor < 15) throw new Error(`What came back is mostly noise (signal ${f1(db(p))}, noise ${f1(this.floor)} dB).`);
      this.latency = Math.max(0, at - 24); return { ok: p < .985, latency: at / RATE * 1000, peak: db(p), floor: this.floor, text: `Came back after ${Math.round(at / RATE * 1000)} ms at ${f1(db(p))} dB. Noise ${f1(this.floor)} dB.` + (p >= .985 ? ' Too loud: turn it down.' : '') };
    }
    async repeat() {
      const a = [await this.measure(), await this.measure(), await this.measure()], d = Math.max(this.dist(a[0], a[1]), this.dist(a[1], a[2]), this.dist(a[0], a[2])); this.noise = d;
      return { ok: d < .5, noise: d, text: `The same sound three times differs by ${d.toFixed(2)} dB.` + (d < .5 ? '' : ' It should be under 0.5. Turn off reverb, modulation and anything else that moves.') };
    }
    async response(tell) {
      const out = {}, limit = Math.max(.6, 3 * (this.noise || .1)); await this.all({}); let bad = 0;
      for (const k of this.pedal.controls) { const r = []; for (const v of [0, 1]) { await this.pedal.set(k, v); await sleep(this.pedal.settle || 0); r.push(await this.measure()); } await this.pedal.set(k, .5);
        const d = this.dist(r[0], r[1]), up = r[1].balance.map((v, i) => v - r[0].balance[i]), ok = d > limit; if (!ok) bad++; out[k] = { ok, change: d, curve: up, gain: r[1].gain - r[0].gain }; if (tell) tell(k, out[k]); }
      return { ok: !bad, controls: out, text: bad ? `${bad} of ${this.pedal.controls.length} controls made no difference.` : 'Every control changes the sound.' };
    }
    async tour(tell) {
      const list = []; for (let i = 0; i < this.pedal.amps.length; i++) { await this.pedal.amp(i); if (this.pedal.constructor !== TonexOne) await this.all({}); await sleep(this.pedal.settle || 0); let m = null, error = ''; try { m = await this.measure(); } catch (e) { if (e.stopped) throw e; error = e.message; } list.push({ name: this.pedal.amps[i], measure: m, error }); if (tell) tell(i, list[i]); }
      const good = list.filter(v => v.measure); let same = 0; for (let i = 1; i < good.length; i++) if (this.dist(good[i].measure, good[i - 1].measure) < Math.max(.3, 2 * (this.noise || .1))) same++;
      this.sounds = list; return { ok: good.length === list.length && same < Math.max(1, good.length / 3), list, text: `${good.length} of ${list.length} measured.` + (same ? ` ${same} sounded like the one before.` : ' They all sound different.') };
    }
    /** A hidden sound is recorded. Then the bench starts from the middle and must find it by listening. */
    async hidden(random = Math.random, tell) {
      const P = this.pedal, secret = { amp: Math.floor(random() * P.amps.length) }, tonex = P.constructor === TonexOne; for (const k of P.controls) secret[k] = .15 + .7 * random();
      await P.amp(secret.amp); await this.all(secret); const target = await this.measure(), mid = Object.fromEntries(P.controls.map(k => [k, .5])); let best = null, tries = [];
      for (let i = 0; i < P.amps.length; i++) { await P.amp(i); await this.all(mid); let d = 1e9; try { d = this.dist(target, await this.measure()); } catch (e) { if (e.stopped) throw e; } tries.push([d, i]); if (tell) tell(`Trying ${P.amps[i]}`); }
      tries.sort((a, b) => a[0] - b[0]); const start = tries[0][0];
      for (const [d0, amp] of tries.slice(0, tonex ? 3 : 2)) { await P.amp(amp); const v = Object.assign({}, mid); await this.all(v); let d = d0;
        for (const step of [.3, .18, .1]) for (const k of P.controls) { const c = v[k], pts = [[c, d]]; for (const q of [clamp(c - step, 0, 1), clamp(c + step, 0, 1)]) { if (q === c) continue; await P.set(k, q); await sleep(P.settle || 0); pts.push([q, this.dist(target, await this.measure())]); }
            pts.sort((a, b) => a[1] - b[1]); let to = pts[0]; if (pts.length === 3) { const [[a, A], [b, B], [e, E]] = pts.slice().sort((p, q) => p[0] - q[0]), den = (b - a) * (B - E) - (b - e) * (B - A), z = den ? b - .5 * ((b - a) ** 2 * (B - E) - (b - e) ** 2 * (B - A)) / den : to[0]; if (z > a && z < e && Math.abs(z - to[0]) > .02) { await P.set(k, z); await sleep(P.settle || 0); const Z = this.dist(target, await this.measure()); if (Z < to[1]) to = [z, Z]; } }
            v[k] = to[0]; d = to[1]; await P.set(k, v[k]); if (tell) tell(`${P.amps[amp]}: ${f1(d)} dB away`); }
        if (!best || d < best.d) best = { d, amp, v }; }
      const right = best.amp === secret.amp; return { ok: best.d < Math.max(1.5, start * .5), start, end: best.d, secret, found: best, text: `Started ${f1(start)} dB away and ended ${f1(best.d)} dB away. ` + (right ? 'Found the right one, ' : 'Chose another one, ') + `${P.amps[best.amp]}.` };
    }
    /** Random settings with recordings, to train a model. save(name, samples, info) */
    async collect(count, clips, save, tell, random = Math.random) {
      const P = this.pedal; let amp = -1; const t = Date.now();
      for (let i = 0; i < count; i++) { this.check(); if (i % 10 === 0) { amp = Math.floor(random() * P.amps.length); await P.amp(amp); } const v = {}; for (const k of P.controls) v[k] = Math.round(random() * 1000) / 1000; await this.all(v); const c = Math.floor(random() * clips.length), y = await this.record(clips[c].x);
        await save(`${String(i + 1).padStart(5, '0')}.wav`, y, { amp: P.amps[amp], settings: v, dry: clips[c].name, level: this.level, peak: Math.round(db(peak(y)) * 10) / 10 }); if (tell) tell(i + 1, count, (Date.now() - t) / (i + 1) * (count - i - 1)); }
    }
  }
  function wav(x, rate = RATE) { const b = new DataView(new ArrayBuffer(44 + x.length * 2)), s = (o, t) => [...t].forEach((c, i) => b.setUint8(o + i, c.charCodeAt(0))); s(0, 'RIFF'); b.setUint32(4, 36 + x.length * 2, true); s(8, 'WAVEfmt '); b.setUint32(16, 16, true); b.setUint16(20, 1, true); b.setUint16(22, 1, true); b.setUint32(24, rate, true); b.setUint32(28, rate * 2, true); b.setUint16(32, 2, true); b.setUint16(34, 16, true); s(36, 'data'); b.setUint32(40, x.length * 2, true); for (let i = 0; i < x.length; i++) b.setInt16(44 + i * 2, clamp(x[i], -1, 1) * 32767, true); return b.buffer; }
  return { RATE, HX, Iridium, TonexOne, Tonex, DRIVERS, Session, sim, wav, HX_CC };
});
