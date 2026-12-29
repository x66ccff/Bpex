// =============================================================================
//  Bpex — fully procedural Web Audio engine
// -----------------------------------------------------------------------------
//  * No audio files, no network. Every sound is synthesised from oscillators,
//    shared noise tables, filters and wave-shapers.
//  * One-shot sounds are described by small "synth recipes" (functions taking a
//    Syn helper). At init() every recipe is pre-rendered into several random
//    variants with OfflineAudioContext (fast + cheap playback, per-shot
//    variation). Until a recipe's buffers are ready the same recipe is played
//    live, so nothing is ever silent.
//  * Mix graph:
//      weapons/sfx/amb/music buses ─┐
//      reverb return (canyon IR) ───┴─> world ─> low-health lowpass ─> glue comp ─┐
//      ui bus (hit markers, menus, heartbeat) ─────────────────────────────┴─> master
//      master (volume) ─> limiter ─> soft clipper ─> destination
//  * Remote sounds: inverse distance attenuation + far fade, distance/rear
//    lowpass, yaw-relative stereo pan, speed-of-sound delay, wetter reverb.
//  * Per-category voice caps with quietest-voice stealing.
//
//  TUNING KNOBS (search for these names):
//    BUS_GAIN      – category loudness            REVERB_RETURN – reverb level
//    MASTER_*      – compressor / limiter          CAPS          – voice caps
//    DEFS          – recipe duration / variants / normalisation / pitch spread
//    RANGE         – audible distances per sound family
// =============================================================================

const TAU = Math.PI * 2;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

function rng(seed) { // mulberry32
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function hash(str) { let h = 2166136261; for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619); return h >>> 0; }

// ---------------------------------------------------------------- tuning ----
const BUS_GAIN = { weapons: 0.9, sfx: 0.8, ui: 0.7, amb: 0.5, music: 0.32 };
const REVERB_RETURN = 0.5;
const MASTER_GLUE = { threshold: -10, knee: 8, ratio: 2.5, attack: 0.004, release: 0.22, makeup: 1.2 };
const MASTER_LIMIT = { threshold: -2, knee: 0, ratio: 20, attack: 0.001, release: 0.09 };
const CAPS = { gunP: 6, gunR: 12, foley: 6, hit: 4, imp: 6, step: 8, stepP: 3, expl: 4, whiz: 3, mv: 4, sfx: 20, ui: 8, amb: 3, music: 10 };
const RANGE = { gun: 260, sg: 230, expl: 450, step: 35, imp: 50, bounce: 40, loot: 30, whiz: 40 };
const SOUND_SPEED = 340;

// ------------------------------------------------- shared DSP resources -----
// AudioBuffers are not bound to a context, so the noise tables are created once
// and shared by the live context and every OfflineAudioContext render.
let NOISE = null;
function ensureNoise(sr) {
  if (NOISE && NOISE.sr === sr) return NOISE;
  const len = Math.floor(sr * 2.5), F = Math.floor(sr * 0.05);
  const r = rng(1337);
  const mk = (gen) => {
    const x = new Float32Array(len + F);
    gen(x);
    const b = new AudioBuffer({ length: len, sampleRate: sr, numberOfChannels: 1 });
    const d = b.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = x[i];
    for (let i = 0; i < F; i++) { const w = i / F; d[i] = x[i] * w + x[len + i] * (1 - w); } // seamless loop
    return b;
  };
  const white = mk((x) => { for (let i = 0; i < x.length; i++) x[i] = r() * 2 - 1; });
  const pink = mk((x) => { // Paul Kellet's refined filter
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < x.length; i++) {
      const w = r() * 2 - 1;
      b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759; b2 = 0.969 * b2 + w * 0.153852;
      b3 = 0.8665 * b3 + w * 0.3104856; b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898;
      x[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11; b6 = w * 0.115926;
    }
  });
  const brown = mk((x) => { let l = 0; for (let i = 0; i < x.length; i++) { l = (l + 0.02 * (r() * 2 - 1)) / 1.02; x[i] = l * 3.5; } });
  NOISE = { sr, white, pink, brown };
  return NOISE;
}

const CURVES = new Map();
function driveCurve(k) { // normalised tanh saturation
  k = Math.round(k * 10) / 10;
  let c = CURVES.get(k);
  if (!c) {
    const n = 1024, t = Math.tanh(k);
    c = new Float32Array(n);
    for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 2 - 1; c[i] = Math.tanh(k * x) / t; }
    CURVES.set(k, c);
  }
  return c;
}
let CLIP = null;
function clipCurve() { // input is pre-scaled by 0.5: unity below 0.7, soft knee to a hard 0.98 ceiling
  if (CLIP) return CLIP;
  const n = 4096; CLIP = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const u = ((i / (n - 1)) * 2 - 1) * 2, a = Math.abs(u);
    const y = a < 0.7 ? a : 0.7 + 0.28 * Math.tanh((a - 0.7) / 0.28);
    CLIP[i] = Math.sign(u) * y;
  }
  return CLIP;
}

// Open rocky canyon impulse response: sparse early reflections, a distinct
// slap-back off the far wall (~0.31 s L / ~0.36 s R), a weaker second echo and
// a diffuse tail that darkens as it decays.
const IR_CACHE = new Map();
function canyonIR(sr) {
  if (IR_CACHE.has(sr)) return IR_CACHE.get(sr);
  const len = Math.floor(sr * 3.2);
  const buf = new AudioBuffer({ length: len, sampleRate: sr, numberOfChannels: 2 });
  const r = rng(77);
  const tap = (d, t, amp, smear) => {
    const i0 = Math.floor(t * sr), n = Math.max(2, Math.floor(smear * sr));
    let y = 0;
    for (let j = 0; j < n && i0 + j < len; j++) { y += 0.35 * (r() * 2 - 1 - y); d[i0 + j] += amp * Math.sin((Math.PI * j) / n) * y * 2.2; }
  };
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    let y = 0;
    for (let i = 0; i < len; i++) {
      const t = i / sr;
      const a = 0.07 + 0.5 * Math.exp(-t / 0.35);
      y += a * (r() * 2 - 1 - y);
      d[i] = y * Math.exp(-t / 0.6) * smooth(0, 0.09, t) * 0.32;
    }
    for (let k = 0; k < 16; k++) {
      const t = 0.004 + Math.pow(r(), 1.4) * 0.07;
      tap(d, t, (0.7 - t * 6) * (r() < 0.5 ? -1 : 1) * (0.5 + 0.5 * r()), 0.0015);
    }
    const s1 = ch ? 0.358 : 0.312;
    tap(d, s1, 0.42, 0.022); tap(d, s1 + 0.034, 0.2, 0.03);
    tap(d, s1 * 2 + 0.05 + ch * 0.03, 0.17, 0.045);
    tap(d, s1 * 3 + 0.12, 0.06, 0.07);
    for (let i = len - Math.floor(sr * 0.1); i < len; i++) d[i] *= (len - i) / (sr * 0.1);
  }
  IR_CACHE.set(sr, buf);
  return buf;
}

// Master chain shared by the live context and the offline self-test.
function buildMaster(c, dest) {
  const G = (v) => { const g = c.createGain(); g.gain.value = v; return g; };
  const master = G(0.8), world = G(1);
  const lowLP = c.createBiquadFilter();
  lowLP.type = 'lowpass'; lowLP.Q.value = 0.5; lowLP.frequency.value = Math.min(20000, c.sampleRate / 2 - 100);
  const glue = c.createDynamicsCompressor();
  for (const k of ['threshold', 'knee', 'ratio', 'attack', 'release']) glue[k].value = MASTER_GLUE[k];
  const lim = c.createDynamicsCompressor();
  for (const k of ['threshold', 'knee', 'ratio', 'attack', 'release']) lim[k].value = MASTER_LIMIT[k];
  const clip = c.createWaveShaper(); clip.curve = clipCurve(); clip.oversample = '2x';
  const buses = {};
  for (const k in BUS_GAIN) { buses[k] = G(BUS_GAIN[k]); buses[k].connect(k === 'ui' ? master : world); }
  const revIn = G(1), conv = c.createConvolver();
  conv.buffer = canyonIR(c.sampleRate);
  revIn.connect(conv).connect(G(REVERB_RETURN)).connect(world);
  // world sounds are glued together; the UI bus (hit markers!) bypasses the glue so
  // gunfire never pumps it down. Volume (master) sits before the final limiter.
  world.connect(lowLP).connect(glue).connect(G(MASTER_GLUE.makeup)).connect(master);
  master.connect(lim).connect(G(0.5)).connect(clip).connect(dest);
  return { buses, revIn, master, world, lowLP, glue, lim };
}

// --------------------------------------------------------- synth helper -----
// Works on any BaseAudioContext. All times passed to nz()/tone() are relative
// to the recipe start this.t.
class Syn {
  constructor(c, out, t, r, stereo) { this.c = c; this.out = out; this.t = t; this.r = r; this.stereo = stereo; }
  rr(a, b) { return a + (b - a) * this.r(); }
  G(v = 1) { const g = this.c.createGain(); g.gain.value = v; return g; }
  F(type, f, Q = 0.707, gain = 0) {
    const b = this.c.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = Q; if (gain) b.gain.value = gain; return b;
  }
  W(drive) { const w = this.c.createWaveShaper(); w.curve = driveCurve(drive); w.oversample = '2x'; return w; }
  P(p) { // stereo placement (pass-through gain when rendering mono)
    if (!this.stereo) return this.G(1);
    const s = this.c.createStereoPanner(); s.pan.value = p; return s;
  }
  path(...n) { for (let i = 0; i < n.length - 1; i++) n[i].connect(n[i + 1]); return n[0]; }
  grp(gain, drive) { const g = this.G(gain); g.connect(this.W(drive)).connect(this.out); return g; }
  pan(p) { const n = this.P(p); n.connect(this.out); return n; }
  env(param, T, a, peak, tau, hold) {
    param.setValueAtTime(0, T);
    param.linearRampToValueAtTime(peak, T + a);
    param.setTargetAtTime(0, T + a + hold, tau);
    return T + a + hold + tau * 7;
  }
  _fx(fx, T) {
    return fx.map((f) => {
      if (!Array.isArray(f)) return f;
      const [type, fr, Q = 0.707, gain = 0, f2 = 0, dur = 0.1] = f;
      const b = this.F(type, fr, Q, gain);
      if (f2) { b.frequency.setValueAtTime(fr, T); b.frequency.exponentialRampToValueAtTime(f2, T + dur); }
      return b;
    });
  }
  // enveloped noise burst. fx: [type, freq, Q, gainDb, sweepTo, sweepDur] or nodes
  nz({ kind = 'white', t = 0, a = 0.001, peak = 1, tau = 0.02, hold = 0, fx = [], to = this.out } = {}) {
    const T = this.t + t;
    const s = this.c.createBufferSource(); s.buffer = NOISE[kind]; s.loop = true;
    const g = this.G(0);
    const end = this.env(g.gain, T, a, peak, tau, hold);
    this.path(s, ...this._fx(fx, T), g, to);
    s.start(T, this.r() * 2); s.stop(end + 0.01);
    return end;
  }
  // enveloped oscillator with optional exponential pitch glide f -> f2
  tone({ type = 'sine', t = 0, f = 440, f2 = 0, glide = 0.05, a = 0.001, peak = 1, tau = 0.05, hold = 0, fx = [], to = this.out, detune = 0 } = {}) {
    const T = this.t + t;
    const o = this.c.createOscillator(); o.type = type;
    o.frequency.setValueAtTime(f, T);
    if (f2) o.frequency.exponentialRampToValueAtTime(f2, T + glide);
    if (detune) o.detune.value = detune;
    const g = this.G(0);
    const end = this.env(g.gain, T, a, peak, tau, hold);
    this.path(o, ...this._fx(fx, T), g, to);
    o.start(T); o.stop(end + 0.01);
    return end;
  }
}

// -------------------------------------------------------- recipe parts ------
function mech(s, t, amp, to = s.out, bright = 1) { // small metallic click
  s.nz({ t, a: 0.0003, peak: amp, tau: 0.0035, fx: [['bandpass', s.rr(2600, 4200) * bright, 5]], to });
  s.tone({ t, f: s.rr(3800, 4600) * bright, a: 0.0002, peak: amp * 0.3, tau: 0.012, to });
  s.tone({ t: t + 0.001, f: s.rr(6000, 7400) * bright, a: 0.0002, peak: amp * 0.2, tau: 0.008, to });
}
function grains(s, n, t0, spread, fLo, fHi, amp, to = s.out, tLo = 0.002, tHi = 0.007) { // granular crunch / debris
  for (let i = 0; i < n; i++) {
    const t = t0 + spread * Math.pow(s.r(), 1.6);
    s.nz({ t, a: 0.0004, peak: amp * s.rr(0.3, 1) * (1 - (0.6 * (t - t0)) / (spread + 1e-6)), tau: s.rr(tLo, tHi), fx: [['bandpass', s.rr(fLo, fHi), 2]], to });
  }
}
function whoosh(s, t, f1, f2, dur, peak, to = s.out, Q = 0.9, kind = 'pink') {
  s.nz({ kind, t, a: dur * 0.45, peak, tau: dur * 0.25, fx: [['bandpass', f1, Q, 0, f2, dur]], to });
}
function bell(s, t, f, peak, tau, to = s.out) {
  s.tone({ t, f, a: 0.001, peak, tau, hold: 0.005, to });
  s.tone({ t, f: f * 2.0, a: 0.001, peak: peak * 0.3, tau: tau * 0.6, to });
  s.tone({ t, f: f * 3.01, a: 0.0008, peak: peak * 0.18, tau: tau * 0.35, to });
  s.tone({ t, type: 'triangle', f: f * 0.5, a: 0.002, peak: peak * 0.25, tau: tau * 0.8, to });
}
function brass(s, t, f, dur, peak, to = s.out) { // filtered detuned saws with a "blat" filter envelope
  const T = s.t + t, lp = s.F('lowpass', 300, 1.5);
  lp.frequency.setValueAtTime(300, T); lp.frequency.linearRampToValueAtTime(2600, T + 0.08); lp.frequency.setTargetAtTime(900, T + 0.1, dur * 0.4);
  lp.connect(to);
  for (const d of [-8, 7]) s.tone({ t, type: 'sawtooth', f, a: 0.03, peak: peak * 0.5, tau: dur * 0.35, hold: dur * 0.4, to: lp, detune: d });
}
function shieldCrunch(s, peak = 0.6) {
  const crunch = s.path(s.W(6), s.F('highpass', 1800), s.out);
  s.nz({ a: 0.0003, peak, tau: 0.007, fx: [['bandpass', 5200, 1.8]], to: crunch });
  const base = s.rr(2850, 3000);
  for (const [m, p, tau] of [[1, 0.55, 0.045], [1.52, 0.38, 0.035], [2.31, 0.25, 0.028], [2.83, 0.16, 0.02]]) s.tone({ f: base * m, a: 0.0004, peak: p, tau });
  s.tone({ type: 'square', f: 1900, f2: 1500, glide: 0.02, a: 0.0004, peak: 0.12, tau: 0.012, fx: [['highpass', 1200]] });
}
function ding(s, f, peak = 0.75) {
  s.nz({ a: 0.0003, peak: 0.6, tau: 0.002, fx: [['highpass', 3000]] });
  s.tone({ f: f * 1.04, f2: f, glide: 0.012, a: 0.0005, peak, tau: 0.11, hold: 0.004 });
  s.tone({ f: f * 2, a: 0.0005, peak: peak * 0.3, tau: 0.06 });
  s.tone({ f: f * 2.76, a: 0.0005, peak: peak * 0.2, tau: 0.035 });
  s.tone({ f: f * 5.4, a: 0.0003, peak: peak * 0.1, tau: 0.015 });
}

// ------------------------------------------------------------- recipes ------
// --- weapons ---
function sAR(s) { // tight, snappy rifle: crack + body + sub thump + action + tail (~0.25 s perceived)
  const v = s.rr(0.94, 1.06), w = s.rr(0.94, 1.06);
  const bus = s.grp(0.7, 1.8);
  s.nz({ a: 0.0004, peak: 1, tau: 0.0045, fx: [['highpass', 1800 * v], ['peaking', 5200 * w, 1.4, 7]], to: bus });
  s.tone({ f: 3400 * v, f2: 1300, glide: 0.012, a: 0.0003, peak: 0.45, tau: 0.004, to: bus });
  const pl = s.P(-0.35), pr = s.P(0.35); pl.connect(bus); pr.connect(bus);
  s.nz({ t: 0.0006, a: 0.0012, peak: 0.85, tau: 0.02 * w, fx: [['bandpass', 900 * v, 1.0]], to: pl });
  s.nz({ t: 0.0006, a: 0.0012, peak: 0.85, tau: 0.019 * w, fx: [['bandpass', 1150 * v, 1.0]], to: pr });
  s.nz({ t: 0.0004, a: 0.0008, peak: 0.55, tau: 0.01, fx: [['bandpass', 2300 * w, 1.6]], to: bus });
  const sub = s.path(s.W(3.5), s.F('lowpass', 320, 0.9), bus);
  s.tone({ f: 140 * v, f2: 44, glide: 0.08, a: 0.0015, peak: 1.0, tau: 0.045, hold: 0.008, to: sub });
  s.tone({ type: 'triangle', f: 280 * v, f2: 90, glide: 0.035, a: 0.001, peak: 0.35, tau: 0.018, to: sub });
  mech(s, 0.026 * w, 0.16, bus); mech(s, 0.04 * w, 0.11, bus, 0.85);
  const tl = s.P(-0.75), tr = s.P(0.75); tl.connect(bus); tr.connect(bus);
  s.nz({ kind: 'pink', t: 0.003, a: 0.006, peak: 0.3, tau: 0.075, hold: 0.01, fx: [['lowpass', 1700 * v, 0.6]], to: tl });
  s.nz({ kind: 'pink', t: 0.003, a: 0.006, peak: 0.3, tau: 0.08, hold: 0.01, fx: [['lowpass', 1500 * v, 0.6]], to: tr });
  s.nz({ kind: 'brown', t: 0.002, a: 0.004, peak: 0.45, tau: 0.09, fx: [['lowpass', 380, 0.7]], to: bus });
}
function sSG(s) { // huge boom, heavy sub, long rolling tail
  const v = s.rr(0.94, 1.06), w = s.rr(0.94, 1.06);
  const bus = s.grp(0.65, 2.2);
  s.nz({ a: 0.0005, peak: 0.95, tau: 0.006, fx: [['highpass', 1400 * v], ['peaking', 4200 * w, 1, 6]], to: bus });
  s.tone({ f: 2600 * v, f2: 900, glide: 0.015, a: 0.0003, peak: 0.35, tau: 0.006, to: bus });
  const pl = s.P(-0.4), pr = s.P(0.4); pl.connect(bus); pr.connect(bus);
  s.nz({ t: 0.001, a: 0.002, peak: 1, tau: 0.05 * w, fx: [['bandpass', 620 * v, 0.9]], to: pl });
  s.nz({ t: 0.001, a: 0.002, peak: 1, tau: 0.046 * w, fx: [['bandpass', 820 * v, 0.9]], to: pr });
  s.nz({ t: 0.0008, a: 0.001, peak: 0.6, tau: 0.022, fx: [['bandpass', 1700 * w, 1.3]], to: bus });
  const boom = s.path(s.W(2.5), s.F('lowpass', 300, 0.8), bus);
  s.nz({ kind: 'brown', t: 0.001, a: 0.003, peak: 1.1, tau: 0.12, hold: 0.01, fx: [['lowpass', 260]], to: boom });
  const sub = s.path(s.W(4.5), s.F('lowpass', 260, 1), bus);
  s.tone({ f: 115 * v, f2: 32, glide: 0.22, a: 0.002, peak: 1.3, tau: 0.13, hold: 0.02, to: sub });
  s.tone({ type: 'triangle', f: 210 * v, f2: 60, glide: 0.08, a: 0.001, peak: 0.45, tau: 0.04, to: sub });
  const tl = s.P(-0.8), tr = s.P(0.8); tl.connect(bus); tr.connect(bus);
  s.nz({ kind: 'pink', t: 0.004, a: 0.01, peak: 0.35, tau: 0.22, hold: 0.02, fx: [['lowpass', 1000 * v, 0.6]], to: tl });
  s.nz({ kind: 'pink', t: 0.004, a: 0.01, peak: 0.35, tau: 0.24, hold: 0.02, fx: [['lowpass', 850 * v, 0.6]], to: tr });
  s.nz({ kind: 'brown', t: 0.01, a: 0.03, peak: 0.55, tau: 0.3, fx: [['lowpass', 180, 0.7]], to: bus });
}
function sARFar(s) { // distant rifle: soft pop, low thump, long rolling tail
  const v = s.rr(0.92, 1.08);
  const bus = s.grp(0.8, 1.6);
  s.nz({ a: 0.0008, peak: 0.6, tau: 0.006, fx: [['bandpass', 1900 * v, 0.9]], to: bus });
  s.nz({ t: 0.001, a: 0.002, peak: 0.9, tau: 0.03, fx: [['bandpass', 650 * v, 0.8]], to: bus });
  const sub = s.path(s.W(2.5), s.F('lowpass', 250), bus);
  s.tone({ f: 95 * v, f2: 40, glide: 0.1, a: 0.003, peak: 0.9, tau: 0.06, to: sub });
  s.nz({ kind: 'pink', t: 0.01, a: 0.02, peak: 0.45, tau: 0.15, hold: 0.03, fx: [['lowpass', 900 * v, 0.5]], to: bus });
  s.nz({ kind: 'brown', t: 0.02, a: 0.05, peak: 0.5, tau: 0.2, fx: [['lowpass', 300]], to: bus });
}
function sSGFar(s) {
  const v = s.rr(0.92, 1.08);
  const bus = s.grp(0.8, 1.8);
  s.nz({ a: 0.001, peak: 0.5, tau: 0.008, fx: [['bandpass', 1500 * v, 0.9]], to: bus });
  s.nz({ t: 0.001, a: 0.003, peak: 1, tau: 0.05, fx: [['bandpass', 480 * v, 0.8]], to: bus });
  const sub = s.path(s.W(3), s.F('lowpass', 220), bus);
  s.tone({ f: 80 * v, f2: 32, glide: 0.2, a: 0.004, peak: 1.1, tau: 0.12, to: sub });
  s.nz({ kind: 'pink', t: 0.01, a: 0.03, peak: 0.45, tau: 0.25, hold: 0.04, fx: [['lowpass', 700 * v, 0.5]], to: bus });
  s.nz({ kind: 'brown', t: 0.02, a: 0.06, peak: 0.6, tau: 0.3, fx: [['lowpass', 220]], to: bus });
}
function sDry(s) { mech(s, 0, 0.6, s.out, 0.8); s.tone({ f: 1800, a: 0.0005, peak: 0.15, tau: 0.01 }); mech(s, 0.035, 0.25, s.out, 0.7); }
function sSwap(s) {
  whoosh(s, 0, 700, 1600, 0.14, 0.25, s.out, 0.8);
  mech(s, 0.15, 0.35, s.out, 0.9); mech(s, 0.28, 0.4, s.out, 0.75);
  s.tone({ t: 0.29, f: 210, f2: 120, glide: 0.03, a: 0.001, peak: 0.5, tau: 0.025 });
}
function sInspect(s) {
  whoosh(s, 0, 600, 1400, 0.2, 0.2, s.out, 0.8); whoosh(s, 0.45, 900, 600, 0.25, 0.18, s.out, 0.8);
  for (const t of [0.22, 0.5, 0.55, 0.78]) mech(s, t, s.rr(0.12, 0.25), s.out, s.rr(0.7, 1));
  s.tone({ t: 0.8, f: 2300, a: 0.0005, peak: 0.08, tau: 0.08 });
}
function sMeleeMiss(s) { whoosh(s, 0, 400, 1900, 0.13, 0.55, s.out, 1.1); }
function sMeleeHit(s) {
  const p = s.path(s.W(3), s.F('lowpass', 700), s.out);
  s.tone({ f: 150, f2: 50, glide: 0.07, a: 0.0015, peak: 1, tau: 0.06, to: p });
  s.nz({ kind: 'brown', a: 0.002, peak: 0.7, tau: 0.04, fx: [['lowpass', 600]] });
  s.nz({ a: 0.0005, peak: 0.5, tau: 0.01, fx: [['bandpass', 1500, 1]] });
  grains(s, 4, 0.005, 0.04, 1500, 3000, 0.2);
}
function sRlOut(s) { // mag release + slide out
  mech(s, 0, 0.5, s.out, 1.1);
  s.nz({ t: 0.03, a: 0.04, peak: 0.25, tau: 0.04, hold: 0.04, fx: [['bandpass', 1800, 2, 0, 1200, 0.12]] });
  mech(s, 0.12, 0.15, s.out, 0.7);
  s.tone({ t: 0.14, f: 260, f2: 160, glide: 0.03, a: 0.001, peak: 0.2, tau: 0.02 });
}
function sRlIn(s) { // mag insert: scrape + firm click-clack
  s.nz({ a: 0.01, peak: 0.2, tau: 0.015, hold: 0.02, fx: [['bandpass', 1500, 2]] });
  s.tone({ t: 0.045, f: 320, f2: 150, glide: 0.02, a: 0.001, peak: 0.6, tau: 0.018 });
  mech(s, 0.045, 0.7, s.out, 0.9); mech(s, 0.068, 0.35, s.out, 1.1);
}
function sRlBolt(s) { // charging handle back + slam home
  mech(s, 0, 0.35, s.out, 1);
  s.nz({ t: 0.01, a: 0.02, peak: 0.25, tau: 0.03, hold: 0.04, fx: [['bandpass', 2200, 2.5, 0, 1500, 0.08]] });
  s.tone({ t: 0.12, f: 300, f2: 120, glide: 0.03, a: 0.001, peak: 0.7, tau: 0.025 });
  mech(s, 0.12, 0.8, s.out, 0.8);
  s.tone({ t: 0.122, f: 2200, a: 0.0005, peak: 0.12, tau: 0.06 });
}
function sRlShell(s) { // shotgun shell push
  s.nz({ a: 0.0006, peak: 0.4, tau: 0.01, fx: [['bandpass', 1500, 3]] });
  s.tone({ f: 250, f2: 160, glide: 0.02, a: 0.001, peak: 0.45, tau: 0.02 });
  s.tone({ t: 0.04, f: 3000, a: 0.0004, peak: 0.25, tau: 0.008 });
  mech(s, 0.04, 0.3, s.out, 0.8);
}
function sRlPump(s) { // pump back + forward
  for (const [t, f] of [[0, 160], [0.16, 200]]) {
    s.nz({ t, a: 0.012, peak: 0.25, tau: 0.02, fx: [['bandpass', 1200, 1.5]] });
    s.tone({ t: t + 0.02, f, f2: 90, glide: 0.03, a: 0.001, peak: 0.7, tau: 0.03 });
    mech(s, t + 0.02, 0.8, s.out, 0.7);
  }
}

// --- combat feedback ---
function sHitBody(s) {
  s.nz({ a: 0.0003, peak: 0.7, tau: 0.0025, fx: [['highpass', 2500], ['bandpass', 4200, 1.2]] });
  s.tone({ type: 'triangle', f: 1650, f2: 1150, glide: 0.03, a: 0.0006, peak: 0.7, tau: 0.022 });
  s.tone({ f: 240, f2: 130, glide: 0.03, a: 0.001, peak: 0.55, tau: 0.028 });
}
function sHitShield(s) { shieldCrunch(s); s.tone({ f: 260, f2: 160, glide: 0.02, a: 0.001, peak: 0.25, tau: 0.02 }); }
function sHitHead(s) { ding(s, s.rr(2280, 2380)); s.tone({ f: 260, f2: 140, glide: 0.03, a: 0.001, peak: 0.45, tau: 0.025 }); }
function sHitHeadShield(s) { shieldCrunch(s, 0.5); ding(s, s.rr(2780, 2880), 0.6); }
function sKill(s) {
  s.nz({ a: 0.0004, peak: 0.7, tau: 0.004, fx: [['highpass', 2000]] });
  const p = s.path(s.W(2.5), s.F('lowpass', 600), s.out);
  s.tone({ f: 170, f2: 48, glide: 0.1, a: 0.002, peak: 0.9, tau: 0.07, to: p });
  whoosh(s, 0, 500, 2600, 0.14, 0.22, s.out, 1.2);
  bell(s, 0, 1318.5, 0.42, 0.16); bell(s, 0.075, 1975.5, 0.5, 0.24);
  s.nz({ t: 0.075, a: 0.01, peak: 0.07, tau: 0.2, fx: [['highpass', 7000]] });
}
function sKnock(s) {
  const p = s.path(s.W(3), s.F('lowpass', 500), s.out);
  s.tone({ f: 130, f2: 40, glide: 0.12, a: 0.002, peak: 1, tau: 0.1, to: p });
  s.nz({ kind: 'brown', a: 0.002, peak: 0.6, tau: 0.06, fx: [['lowpass', 700]] });
  s.nz({ a: 0.0004, peak: 0.5, tau: 0.004, fx: [['bandpass', 2500, 1]] });
  s.tone({ type: 'sawtooth', t: 0.03, f: 900, f2: 420, glide: 0.28, a: 0.004, peak: 0.22, tau: 0.14, hold: 0.06, fx: [['lowpass', 2200, 1]] });
  bell(s, 0.03, 987.8, 0.3, 0.22);
}
function sShieldBreak(s) { // glassy shatter
  s.tone({ f: 320, f2: 70, glide: 0.08, a: 0.001, peak: 0.7, tau: 0.05, to: s.path(s.W(2), s.out) });
  s.nz({ a: 0.0005, peak: 0.8, tau: 0.05, hold: 0.01, fx: [['highpass', 2600], ['peaking', 6000, 1, 6]] });
  for (let i = 0; i < 26; i++) {
    const t = Math.pow(s.r(), 1.8) * 0.2;
    s.tone({ t, f: s.rr(2400, 9500), a: 0.0003, peak: s.rr(0.08, 0.28) * (1 - t * 2.5), tau: s.rr(0.015, 0.07), to: s.pan(s.rr(-0.8, 0.8)) });
  }
  s.tone({ type: 'triangle', t: 0.02, f: 1600, f2: 500, glide: 0.3, a: 0.003, peak: 0.22, tau: 0.12, hold: 0.08, fx: [['lowpass', 3000]] });
  s.nz({ t: 0.01, a: 0.004, peak: 0.25, tau: 0.18, fx: [['bandpass', 4000, 0.7]] });
}
function sShieldCrack(s) { // own shield broke: bigger, closer, with a power-down
  const p = s.path(s.W(3), s.F('lowpass', 500), s.out);
  s.tone({ f: 200, f2: 45, glide: 0.15, a: 0.002, peak: 1, tau: 0.09, to: p });
  s.nz({ a: 0.0004, peak: 1, tau: 0.07, hold: 0.01, fx: [['highpass', 2000], ['peaking', 5000, 1, 6]] });
  for (let i = 0; i < 36; i++) {
    const t = Math.pow(s.r(), 1.6) * 0.3;
    s.tone({ t, f: s.rr(1800, 9000), a: 0.0003, peak: s.rr(0.08, 0.3) * (1 - t * 2), tau: s.rr(0.02, 0.09), to: s.pan(s.rr(-1, 1)) });
  }
  s.tone({ type: 'sawtooth', t: 0.03, f: 900, f2: 160, glide: 0.5, a: 0.004, peak: 0.25, tau: 0.2, hold: 0.15, fx: [['lowpass', 1800, 3]] });
  s.nz({ kind: 'pink', t: 0.01, a: 0.01, peak: 0.3, tau: 0.25, fx: [['bandpass', 3500, 0.6]] });
}
function sHurtShield(s) {
  const zap = s.path(s.W(5), s.F('bandpass', 2200, 1.2), s.out);
  s.tone({ type: 'square', f: s.rr(70, 90), a: 0.001, peak: 0.8, tau: 0.05, hold: 0.02, to: zap });
  s.nz({ a: 0.0005, peak: 0.7, tau: 0.03, fx: [['bandpass', s.rr(3000, 4200), 2.5]] });
  s.tone({ type: 'sawtooth', f: 1400, f2: 600, glide: 0.08, a: 0.001, peak: 0.18, tau: 0.04, fx: [['lowpass', 3500]] });
}
function sHurtFlesh(s) {
  const p = s.path(s.W(2.5), s.F('lowpass', 500), s.out);
  s.tone({ f: s.rr(85, 100), f2: 45, glide: 0.08, a: 0.002, peak: 1, tau: 0.06, to: p });
  s.nz({ kind: 'brown', a: 0.002, peak: 0.7, tau: 0.05, fx: [['lowpass', 600]] });
  s.nz({ a: 0.0006, peak: 0.35, tau: 0.01, fx: [['bandpass', 1300, 1.2]] });
}
function sWhiz(s) { // supersonic crack + doppler whiz
  s.nz({ a: 0.0002, peak: 1, tau: 0.0018, fx: [['highpass', 2500]] });
  s.tone({ type: 'square', f: 1800, a: 0.0002, peak: 0.2, tau: 0.002, fx: [['highpass', 1500]] });
  s.nz({ t: 0.004, a: 0.03, peak: 0.55, tau: 0.05, hold: 0.02, fx: [['bandpass', s.rr(4500, 6000), 3.5, 0, 1100, 0.2]] });
  s.tone({ t: 0.004, f: s.rr(3200, 4000), f2: 1400, glide: 0.2, a: 0.03, peak: 0.1, tau: 0.05, hold: 0.02 });
}
function sImpSand(s) {
  s.nz({ kind: 'pink', a: 0.001, peak: 0.8, tau: 0.03, fx: [['lowpass', 1400]] });
  s.tone({ f: 150, f2: 70, glide: 0.03, a: 0.001, peak: 0.4, tau: 0.02 });
  grains(s, 9, 0.003, 0.07, 1800, 4500, 0.3);
}
function sImpMetal(s) {
  s.nz({ a: 0.0003, peak: 0.8, tau: 0.003, fx: [['highpass', 2000]] });
  const b = s.rr(1100, 1500);
  for (const [m, p, tau] of [[1, 0.4, 0.18], [2.37, 0.28, 0.12], [3.91, 0.18, 0.08], [5.6, 0.1, 0.05]]) s.tone({ f: b * m * s.rr(0.98, 1.02), a: 0.0004, peak: p, tau });
  s.nz({ a: 0.0005, peak: 0.3, tau: 0.02, fx: [['bandpass', 3200, 3]] });
}
function sImpConcrete(s) {
  s.nz({ a: 0.0003, peak: 1, tau: 0.005, fx: [['highpass', 1500]] });
  s.nz({ a: 0.0008, peak: 0.6, tau: 0.02, fx: [['bandpass', 1800, 1]] });
  grains(s, 6, 0.01, 0.12, 2000, 6000, 0.25);
}
function sImpRock(s) {
  s.nz({ a: 0.0003, peak: 0.9, tau: 0.006, fx: [['bandpass', 1300, 0.8]] });
  s.tone({ f: 200, f2: 90, glide: 0.04, a: 0.001, peak: 0.45, tau: 0.03 });
  grains(s, 9, 0.015, 0.2, 1200, 4000, 0.3);
}

// --- movement ---
function sFsSand(s) {
  s.tone({ f: s.rr(100, 125), f2: 55, glide: 0.04, a: 0.002, peak: 0.45, tau: 0.025 });
  s.nz({ kind: 'brown', a: 0.003, peak: 0.55, tau: 0.03, fx: [['lowpass', 380]] });
  grains(s, 16, 0, 0.08, 1400, 4200, 0.35, s.out, 0.002, 0.008);
  s.nz({ kind: 'pink', t: 0.005, a: 0.01, peak: 0.14, tau: 0.035, fx: [['highpass', 1800]] });
}
function sFsMetal(s) {
  s.tone({ f: s.rr(130, 150), f2: 70, glide: 0.04, a: 0.0015, peak: 0.6, tau: 0.03 });
  s.nz({ a: 0.0004, peak: 0.45, tau: 0.006, fx: [['bandpass', 2600, 3]] });
  const b = s.rr(360, 470);
  for (const [m, p, tau] of [[1, 0.26, 0.1], [2.71, 0.16, 0.07], [5.37, 0.08, 0.04], [7.9, 0.04, 0.025]]) s.tone({ t: 0.001, f: b * m, a: 0.0006, peak: p, tau });
}
function sFsConcrete(s) {
  s.tone({ f: s.rr(120, 140), f2: 70, glide: 0.03, a: 0.0015, peak: 0.5, tau: 0.02 });
  s.nz({ a: 0.0005, peak: 0.6, tau: 0.006, fx: [['bandpass', s.rr(1900, 2500), 1.2]] });
  s.nz({ t: 0.012, a: 0.002, peak: 0.12, tau: 0.015, fx: [['highpass', 4000]] });
}
function sJump(s) {
  whoosh(s, 0, 600, 1900, 0.12, 0.35, s.out, 0.8);
  s.nz({ a: 0.0006, peak: 0.3, tau: 0.008, fx: [['bandpass', 1800, 1]] });
  s.tone({ f: 110, f2: 60, glide: 0.03, a: 0.002, peak: 0.35, tau: 0.02 });
}
function sDJump(s) { // jet-pack style thruster puff
  const th = s.path(s.W(3), s.F('lowpass', 3000), s.out);
  s.nz({ a: 0.006, peak: 0.8, tau: 0.07, fx: [['bandpass', 700, 0.9, 0, 1800, 0.12]], to: th });
  s.tone({ f: 80, f2: 150, glide: 0.1, a: 0.01, peak: 0.45, tau: 0.06, to: th });
  s.nz({ t: 0.01, a: 0.01, peak: 0.2, tau: 0.09, fx: [['highpass', 4500]] });
}
function sLand(s) {
  const p = s.path(s.W(2.5), s.F('lowpass', 450), s.out);
  s.tone({ f: 95, f2: 38, glide: 0.07, a: 0.002, peak: 1, tau: 0.06, to: p });
  s.nz({ kind: 'brown', a: 0.002, peak: 0.8, tau: 0.05, fx: [['lowpass', 500]] });
  grains(s, 12, 0.003, 0.1, 1200, 3800, 0.3);
  s.nz({ kind: 'pink', t: 0.01, a: 0.02, peak: 0.15, tau: 0.08, fx: [['bandpass', 1500, 0.6]] });
}
function sSlideStart(s) {
  whoosh(s, 0, 500, 1500, 0.1, 0.35, s.out, 0.7);
  grains(s, 10, 0, 0.12, 1000, 3500, 0.25);
  s.tone({ f: 100, f2: 60, glide: 0.04, a: 0.002, peak: 0.35, tau: 0.03 });
}
function sJumpPad(s) {
  s.tone({ f: 110, f2: 520, glide: 0.25, a: 0.004, peak: 0.6, tau: 0.15, hold: 0.05, to: s.path(s.W(2), s.out) });
  s.tone({ type: 'sawtooth', f: 400, f2: 1700, glide: 0.3, a: 0.01, peak: 0.15, tau: 0.12, hold: 0.05, fx: [['bandpass', 1500, 2]] });
  s.nz({ kind: 'pink', a: 0.05, peak: 0.5, tau: 0.2, hold: 0.05, fx: [['bandpass', 400, 0.8, 0, 3000, 0.4]] });
  s.tone({ f: 70, f2: 40, glide: 0.1, a: 0.002, peak: 0.6, tau: 0.06 });
}
function sDash(s) {
  const th = s.path(s.W(2.5), s.out);
  s.nz({ a: 0.01, peak: 0.85, tau: 0.12, hold: 0.03, fx: [['bandpass', 650, 0.8, 0, 2200, 0.25]], to: th });
  s.tone({ f: 65, f2: 110, glide: 0.15, a: 0.01, peak: 0.4, tau: 0.08, to: th });
  s.nz({ t: 0.02, a: 0.02, peak: 0.18, tau: 0.12, fx: [['highpass', 5000]] });
}
function sDrop(s) { // leaving the drop ship: door clunk + air rush
  const p = s.path(s.W(2), s.F('lowpass', 600), s.out);
  s.tone({ f: 120, f2: 50, glide: 0.1, a: 0.002, peak: 0.8, tau: 0.08, to: p });
  mech(s, 0, 0.5, s.out, 0.6);
  s.tone({ f: 640, a: 0.001, peak: 0.12, tau: 0.15 }); s.tone({ f: 1730, a: 0.001, peak: 0.06, tau: 0.1 });
  s.nz({ kind: 'pink', t: 0.05, a: 0.4, peak: 0.7, tau: 0.35, hold: 0.1, fx: [['lowpass', 500, 0.7, 0, 3500, 0.6]] });
}
function sLanding(s) { // heavy touchdown after skydive
  const p = s.path(s.W(3), s.F('lowpass', 350), s.out);
  s.tone({ f: 75, f2: 30, glide: 0.12, a: 0.002, peak: 1.2, tau: 0.12, to: p });
  s.nz({ kind: 'brown', a: 0.002, peak: 1, tau: 0.1, fx: [['lowpass', 320]] });
  s.nz({ kind: 'pink', t: 0.01, a: 0.02, peak: 0.4, tau: 0.25, fx: [['lowpass', 2000]] });
  grains(s, 20, 0.005, 0.3, 1000, 4000, 0.3);
}

// --- items / world ---
function sGThrow(s) {
  mech(s, 0, 0.3); s.tone({ t: 0.06, f: 2700, a: 0.0005, peak: 0.18, tau: 0.05 }); s.tone({ t: 0.06, f: 4100, a: 0.0005, peak: 0.08, tau: 0.03 });
  whoosh(s, 0.1, 500, 1600, 0.16, 0.35, s.out, 0.9);
}
function sGBounce(s) {
  const b = s.rr(1600, 2100);
  for (const [m, p, tau] of [[1, 0.35, 0.05], [1.73, 0.25, 0.035], [2.6, 0.15, 0.025]]) s.tone({ f: b * m, a: 0.0004, peak: p, tau });
  s.tone({ f: 220, f2: 120, glide: 0.02, a: 0.001, peak: 0.4, tau: 0.015 });
  s.nz({ a: 0.0003, peak: 0.4, tau: 0.003, fx: [['highpass', 2500]] });
}
function sExplosion(s) { // crack + filtered boom + distorted sub + debris crackle + long tail
  const v = s.rr(0.92, 1.08);
  s.nz({ a: 0.0005, peak: 1, tau: 0.01, fx: [['highpass', 700]] });
  const boomF = s.F('lowpass', 3200);
  boomF.frequency.setValueAtTime(3200, s.t); boomF.frequency.setTargetAtTime(140, s.t + 0.01, 0.18);
  s.nz({ kind: 'brown', a: 0.004, peak: 1.3, tau: 0.35, hold: 0.03, to: s.path(s.W(3), boomF, s.out) });
  s.tone({ f: 78 * v, f2: 24, glide: 0.6, a: 0.003, peak: 1.4, tau: 0.35, hold: 0.05, to: s.path(s.W(4), s.F('lowpass', 200, 0.9), s.out) });
  s.nz({ kind: 'pink', t: 0.002, a: 0.004, peak: 0.8, tau: 0.12, fx: [['bandpass', 500 * v, 0.7]] });
  for (let i = 0; i < 55; i++) {
    const t = 0.05 + 1.6 * Math.pow(s.r(), 2);
    s.nz({ t, a: 0.0003, peak: s.rr(0.05, 0.3) * (1 - t / 1.8), tau: s.rr(0.002, 0.006), fx: [['bandpass', s.rr(1500, 6500), 1.5]], to: s.pan(s.rr(-0.7, 0.7)) });
  }
  s.nz({ kind: 'brown', t: 0.05, a: 0.12, peak: 0.55, tau: 0.8, hold: 0.1, fx: [['lowpass', 420]], to: s.pan(-0.6) });
  s.nz({ kind: 'brown', t: 0.05, a: 0.12, peak: 0.55, tau: 0.85, hold: 0.1, fx: [['lowpass', 380]], to: s.pan(0.6) });
  s.nz({ kind: 'pink', t: 0.02, a: 0.05, peak: 0.2, tau: 0.45, fx: [['lowpass', 1300]] });
}
function sHealDone(s) {
  [1046.5, 1318.5, 1568, 2093].forEach((f, i) => {
    s.tone({ t: i * 0.06, type: 'triangle', f, a: 0.003, peak: 0.32, tau: 0.16, hold: 0.02 });
    s.tone({ t: i * 0.06, f: f * 2, a: 0.002, peak: 0.08, tau: 0.08 });
  });
  s.nz({ t: 0.15, a: 0.05, peak: 0.06, tau: 0.25, fx: [['highpass', 6000]] });
}
function sHealCancel(s) {
  s.tone({ type: 'square', f: 700, f2: 520, glide: 0.06, a: 0.002, peak: 0.18, tau: 0.04, fx: [['lowpass', 2000]] });
  s.tone({ t: 0.09, type: 'square', f: 520, f2: 380, glide: 0.06, a: 0.002, peak: 0.18, tau: 0.05, fx: [['lowpass', 1600]] });
}
function sPickup(s) {
  mech(s, 0, 0.3); whoosh(s, 0, 900, 2400, 0.07, 0.15);
  s.tone({ t: 0.02, type: 'triangle', f: 1250, f2: 1650, glide: 0.04, a: 0.002, peak: 0.2, tau: 0.05 });
}
function sLoot(s) {
  s.tone({ f: 160, f2: 70, glide: 0.05, a: 0.002, peak: 0.7, tau: 0.05, to: s.path(s.W(2), s.F('lowpass', 700), s.out) });
  mech(s, 0, 0.4, s.out, 0.8); mech(s, 0.05, 0.3, s.out, 0.7);
  s.nz({ t: 0.06, a: 0.04, peak: 0.35, tau: 0.18, hold: 0.1, fx: [['bandpass', 5000, 1, 0, 2000, 0.4]] });
  [1760, 2637, 3520, 2217].forEach((f, i) => s.tone({ t: 0.25 + i * 0.07, f, a: 0.004, peak: 0.1, tau: 0.25 }));
}

// --- abilities ---
function sAb0(s) {
  const th = s.path(s.W(2.2), s.out);
  s.nz({ a: 0.04, peak: 0.9, tau: 0.15, hold: 0.05, fx: [['bandpass', 400, 0.8, 0, 2500, 0.2]], to: th });
  s.tone({ f: 60, f2: 130, glide: 0.2, a: 0.02, peak: 0.5, tau: 0.12, to: th });
  s.nz({ t: 0.02, a: 0.03, peak: 0.2, tau: 0.15, fx: [['highpass', 5000]] });
}
function sAb0U(s) {
  const th = s.path(s.W(2.5), s.out);
  s.nz({ a: 0.0005, peak: 0.7, tau: 0.01, fx: [['highpass', 1500]] });
  s.nz({ kind: 'brown', a: 0.05, peak: 1, tau: 0.5, hold: 0.2, fx: [['lowpass', 250]], to: th });
  s.nz({ a: 0.1, peak: 0.8, tau: 0.3, hold: 0.2, fx: [['bandpass', 300, 0.7, 0, 2800, 0.6]], to: th });
  s.tone({ type: 'sawtooth', f: 80, f2: 260, glide: 1.0, a: 0.2, peak: 0.25, tau: 0.3, hold: 0.6, fx: [['lowpass', 1200, 2]] });
  s.tone({ f: 50, f2: 35, glide: 0.4, a: 0.005, peak: 0.8, tau: 0.3, to: th });
}
function sonarPings(s, t0, n, f, gap, peak) {
  for (let k = 0; k < n; k++) {
    const t = t0 + k * gap, a = Math.pow(0.5, k);
    s.tone({ t, f, a: 0.002, peak: peak * a, tau: 0.14, hold: 0.01, fx: k ? [['lowpass', 4000 - k * 700]] : [] });
    s.tone({ t, f: f * 2, a: 0.002, peak: peak * 0.27 * a, tau: 0.07 });
  }
}
function sAb1(s) {
  sonarPings(s, 0, 4, 1420, 0.32, 0.55);
  s.tone({ f: 600, f2: 2200, glide: 0.45, a: 0.06, peak: 0.18, tau: 0.15, hold: 0.1 });
  s.nz({ a: 0.1, peak: 0.08, tau: 0.2, hold: 0.1, fx: [['bandpass', 1000, 2, 0, 4000, 0.5]] });
}
function sAb1U(s) {
  s.tone({ f: 60, f2: 38, glide: 0.6, a: 0.01, peak: 1, tau: 0.4, hold: 0.05, to: s.path(s.W(2), s.F('lowpass', 300), s.out) });
  whoosh(s, 0, 200, 1500, 0.5, 0.4, s.out, 0.7);
  sonarPings(s, 0.1, 5, 1100, 0.36, 0.5);
  s.tone({ type: 'triangle', f: 300, f2: 2400, glide: 1.2, a: 0.3, peak: 0.15, tau: 0.3, hold: 0.6 });
}
function sAb2(s) {
  [880, 1108.7, 1318.5, 1760].forEach((f, i) => {
    s.tone({ t: i * 0.035, f, a: 0.05, peak: 0.22, tau: 0.3, hold: 0.1 });
    s.tone({ t: i * 0.035, type: 'triangle', f: f * 0.5, a: 0.06, peak: 0.08, tau: 0.3, hold: 0.1 });
  });
  s.nz({ a: 0.15, peak: 0.08, tau: 0.4, fx: [['highpass', 6000]] });
  whoosh(s, 0, 400, 1600, 0.3, 0.2);
}
function sAb2U(s) {
  [440, 554.4, 659.3, 880, 1318.5].forEach((f, i) => {
    s.tone({ t: i * 0.05, f, a: 0.4, peak: 0.18, tau: 0.45, hold: 0.3 });
    s.tone({ t: i * 0.05, type: 'triangle', f: f * 1.003, a: 0.4, peak: 0.07, tau: 0.45, hold: 0.3 });
  });
  bell(s, 0.45, 1760, 0.3, 0.5);
  s.tone({ f: 110, f2: 55, glide: 0.5, a: 0.01, peak: 0.6, tau: 0.3, to: s.path(s.W(2), s.out) });
  s.nz({ a: 0.5, peak: 0.1, tau: 0.5, fx: [['highpass', 5000]] });
}

// --- ring / comms / ui ---
function sRingClose(s) {
  for (let i = 0; i < 6; i++) s.tone({ t: i * 0.2, type: 'square', f: i % 2 ? 880 : 660, a: 0.005, peak: 0.2, tau: 0.05, hold: 0.12, fx: [['lowpass', 1800]] });
  for (const f of [55, 55.4]) s.tone({ type: 'sawtooth', f, a: 0.6, peak: 0.3, tau: 0.5, hold: 0.4, fx: [['lowpass', 400, 2]] });
}
function sRingTick(s) {
  s.tone({ type: 'sawtooth', f: s.rr(110, 130), a: 0.001, peak: 0.7, tau: 0.04, hold: 0.02, to: s.path(s.W(4), s.F('bandpass', 2000, 2), s.out) });
  s.nz({ a: 0.0005, peak: 0.5, tau: 0.02, fx: [['highpass', 3000]] });
  s.tone({ f: 180, f2: 90, glide: 0.05, a: 0.002, peak: 0.4, tau: 0.04 });
}
function sPing0(s) { // go here
  s.tone({ type: 'triangle', f: 1200, a: 0.002, peak: 0.4, tau: 0.05, hold: 0.02 }); s.tone({ f: 2400, a: 0.002, peak: 0.08, tau: 0.04 });
  s.tone({ t: 0.08, type: 'triangle', f: 1600, a: 0.002, peak: 0.4, tau: 0.07, hold: 0.02 }); s.tone({ t: 0.08, f: 3200, a: 0.002, peak: 0.08, tau: 0.05 });
}
function sPing1(s) { // enemy!
  [0, 0.06, 0.12].forEach((t, i) => s.tone({ t, type: 'square', f: i === 2 ? 2400 : 1800, a: 0.001, peak: 0.22, tau: 0.03, hold: 0.02, fx: [['lowpass', 5000]] }));
  s.tone({ type: 'sawtooth', f: 300, f2: 200, glide: 0.15, a: 0.002, peak: 0.2, tau: 0.08, fx: [['lowpass', 1200]] });
}
function sPing2(s) { s.tone({ type: 'triangle', f: 1000, f2: 1350, glide: 0.05, a: 0.002, peak: 0.4, tau: 0.08, hold: 0.02 }); }
function sPing3(s) {
  s.tone({ type: 'triangle', f: 700, a: 0.002, peak: 0.4, tau: 0.05, hold: 0.03 });
  s.tone({ t: 0.1, type: 'triangle', f: 520, a: 0.002, peak: 0.4, tau: 0.07, hold: 0.03 });
}
function sRadio(s) {
  s.nz({ a: 0.002, peak: 0.45, tau: 0.02, hold: 0.06, fx: [['bandpass', 2000, 0.8], ['highpass', 500]] });
  s.tone({ type: 'square', f: 1500, a: 0.001, peak: 0.08, tau: 0.02, fx: [['lowpass', 3000]] });
  s.nz({ t: 0.09, a: 0.0003, peak: 0.4, tau: 0.003, fx: [['bandpass', 2500, 2]] });
}
function sUiHover(s) { s.tone({ f: 3200, a: 0.0005, peak: 0.25, tau: 0.007 }); s.nz({ a: 0.0002, peak: 0.15, tau: 0.001, fx: [['highpass', 5000]] }); }
function sUiClick(s) {
  s.nz({ a: 0.0003, peak: 0.5, tau: 0.003, fx: [['bandpass', 3000, 1.5]] });
  s.tone({ type: 'triangle', f: 900, f2: 600, glide: 0.03, a: 0.001, peak: 0.4, tau: 0.02 });
}
function sUiSelect(s) {
  s.tone({ type: 'triangle', f: 880, a: 0.002, peak: 0.35, tau: 0.05, hold: 0.02 });
  s.tone({ t: 0.07, type: 'triangle', f: 1320, a: 0.002, peak: 0.35, tau: 0.08, hold: 0.02 }); s.tone({ t: 0.07, f: 2640, a: 0.002, peak: 0.07, tau: 0.06 });
}
function sTick(s) {
  s.nz({ a: 0.0003, peak: 0.4, tau: 0.002, fx: [['highpass', 2000]] });
  s.tone({ f: 1500, a: 0.001, peak: 0.45, tau: 0.03, hold: 0.01 }); s.tone({ f: 3000, a: 0.001, peak: 0.1, tau: 0.015 });
}
function sMatchStart(s) {
  s.nz({ a: 0.0005, peak: 0.6, tau: 0.01, fx: [['highpass', 1200]] });
  s.tone({ f: 70, f2: 30, glide: 0.4, a: 0.003, peak: 1, tau: 0.3, to: s.path(s.W(3), s.F('lowpass', 250), s.out) });
  s.nz({ kind: 'brown', a: 0.004, peak: 0.8, tau: 0.3, fx: [['lowpass', 400]] });
  for (const f of [73.42, 110, 146.83, 220]) brass(s, 0.01, f, 1.6, 0.25);
  s.nz({ t: 0.05, a: 0.4, peak: 0.08, tau: 0.6, fx: [['highpass', 6000]] });
}
function sVictory(s) {
  const prog = [[0, [261.6, 329.6, 392]], [0.45, [349.2, 440, 523.3]], [0.9, [392, 493.9, 587.3]], [1.35, [523.3, 659.3, 784, 1046.5]]];
  prog.forEach(([t, ch], i) => ch.forEach((f) => brass(s, t, f, i === 3 ? 2.2 : 0.5, 0.2)));
  [1046.5, 1318.5, 1568, 2093, 2637].forEach((f, i) => bell(s, 1.35 + i * 0.08, f, 0.12, 0.5));
  s.tone({ f: 65, f2: 40, glide: 0.5, a: 0.005, peak: 0.6, tau: 0.4, t: 1.35, to: s.path(s.W(2), s.out) });
}
function sDefeat(s) {
  [[0, [220, 261.6, 329.6]], [0.7, [174.6, 207.7, 261.6]]].forEach(([t, ch], i) => ch.forEach((f) =>
    s.tone({ t, type: 'sawtooth', f, f2: i ? f * 0.97 : 0, glide: 1.5, a: 0.15, peak: 0.12, tau: i ? 0.8 : 0.3, hold: i ? 0.6 : 0.4, fx: [['lowpass', 900, 1]] })));
  s.tone({ f: 55, a: 0.3, peak: 0.4, tau: 0.8, hold: 0.8, fx: [['lowpass', 200]] });
}

// --- loops' one-shots / ambience / music ---
function sHeart(s) {
  const p = s.path(s.W(2), s.F('lowpass', 220), s.out);
  s.tone({ f: 62, f2: 42, glide: 0.06, a: 0.004, peak: 1, tau: 0.05, to: p });
  s.nz({ kind: 'brown', a: 0.004, peak: 0.4, tau: 0.04, fx: [['lowpass', 150]] });
  s.tone({ t: 0.16, f: 58, f2: 40, glide: 0.06, a: 0.004, peak: 0.7, tau: 0.05, to: p });
}
function sBird(s) {
  const n = 3 + Math.floor(s.r() * 3), base = s.rr(2500, 3200);
  let t = 0;
  for (let k = 0; k < n; k++) {
    s.tone({ t, f: base * s.rr(0.95, 1.05), f2: base * s.rr(1.2, 1.45), glide: 0.05, a: 0.006, peak: 0.3, tau: 0.02, hold: 0.025 });
    t += s.rr(0.08, 0.13);
  }
}
function sCreak(s) {
  s.tone({ type: 'sawtooth', f: s.rr(70, 110), f2: s.rr(60, 140), glide: 1, a: 0.25, peak: 0.4, tau: 0.25, hold: 0.4, fx: [['bandpass', s.rr(500, 800), 6], ['peaking', 1400, 4, 8]] });
}
function sKick(s) {
  s.tone({ f: 100, f2: 42, glide: 0.08, a: 0.002, peak: 1, tau: 0.09, to: s.path(s.W(1.8), s.out) });
  s.nz({ a: 0.0005, peak: 0.25, tau: 0.004, fx: [['bandpass', 2500, 1]] });
}
function sHat(s) { s.nz({ a: 0.0005, peak: 0.6, tau: 0.014, fx: [['highpass', 7000]] }); }
function sTom(s) {
  s.tone({ f: 150, f2: 92, glide: 0.1, a: 0.002, peak: 0.9, tau: 0.13 });
  s.nz({ kind: 'pink', a: 0.001, peak: 0.25, tau: 0.03, fx: [['bandpass', 400, 1]] });
}

// name: dur (s), n variants, recipe, ch (1|2), norm (peak after render), vr (playback-rate spread),
// rms (optional loudness target: max 50 ms RMS in dBFS; peak may then rise up to 2.0 — the
// master limiter/clipper handles it). Used for short transient-heavy sounds whose peak-
// normalisation would leave them too quiet (hit markers etc.).
const D = (dur, n, fn, o = {}) => ({ dur, n, fn, ch: o.ch || 1, norm: o.norm ?? 0.9, vr: o.vr ?? 0.03, rms: o.rms ?? null });
const DEFS = { // ordered by render priority
  ar: D(0.6, 6, sAR, { ch: 2, norm: 0.95, vr: 0.035 }),
  sg: D(1.8, 4, sSG, { ch: 2, norm: 0.95, vr: 0.03 }),
  hit_body: D(0.15, 2, sHitBody, { vr: 0.04, rms: -7 }),
  hit_shield: D(0.2, 2, sHitShield, { vr: 0.04, rms: -6.5 }),
  hit_head: D(0.5, 2, sHitHead, { vr: 0.02, rms: -7 }),
  hit_headShield: D(0.5, 2, sHitHeadShield, { vr: 0.02, rms: -7 }),
  kill: D(1.0, 2, sKill, { vr: 0.01, rms: -5.5 }),
  knock: D(1.0, 1, sKnock, { vr: 0.01, rms: -5.5 }),
  shield_break: D(1.0, 2, sShieldBreak, { ch: 2, rms: -8 }),
  fs_sand: D(0.25, 6, sFsSand, { vr: 0.06 }),
  fs_concrete: D(0.2, 4, sFsConcrete, { vr: 0.06 }),
  fs_metal: D(0.6, 4, sFsMetal, { vr: 0.05 }),
  ar_far: D(1.6, 4, sARFar, { vr: 0.06 }),
  sg_far: D(2.2, 3, sSGFar, { vr: 0.05 }),
  whiz: D(0.35, 3, sWhiz, { vr: 0.08, rms: -9 }),
  dry: D(0.15, 2, sDry, { rms: -10 }),
  rl_out: D(0.4, 2, sRlOut), rl_in: D(0.35, 2, sRlIn), rl_bolt: D(0.4, 2, sRlBolt),
  rl_shell: D(0.25, 3, sRlShell, { vr: 0.05 }), rl_pump: D(0.5, 2, sRlPump),
  imp_sand: D(0.25, 3, sImpSand, { vr: 0.08 }), imp_metal: D(1.0, 3, sImpMetal, { vr: 0.06 }),
  imp_concrete: D(0.3, 3, sImpConcrete, { vr: 0.08, rms: -11 }), imp_rock: D(0.35, 3, sImpRock, { vr: 0.08 }),
  hurt_shield: D(0.35, 2, sHurtShield, { vr: 0.05, rms: -9 }), hurt_flesh: D(0.35, 2, sHurtFlesh, { vr: 0.05 }),
  shield_crack: D(1.4, 1, sShieldCrack, { ch: 2 }),
  explosion: D(4.0, 2, sExplosion, { ch: 2, norm: 0.95, vr: 0.05 }),
  melee_miss: D(0.35, 2, sMeleeMiss, { vr: 0.08 }), melee_hit: D(0.4, 2, sMeleeHit, { vr: 0.06 }),
  swap: D(0.5, 1, sSwap), inspect: D(1.0, 1, sInspect, { vr: 0.01 }),
  jump: D(0.35, 2, sJump, { vr: 0.06 }), djump: D(0.6, 2, sDJump, { vr: 0.05 }), land: D(0.5, 3, sLand, { vr: 0.06 }),
  slide_start: D(0.4, 2, sSlideStart), jumppad: D(1.0, 1, sJumpPad), dash: D(0.8, 2, sDash),
  gthrow: D(0.45, 1, sGThrow), gbounce: D(0.35, 3, sGBounce, { vr: 0.08, rms: -10 }),
  heal_done: D(0.8, 1, sHealDone, { vr: 0 }), heal_cancel: D(0.3, 1, sHealCancel, { vr: 0 }),
  pickup: D(0.3, 2, sPickup), loot: D(1.4, 1, sLoot),
  ab0: D(0.8, 1, sAb0), ab0u: D(2.2, 1, sAb0U, { vr: 0 }), ab1: D(1.9, 1, sAb1, { vr: 0 }), ab1u: D(2.8, 1, sAb1U, { vr: 0 }),
  ab2: D(1.3, 1, sAb2, { vr: 0 }), ab2u: D(2.6, 1, sAb2U, { vr: 0 }),
  ring_close: D(2.6, 1, sRingClose, { vr: 0 }), ring_tick: D(0.3, 2, sRingTick, { rms: -9 }),
  ping0: D(0.5, 1, sPing0, { vr: 0 }), ping1: D(0.5, 1, sPing1, { vr: 0 }), ping2: D(0.4, 1, sPing2, { vr: 0 }), ping3: D(0.5, 1, sPing3, { vr: 0 }),
  radio: D(0.3, 1, sRadio, { vr: 0.02 }),
  ui_hover: D(0.06, 1, sUiHover, { vr: 0.02, rms: -12 }), ui_click: D(0.12, 1, sUiClick, { vr: 0.01, rms: -10 }), ui_select: D(0.4, 1, sUiSelect, { vr: 0 }),
  tick: D(0.2, 1, sTick, { vr: 0 }),
  match_start: D(3.0, 1, sMatchStart, { vr: 0 }), victory: D(4.6, 1, sVictory, { vr: 0 }), defeat: D(3.6, 1, sDefeat, { vr: 0 }),
  drop: D(2.0, 1, sDrop, { vr: 0.02 }), landing: D(1.2, 1, sLanding, { vr: 0.04 }),
  heart: D(0.5, 1, sHeart, { vr: 0.02 }),
  bird: D(0.8, 3, sBird, { vr: 0.05 }), creak: D(2.4, 2, sCreak, { vr: 0.08 }),
  m_kick: D(0.6, 1, sKick, { vr: 0.01 }), m_hat: D(0.12, 2, sHat, { vr: 0.04, rms: -12 }), m_tom: D(0.9, 1, sTom, { vr: 0.02 }),
};

async function renderDef(def, sr, seed) {
  const len = Math.ceil(def.dur * sr);
  const oc = new OfflineAudioContext(def.ch, len, sr);
  def.fn(new Syn(oc, oc.destination, 0, rng(seed), def.ch === 2));
  const buf = await oc.startRendering();
  let peak = 0, best = 0;
  const W = Math.max(1, Math.floor(sr * 0.05));
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const d = buf.getChannelData(c);
    let s = 0;
    for (let i = 0; i < len; i++) {
      const a = Math.abs(d[i]); if (a > peak) peak = a;
      s += d[i] * d[i]; if (i >= W) s -= d[i - W] * d[i - W];
      if (s > best) best = s;
    }
  }
  let k = peak > 1e-6 ? def.norm / peak : 1;
  if (def.rms != null && best > 1e-12) k = Math.min(Math.pow(10, def.rms / 20) / Math.sqrt(best / W), 2 / peak);
  const fade = Math.min(len, Math.floor(sr * 0.02));
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < len; i++) d[i] *= k;
    for (let i = 0; i < fade; i++) d[len - 1 - i] *= i / fade; // click-free end
  }
  return buf;
}

function loopSrc(c, kind) { const s = c.createBufferSource(); s.buffer = NOISE[kind]; s.loop = true; return s; }

// =================================================================== Audio ===
export class Audio {
  constructor() {
    this.ctx = null;
    this.enabled = true;
    this.volume = 0.8;
    this.L = { x: 0, y: 0, z: 0, yaw: 0 };
    this.bank = {};          // name -> AudioBuffer[]
    this.bankReady = false;
    this.ready = Promise.resolve(false);
    this.voices = {};        // cat -> [{end, prio, g, src}]
    this._lastVar = {};
    this.lv = { wind: 0, sky: 0, ship: 0, ring: 0, low: 0, music: 0 }; // continuous targets
    this.loops = {};
    this._tick = 0; this._hb = 0; this._amb = 8; this._shock = 0;
    this._gust = 0.3; this._gustT = 0.3; this._gustTimer = 0;
    this._mNext = 0; this._mStep = 0;
    this._heal = null; this._slide = null;
    this._lastHit = { t: -1, rank: -1 };
  }

  // ------------------------------------------------------------ lifecycle --
  /** Create/resume the AudioContext. Call from a user gesture. Idempotent. Returns a promise resolved when all buffers are rendered. */
  init() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended' && this.enabled) this.ctx.resume().catch(() => {});
      return this.ready;
    }
    const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!AC) return this.ready;
    try { this.ctx = new AC({ latencyHint: 'interactive' }); } catch (e) { this.ctx = null; return this.ready; }
    const c = this.ctx;
    ensureNoise(c.sampleRate);
    const m = buildMaster(c, c.destination);
    this.buses = m.buses; this.revIn = m.revIn; this.master = m.master; this.lowLP = m.lowLP;
    this.master.gain.value = this.enabled ? this.volume : 0;
    this._nyq = Math.min(20000, c.sampleRate / 2 - 100);
    if (c.state === 'suspended') c.resume().catch(() => {});
    this.ready = this._renderBank();
    return this.ready;
  }

  async _renderBank() {
    const sr = this.ctx.sampleRate, jobs = [], t0 = performance.now();
    for (const name in DEFS) for (let i = 0; i < DEFS[name].n; i++) jobs.push([name, i]);
    let k = 0;
    const worker = async () => {
      while (k < jobs.length) {
        const [name, i] = jobs[k++];
        try { (this.bank[name] ||= []).push(await renderDef(DEFS[name], sr, hash(name) + i * 7919)); }
        catch (e) { console.warn('[audio] render failed', name, e); }
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    this.bankReady = true;
    this.renderMs = Math.round(performance.now() - t0);
    return true;
  }

  _ok() { return !!(this.ctx && this.enabled && this.buses); }
  _now() { return this.ctx.currentTime; }
  _st(param, v, tau = 0.15) { param.setTargetAtTime(v, this.ctx.currentTime, tau); }

  setVolume(v) {
    this.volume = clamp(+v || 0, 0, 1);
    if (this.master) this._st(this.master.gain, this.enabled ? this.volume : 0, 0.03);
  }
  setEnabled(on) {
    this.enabled = !!on;
    if (!this.ctx) return;
    if (this.enabled && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    if (!this.enabled) { this._stopHeal(0.02); this._stopSlide(0.02); }
    this._st(this.master.gain, this.enabled ? this.volume : 0, 0.03);
  }
  setListener(x, y, z, yaw) { const L = this.L; L.x = +x || 0; L.y = +y || 0; L.z = +z || 0; L.yaw = +yaw || 0; }

  /** Stop transient loops and zero continuous layers (e.g. between matches). */
  reset() {
    for (const k in this.lv) this.lv[k] = 0;
    this._stopHeal(0.05); this._stopSlide(0.05); this._shock = 0;
  }
  /** Debug: active voices per category. */
  stats() {
    const o = { bankReady: this.bankReady, renderMs: this.renderMs, sounds: Object.keys(this.bank).length, state: this.ctx?.state };
    if (this.ctx) { const now = this._now(); for (const k in this.voices) o[k] = this.voices[k].filter((v) => v.end > now).length; }
    return o;
  }

  // ------------------------------------------------------------- spatial ---
  _spatial(pos, maxD, ref) {
    const L = this.L;
    const dx = pos.x - L.x, dy = (pos.y ?? L.y) - L.y, dz = pos.z - L.z;
    const d = Math.hypot(dx, dy, dz);
    if (!(d <= maxD)) return null;
    const h = Math.hypot(dx, dz) || 1e-6, sy = Math.sin(L.yaw), cy = Math.cos(L.yaw);
    const right = (dx * cy - dz * sy) / h;          // right  = ( cos yaw, 0, -sin yaw)
    const fwd = (-dx * sy - dz * cy) / h;           // forward= (-sin yaw, 0, -cos yaw)
    const pan = clamp(right, -1, 1) * clamp((h - 0.5) / 3, 0, 1) * 0.9;
    const g = (ref / (ref + Math.max(0, d - 1))) * (1 - smooth(maxD * 0.55, maxD, d));
    let lp = 20000 * Math.exp(-d / (maxD * 0.35));
    if (fwd < 0) lp *= 1 + 0.35 * fwd;              // head shadow for sounds behind
    return { d, g, pan, lp: clamp(lp, 350, 20000), delay: d / SOUND_SPEED, fwd };
  }

  // Voice limiting: steal the quietest voice if the new one is louder, else drop.
  _claim(cat, cap, prio) {
    const list = this.voices[cat] || (this.voices[cat] = []), now = this._now();
    for (let i = list.length - 1; i >= 0; i--) if (list[i].end < now) list.splice(i, 1);
    if (list.length < cap) return list;
    let mi = 0;
    for (let i = 1; i < list.length; i++) if (list[i].prio < list[mi].prio) mi = i;
    if (prio <= list[mi].prio * 1.05) return null;
    const v = list.splice(mi, 1)[0];
    v.g.gain.cancelScheduledValues(now); v.g.gain.setTargetAtTime(0, now, 0.008);
    try { v.src && v.src.stop(now + 0.05); } catch (e) { /* already stopped */ }
    return list;
  }

  /**
   * Core one-shot player.
   * o: { bus, cat, cap, gain, rate, when, pan, panTo, lp, wet, sp (from _spatial), prop (apply sound delay), vr }
   */
  _play(name, o = {}) {
    if (!this._ok()) return null;
    const def = DEFS[name];
    if (!def) return null;
    const c = this.ctx, sp = o.sp;
    let gain = o.gain ?? 1, pan = o.pan ?? 0, lp = o.lp ?? 0, when = o.when ?? 0, send = o.wet ?? 0;
    if (sp) {
      send *= gain * Math.sqrt(sp.g); // reverb falls off slower than dry => distant = wetter
      gain *= sp.g; pan = sp.pan; lp = lp ? Math.min(lp, sp.lp) : sp.lp;
      if (o.prop) when += sp.delay;
    } else send *= gain;
    if (gain < 0.002) return null;
    const cat = o.cat || o.bus || 'sfx';
    const list = this._claim(cat, o.cap ?? CAPS[cat] ?? 16, gain);
    if (!list) return null;

    const t = c.currentTime + Math.max(0, when);
    const g = c.createGain(); g.gain.value = gain;
    const nodes = [g];
    let head = g;
    if (lp && lp < 19000) { const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = lp; f.Q.value = 0.6; f.connect(head); head = f; nodes.push(f); }
    let tail = g;
    if (pan || o.panTo !== undefined) {
      const p = c.createStereoPanner(); p.pan.value = clamp(pan, -1, 1);
      if (o.panTo !== undefined) { p.pan.setValueAtTime(clamp(pan, -1, 1), t); p.pan.linearRampToValueAtTime(clamp(o.panTo, -1, 1), t + (o.panDur || 0.2)); }
      g.connect(p); tail = p; nodes.push(p);
    }
    tail.connect(this.buses[o.bus || 'sfx']);
    if (send > 0.001) { const sg = c.createGain(); sg.gain.value = send / Math.max(gain, 1e-4); tail.connect(sg).connect(this.revIn); nodes.push(sg); }

    const bufs = this.bank[name];
    let src = null, dur;
    if (bufs && bufs.length) {
      let i = (Math.random() * bufs.length) | 0;
      if (bufs.length > 1 && i === this._lastVar[name]) i = (i + 1) % bufs.length;
      this._lastVar[name] = i;
      src = c.createBufferSource(); src.buffer = bufs[i];
      const vr = o.vr ?? def.vr, rate = (o.rate ?? 1) * (1 + (Math.random() * 2 - 1) * vr);
      src.playbackRate.value = rate;
      src.connect(head); src.start(t);
      dur = bufs[i].duration / rate;
      src.onended = () => { for (const n of nodes) n.disconnect(); src.disconnect(); };
    } else { // live fallback until the offline render of this recipe is done
      const out = c.createGain(); out.connect(head);
      def.fn(new Syn(c, out, t, Math.random, def.ch === 2));
      out.gain.setValueAtTime(1, t + def.dur - 0.02); out.gain.linearRampToValueAtTime(0, t + def.dur);
      dur = def.dur; nodes.push(out);
      setTimeout(() => { for (const n of nodes) n.disconnect(); }, (t - c.currentTime + dur) * 1000 + 300);
    }
    const v = { end: t + dur, prio: gain, g, src };
    list.push(v);
    return v;
  }

  // ------------------------------------------------------------- weapons ---
  gunshot(kind = 'ar', pos = null) {
    if (!this._ok()) return;
    const sg = kind === 'sg';
    if (!pos) {
      this._play(sg ? 'sg' : 'ar', { bus: 'weapons', cat: 'gunP', gain: sg ? 1 : 0.85, wet: sg ? 0.3 : 0.22 });
      if (sg) this._play('rl_pump', { bus: 'weapons', cat: 'foley', gain: 0.45, when: 0.36, wet: 0.05 });
      return;
    }
    const sp = this._spatial(pos, sg ? RANGE.sg : RANGE.gun, 14);
    if (!sp) return;
    const near = sp.d < 45;
    this._play(near ? (sg ? 'sg' : 'ar') : (sg ? 'sg_far' : 'ar_far'), {
      bus: 'weapons', cat: 'gunR', sp, prop: true, gain: (sg ? 1 : 0.85) * 0.9, wet: near ? 0.3 : 0.55, vr: 0.05,
    });
  }
  dryFire() { this._play('dry', { bus: 'weapons', cat: 'foley', gain: 0.6 }); }
  swap() { this._play('swap', { bus: 'weapons', cat: 'foley', gain: 0.55 }); }
  inspect() { this._play('inspect', { bus: 'weapons', cat: 'foley', gain: 0.5 }); }
  melee(hit = false) {
    this._play('melee_miss', { bus: 'sfx', cat: 'foley', gain: 0.6 });
    if (hit) this._play('melee_hit', { bus: 'sfx', cat: 'foley', gain: 0.9, when: 0.06, wet: 0.1 });
  }
  reload(kind = 'ar', phase = 'in') {
    const name = { out: 'rl_out', in: 'rl_in', bolt: 'rl_bolt', shell: 'rl_shell', pump: 'rl_pump' }[phase];
    if (!name) return;
    const heavy = kind === 'sg' && (phase === 'out' || phase === 'in');
    this._play(name, { bus: 'weapons', cat: 'foley', gain: 0.6, rate: heavy ? 0.88 : 1, wet: 0.03 });
  }

  // ------------------------------------------------------ combat feedback --
  hit(type = 'body') {
    if (!this._ok()) return;
    const rank = { body: 0, shield: 1, headShield: 2, head: 3 }[type] ?? 0;
    const now = this._now();
    if (now - this._lastHit.t < 0.035 && rank <= this._lastHit.rank) return; // merge shotgun pellets
    this._lastHit = { t: now, rank };
    const name = ['hit_body', 'hit_shield', 'hit_headShield', 'hit_head'][rank];
    this._play(name, { bus: 'ui', cat: 'hit', gain: [0.8, 0.85, 0.95, 0.95][rank] });
  }
  shieldBreak() { this._play('shield_break', { bus: 'ui', cat: 'hit', gain: 0.85, cap: 6 }); }
  kill() { this._play('kill', { bus: 'ui', cat: 'ui', gain: 0.9 }); }
  knock() { this._play('knock', { bus: 'ui', cat: 'ui', gain: 0.85 }); }
  playerHurt(shield = false) { this._play(shield ? 'hurt_shield' : 'hurt_flesh', { bus: 'sfx', cat: 'mv', gain: 0.55 }); }
  shieldCrackSelf() {
    if (!this._play('shield_crack', { bus: 'sfx', cat: 'sfx', gain: 0.95, wet: 0.08 })) return;
    this._shock = Math.max(this._shock, 0.35);
  }
  bulletWhiz(pos) {
    if (!this._ok()) return;
    const sp = pos ? this._spatial(pos, RANGE.whiz, 6) : null;
    const pan = sp ? sp.pan : (Math.random() * 2 - 1) * 0.6;
    this._play('whiz', { bus: 'sfx', cat: 'whiz', gain: 0.7, pan, panTo: -pan * 0.4, panDur: 0.18 });
  }
  impact(pos, surface = 'sand') {
    if (!this._ok() || !pos) return;
    const sp = this._spatial(pos, RANGE.imp, 3);
    if (!sp) return;
    const name = { sand: 'imp_sand', metal: 'imp_metal', concrete: 'imp_concrete', rock: 'imp_rock' }[surface] || 'imp_sand';
    this._play(name, { bus: 'sfx', cat: 'imp', sp, gain: 0.45, wet: 0.15 });
  }

  // ------------------------------------------------------------ movement ---
  footstep(surface = 'sand', intensity = 0.6, pos = null) {
    if (!this._ok()) return;
    const i = clamp(intensity, 0, 1);
    const name = { sand: 'fs_sand', metal: 'fs_metal', concrete: 'fs_concrete' }[surface] || 'fs_sand';
    if (!pos) {
      this._play(name, { bus: 'sfx', cat: 'stepP', gain: 0.18 + 0.42 * i, lp: 2500 + 16000 * i, rate: 0.95 + 0.08 * i });
      return;
    }
    const sp = this._spatial(pos, RANGE.step, 3);
    if (sp) this._play(name, { bus: 'sfx', cat: 'step', sp, gain: (0.35 + 0.65 * i) * 0.9, rate: 0.95 + 0.08 * i, wet: 0.05 });
  }
  jump() { this._play('jump', { bus: 'sfx', cat: 'mv', gain: 0.5 }); }
  doubleJump() { this._play('djump', { bus: 'sfx', cat: 'mv', gain: 0.6, wet: 0.08 }); }
  land(hardness = 0.5) {
    const h = clamp(hardness, 0, 1);
    this._play('land', { bus: 'sfx', cat: 'mv', gain: 0.3 + 0.6 * h, lp: 1500 + 18000 * h, rate: 1.05 - 0.12 * h });
  }
  slide(start = true) {
    if (!this._ok()) return;
    if (!start) { this._stopSlide(0.12); return; }
    this._play('slide_start', { bus: 'sfx', cat: 'mv', gain: 0.55 });
    this._stopSlide(0.02);
    const c = this.ctx, now = c.currentTime;
    const out = c.createGain(); out.gain.value = 0; out.connect(this.buses.sfx);
    out.gain.setTargetAtTime(0.32, now, 0.04);
    const a = loopSrc(c, 'brown'), b = loopSrc(c, 'pink');
    const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 800; bp.Q.value = 0.6;
    bp.frequency.setTargetAtTime(500, now + 0.1, 0.4); // slows down -> darker
    const judder = c.createGain(); judder.gain.value = 0.75;
    const lfo = c.createOscillator(); lfo.type = 'triangle'; lfo.frequency.value = 11;
    const lg = c.createGain(); lg.gain.value = 0.25; lfo.connect(lg).connect(judder.gain);
    const bg = c.createGain(); bg.gain.value = 0.5;
    a.connect(bp); b.connect(bg).connect(bp); bp.connect(judder).connect(out);
    a.start(now, Math.random() * 2); b.start(now, Math.random() * 2); lfo.start(now);
    this._slide = { out, srcs: [a, b, lfo], end: now + 1.6 }; // auto-stop safety
  }
  _stopSlide(fade = 0.1) { const s = this._slide; if (!s) return; this._slide = null; this._fadeKill(s, fade); }
  _fadeKill(h, fade) {
    const now = this.ctx.currentTime;
    h.out.gain.cancelScheduledValues(now); h.out.gain.setTargetAtTime(0, now, fade);
    for (const x of h.srcs) { try { x.stop(now + fade * 6 + 0.02); } catch (e) { /* noop */ } }
    setTimeout(() => h.out.disconnect(), fade * 6000 + 200);
  }
  jumpPad() { this._play('jumppad', { bus: 'sfx', cat: 'mv', gain: 0.75, wet: 0.15 }); }
  dash() { this._play('dash', { bus: 'sfx', cat: 'mv', gain: 0.7, wet: 0.1 }); }

  // ------------------------------------------------------- items / world ---
  grenadeThrow() { this._play('gthrow', { bus: 'sfx', cat: 'foley', gain: 0.6 }); }
  grenadeBounce(pos) {
    if (!this._ok()) return;
    const sp = pos ? this._spatial(pos, RANGE.bounce, 4) : null;
    if (pos && !sp) return;
    this._play('gbounce', { bus: 'sfx', cat: 'imp', sp, gain: 0.5, wet: 0.1 });
  }
  explosion(pos) {
    if (!this._ok()) return;
    const sp = pos ? this._spatial(pos, RANGE.expl, 25) : null;
    if (pos && !sp) return;
    const near = !sp || sp.d < 18;
    if (!this._play('explosion', { bus: 'sfx', cat: 'expl', sp, prop: true, gain: 1, wet: 0.5 })) return;
    if (near) { // ear ringing + brief muffle when very close
      const k = sp ? 1 - sp.d / 18 : 1;
      this._shock = Math.max(this._shock, 0.6 * k + 0.2);
      const c = this.ctx, s = new Syn(c, this.buses.ui, c.currentTime + 0.05, Math.random, false);
      s.tone({ f: 4200, a: 0.05, peak: 0.05 * k, tau: 0.5, hold: 0.3 });
    }
  }
  healStart(duration = 5, type = 0) {
    if (!this._ok()) return;
    this._stopHeal(0.03);
    const c = this.ctx, now = c.currentTime, dur = Math.max(0.3, +duration || 5);
    const out = c.createGain(); out.gain.value = 0; out.connect(this.buses.sfx);
    out.gain.setTargetAtTime(1, now, 0.06);
    const s = new Syn(c, out, now, Math.random, false), srcs = [];
    // rising "charge" tone: shield cell = buzzy saw, syringe = bright, kit = warm
    const base = type === 1 ? 300 : type === 2 ? 520 : 220, top = base * (type === 1 ? 3 : 2.2);
    const o = c.createOscillator(); o.type = type === 1 ? 'sawtooth' : 'triangle';
    o.frequency.setValueAtTime(base, now); o.frequency.exponentialRampToValueAtTime(top, now + dur);
    const lp = s.F('lowpass', type === 1 ? 900 : 2200, type === 1 ? 5 : 1);
    if (type === 1) { lp.frequency.setValueAtTime(900, now); lp.frequency.exponentialRampToValueAtTime(3200, now + dur); }
    const trem = c.createGain(); trem.gain.value = 0.5;
    const lfo = c.createOscillator(); lfo.frequency.setValueAtTime(type === 1 ? 6 : 3, now); lfo.frequency.linearRampToValueAtTime(type === 1 ? 18 : 7, now + dur);
    const lfoG = c.createGain(); lfoG.gain.value = 0.5; lfo.connect(lfoG).connect(trem.gain);
    const tg = c.createGain(); tg.gain.value = type === 1 ? 0.07 : 0.05;
    o.connect(lp).connect(trem).connect(tg).connect(out);
    // noise texture: kit = wrap rustle, cell = electric fizz, syringe = hiss
    const n = loopSrc(c, type === 2 ? 'white' : 'pink');
    const nf = s.F('bandpass', type === 1 ? 3500 : type === 2 ? 6000 : 1400, type === 1 ? 2 : 1);
    const ng = c.createGain(); ng.gain.value = type === 0 ? 0.08 : 0.04;
    n.connect(nf).connect(ng).connect(out);
    srcs.push(o, lfo, n);
    if (type === 0) { const am = c.createOscillator(); am.type = 'triangle'; am.frequency.value = 3.3; const ag = c.createGain(); ag.gain.value = 0.07; am.connect(ag).connect(ng.gain); srcs.push(am); }
    for (const x of srcs) { x.start(now); x.stop(now + dur + 1); }
    mech(s, 0, 0.35, out);
    const step = type === 2 ? 0.45 : 0.7;
    for (let t = 0.4; t < dur - 0.2; t += step * (0.85 + Math.random() * 0.3)) {
      if (type === 0) whoosh(s, t, 900, 1600, 0.2, 0.08, out, 0.8);
      else mech(s, t, 0.1 + Math.random() * 0.08, out, type === 1 ? 1.2 : 0.8);
    }
    this._heal = { out, srcs, end: now + dur + 0.6 };
  }
  _stopHeal(fade = 0.06) { const h = this._heal; if (!h) return; this._heal = null; this._fadeKill(h, fade); }
  healDone() { this._stopHeal(0.05); this._play('heal_done', { bus: 'ui', cat: 'ui', gain: 0.7 }); }
  healCancel() { if (!this._heal) return; this._stopHeal(0.04); this._play('heal_cancel', { bus: 'ui', cat: 'ui', gain: 0.6 }); }
  pickup() { this._play('pickup', { bus: 'sfx', cat: 'foley', gain: 0.6 }); }
  lootOpen(pos = null) {
    if (!this._ok()) return;
    const sp = pos ? this._spatial(pos, RANGE.loot, 4) : null;
    if (pos && !sp) return;
    this._play('loot', { bus: 'sfx', cat: 'sfx', sp, gain: 0.7, wet: 0.12 });
  }
  ability(legend = 0, ult = false) {
    const name = 'ab' + clamp(legend | 0, 0, 2) + (ult ? 'u' : '');
    this._play(name, { bus: 'sfx', cat: 'sfx', gain: ult ? 0.9 : 0.75, wet: ult ? 0.3 : 0.15 });
  }
  ringClosing() { this._play('ring_close', { bus: 'ui', cat: 'ui', gain: 0.6 }); }
  ringDamageTick() { this._play('ring_tick', { bus: 'sfx', cat: 'mv', gain: 0.5 }); }
  ping(kind = 0) { this._play('ping' + clamp(kind | 0, 0, 3), { bus: 'ui', cat: 'ui', gain: 0.6 }); }
  radio() { this._play('radio', { bus: 'ui', cat: 'ui', gain: 0.45 }); }
  uiHover() { this._play('ui_hover', { bus: 'ui', cat: 'ui', gain: 0.35, cap: 3 }); }
  uiClick() { this._play('ui_click', { bus: 'ui', cat: 'ui', gain: 0.6 }); }
  uiSelect() { this._play('ui_select', { bus: 'ui', cat: 'ui', gain: 0.6 }); }
  matchStart() { this._play('match_start', { bus: 'ui', cat: 'ui', gain: 0.8 }); }
  victory() { this._play('victory', { bus: 'ui', cat: 'ui', gain: 0.75 }); }
  defeat() { this._play('defeat', { bus: 'ui', cat: 'ui', gain: 0.7 }); }
  countdownTick() { this._play('tick', { bus: 'ui', cat: 'ui', gain: 0.6 }); }
  dropJump() { this._play('drop', { bus: 'sfx', cat: 'sfx', gain: 0.8, wet: 0.1 }); }
  landing() { this._play('landing', { bus: 'sfx', cat: 'sfx', gain: 0.9, wet: 0.15 }); }

  // ------------------------------------------------- continuous layers -----
  // Targets are stored; update() smooths the audio params toward them.
  setWind(level) { this.lv.wind = clamp(+level || 0, 0, 1); }
  setSkydive(level) { this.lv.sky = clamp(+level || 0, 0, 1); }
  setShipHum(level) { this.lv.ship = clamp(+level || 0, 0, 1); }
  setRingBuzz(level) { this.lv.ring = clamp(+level || 0, 0, 1); }
  setLowHealth(level) { this.lv.low = clamp(+level || 0, 0, 1); }
  setCombatMusic(level) { this.lv.music = clamp(+level || 0, 0, 1); }

  // Lazily build a loop the first time its level becomes non-zero.
  _loop(name) {
    if (this.loops[name]) return this.loops[name];
    const c = this.ctx, now = c.currentTime;
    const G = (v) => { const g = c.createGain(); g.gain.value = v; return g; };
    const F = (type, f, Q = 0.7) => { const b = c.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = Q; return b; };
    const O = (type, f) => { const o = c.createOscillator(); o.type = type; o.frequency.value = f; o.start(now); return o; };
    const N = (kind) => { const s = loopSrc(c, kind); s.start(now, Math.random() * 2); return s; };
    const L = { out: G(0) };
    switch (name) {
      case 'wind': {
        L.out.connect(this.buses.amb);
        const layer = (kind, pan, f, Q, g) => {
          const bp = F('bandpass', f, Q), gg = G(g), p = c.createStereoPanner(); p.pan.value = pan;
          N(kind).connect(bp).connect(gg).connect(p).connect(L.out);
          return { bp, g: gg };
        };
        L.a = layer('pink', -0.6, 380, 0.6, 1); L.b = layer('pink', 0.6, 520, 0.6, 1);
        L.wh = layer('white', 0.2, 900, 14, 0); L.rum = layer('brown', 0, 90, 0.7, 0.8);
        break;
      }
      case 'sky': {
        L.out.connect(this.buses.amb);
        L.lp = F('lowpass', 600, 0.8);
        const main = G(1), hiss = G(0.25), hb = F('bandpass', 1500, 0.6);
        N('brown').connect(L.lp).connect(main).connect(L.out);
        N('white').connect(hb).connect(hiss).connect(L.out);
        L.lfo = O('sine', 6); L.lfoG = G(0); L.lfo.connect(L.lfoG).connect(main.gain); // buffeting
        break;
      }
      case 'ship': {
        L.out.connect(this.buses.amb);
        const lp = F('lowpass', 240, 2), tone = G(0.35);
        O('sawtooth', 46).connect(lp); O('sawtooth', 46.3).connect(lp);
        const sq = O('square', 92.4), sqg = G(0.3); sq.connect(sqg).connect(lp);
        lp.connect(tone).connect(L.out);
        const lfo = O('sine', 0.25), lg = G(40); lfo.connect(lg).connect(lp.frequency);
        N('brown').connect(F('lowpass', 160)).connect(G(0.9)).connect(L.out);
        N('pink').connect(F('bandpass', 2400, 3)).connect(G(0.03)).connect(L.out); // vent hiss
        break;
      }
      case 'ring': {
        L.out.connect(this.buses.amb);
        const ws = c.createWaveShaper(); ws.curve = driveCurve(3);
        const bp = F('bandpass', 700, 1);
        O('sawtooth', 60).connect(bp); O('sawtooth', 120.5).connect(bp);
        bp.connect(ws).connect(G(0.35)).connect(L.out);
        const cg = G(0.12); N('white').connect(F('bandpass', 4500, 1)).connect(cg).connect(L.out);
        const cl = O('square', 11.3), clg = G(0.12); cl.connect(clg).connect(cg.gain); // crackle gate
        const thr = O('sine', 0.55), tg = G(0.25); thr.connect(tg).connect(L.out.gain); L.thr = tg; // throb
        tg.gain.value = 0;
        break;
      }
      case 'music': {
        L.out.connect(this.buses.music);
        L.lp = F('lowpass', 300, 4);
        for (const [type, f, g] of [['sawtooth', 73.42, 0.3], ['sawtooth', 73.85, 0.3], ['sawtooth', 109.7, 0.18], ['sine', 36.71, 0.6]]) { const gg = G(g); O(type, f).connect(gg).connect(L.lp); }
        const lfo = O('sine', 0.07), lg = G(140); lfo.connect(lg).connect(L.lp.frequency);
        L.duck = G(1);
        L.lp.connect(L.duck).connect(L.out);
        break;
      }
      default: return null;
    }
    this.loops[name] = L;
    return L;
  }

  /** Per-frame housekeeping: smooth loops, heartbeat, music, ambience, voice cleanup. */
  update(dt = 0.016) {
    if (!this.ctx || !this.buses) return;
    dt = clamp(+dt || 0, 0, 0.1);
    const now = this._now(), lv = this.lv, on = this.enabled;

    // wind gusts (random targets, slow approach)
    this._gustTimer -= dt;
    if (this._gustTimer <= 0) { this._gustT = Math.pow(Math.random(), 1.4); this._gustTimer = 1.5 + Math.random() * 4.5; }
    this._gust += (this._gustT - this._gust) * Math.min(1, dt * 0.6);
    this._shock = Math.max(0, this._shock - dt * 0.5);

    // auto-stop safeties
    if (this._heal && now > this._heal.end) this._stopHeal(0.1);
    if (this._slide && now > this._slide.end) this._stopSlide(0.15);

    this._tick += dt;
    if (this._tick >= 0.05) { // param updates at 20 Hz
      this._tick = 0;
      const gst = this._gust, st = (p, v, tau = 0.25) => p.setTargetAtTime(v, now, tau);
      if (lv.wind > 0 || this.loops.wind) {
        const W = this._loop('wind');
        st(W.out.gain, lv.wind * (0.5 + 0.5 * gst) * 0.9, 0.4);
        st(W.a.bp.frequency, 280 + 600 * gst, 0.5); st(W.b.bp.frequency, 400 + 750 * gst, 0.6);
        st(W.wh.g.gain, 0.05 * gst * gst, 0.6); st(W.wh.bp.frequency, 700 + 800 * gst + 120 * Math.sin(now * 0.7), 0.5);
        st(W.rum.g.gain, 0.5 + 0.7 * gst, 0.5);
      }
      if (lv.sky > 0 || this.loops.sky) {
        const S = this._loop('sky'), l = lv.sky;
        st(S.out.gain, 0.9 * Math.pow(l, 1.3), 0.2); st(S.lp.frequency, 350 + 2800 * l, 0.2);
        st(S.lfoG.gain, 0.25 * l, 0.3); st(S.lfo.frequency, 4 + 6 * l, 0.5);
      }
      if (lv.ship > 0 || this.loops.ship) st(this._loop('ship').out.gain, 0.8 * lv.ship, 0.3);
      if (lv.ring > 0 || this.loops.ring) {
        const R = this._loop('ring');
        st(R.out.gain, 0.6 * lv.ring, 0.15); st(R.thr.gain, 0.2 * lv.ring, 0.3);
      }
      if (lv.music > 0 || this.loops.music) {
        const M = this._loop('music');
        st(M.out.gain, 0.22 * lv.music, 0.8); st(M.lp.frequency, 220 + 600 * lv.music, 0.8);
      }
      // low-health / shock muffling on the world bus (UI bus stays clear)
      const m = Math.max(lv.low, this._shock);
      st(this.lowLP.frequency, m > 0.001 ? clamp(this._nyq * Math.pow(0.14, m), 1200, this._nyq) : this._nyq, 0.2);
    }

    if (!on) return;
    // heartbeat
    if (lv.low > 0.02) {
      this._hb -= dt;
      if (this._hb <= 0) { this._hb = 1.15 - 0.5 * lv.low; this._play('heart', { bus: 'ui', cat: 'amb', gain: 0.3 + 0.6 * lv.low }); }
    } else this._hb = 0;

    // tension percussion (lookahead scheduler, 96 BPM 16ths)
    if (lv.music > 0.02) {
      const step = 60 / 96 / 4;
      if (this._mNext < now) this._mNext = now + 0.05;
      while (this._mNext < now + 0.2) { this._beat(this._mStep, this._mNext - now, lv.music); this._mNext += step; this._mStep = (this._mStep + 1) % 32; }
    }

    // sparse distant ambience (birds / metal creaks) when outdoors
    this._amb -= dt;
    if (this._amb <= 0) {
      this._amb = 10 + Math.random() * 25;
      if (lv.wind > 0.05 && lv.sky < 0.1 && lv.ship < 0.1) {
        const a = Math.random() * TAU, d = 40 + Math.random() * 90, L = this.L;
        const sp = this._spatial({ x: L.x + Math.cos(a) * d, y: L.y + 10, z: L.z + Math.sin(a) * d }, 220, 30);
        if (sp) this._play(Math.random() < 0.55 ? 'bird' : 'creak', { bus: 'amb', cat: 'amb', sp, gain: 0.35 * Math.min(1, lv.wind * 2), wet: 0.6 });
      }
    }
  }

  _beat(i, when, l) {
    const b = i % 16, o = { bus: 'music', cat: 'music', when, vr: 0.01 };
    if (b === 0 || b === 10) {
      this._play('m_kick', { ...o, gain: 0.5 * l });
      const M = this.loops.music; // gentle sidechain pump on the drone
      if (M) { const t = this._now() + when; M.duck.gain.setValueAtTime(0.55, t); M.duck.gain.setTargetAtTime(1, t + 0.02, 0.12); }
    }
    if (i === 28 || i === 30) this._play('m_tom', { ...o, gain: 0.35 * l });
    if (b % 4 === 2) this._play('m_hat', { ...o, gain: 0.16 * l });
    else if (l > 0.6 && b % 2 === 1) this._play('m_hat', { ...o, gain: 0.05 * l });
  }

  // ---------------------------------------------------------- self-test ----
  /**
   * Renders sounds through a replica of the master chain with OfflineAudioContext
   * and reports peak / RMS (dBFS). Works before or after init().
   */
  async selfTest() {
    const sr = this.ctx ? this.ctx.sampleRate : 48000;
    ensureNoise(sr);
    const tests = [
      { name: 'ar', base: 'ar', bus: 'weapons', gain: 0.85, wet: 0.22, shots: 1 },
      { name: 'ar_burst15', base: 'ar', bus: 'weapons', gain: 0.85, wet: 0.22, shots: 15, gap: 0.085 },
      { name: 'sg', base: 'sg', bus: 'weapons', gain: 1, wet: 0.3, shots: 1 },
      { name: 'ar_far', base: 'ar_far', bus: 'weapons', gain: 0.1, wet: 0.05, shots: 1 },
      { name: 'explosion', base: 'explosion', bus: 'sfx', gain: 1, wet: 0.5, shots: 1 },
      { name: 'hit_head', base: 'hit_head', bus: 'ui', gain: 0.95, shots: 1 },
      { name: 'hit_shield', base: 'hit_shield', bus: 'ui', gain: 0.85, shots: 1 },
      { name: 'kill', base: 'kill', bus: 'ui', gain: 0.9, shots: 1 },
      { name: 'shield_break', base: 'shield_break', bus: 'ui', gain: 0.85, shots: 1 },
      { name: 'fs_sand', base: 'fs_sand', bus: 'sfx', gain: 0.5, shots: 1 },
      { name: 'mix_stress', base: 'ar', bus: 'weapons', gain: 0.85, wet: 0.22, shots: 15, gap: 0.085, extra: 'explosion' },
    ];
    const out = [];
    const PRE = 0.5; // Chrome's DynamicsCompressor starts fully clamped; let it settle first
    for (const T of tests) {
      const t0 = performance.now();
      const buf = await renderDef(DEFS[T.base], sr, 12345);
      const len = Math.ceil(sr * (PRE + Math.max(DEFS[T.base].dur + (T.shots - 1) * (T.gap || 0), T.extra ? DEFS[T.extra].dur : 0) + 0.6));
      const oc = new OfflineAudioContext(2, len, sr);
      const m = buildMaster(oc, oc.destination);
      m.master.gain.value = this.volume;
      const fire = (b, bus, gain, wet, t) => {
        const s = oc.createBufferSource(); s.buffer = b; const g = oc.createGain(); g.gain.value = gain;
        s.connect(g).connect(m.buses[bus]);
        if (wet) { const w = oc.createGain(); w.gain.value = wet; g.connect(w).connect(m.revIn); }
        s.start(t);
      };
      for (let k = 0; k < T.shots; k++) fire(buf, T.bus, T.gain, T.wet, PRE + k * (T.gap || 0));
      if (T.extra) fire(await renderDef(DEFS[T.extra], sr, 999), 'sfx', 1, 0.5, PRE + 0.2);
      const r = await oc.startRendering();
      let peak = 0, sum = 0, n = 0, best = 0;
      const W = Math.floor(sr * 0.05);
      for (let ch = 0; ch < 2; ch++) {
        const d = r.getChannelData(ch); let s = 0;
        for (let i = 0; i < d.length; i++) {
          const a = Math.abs(d[i]); if (a > peak) peak = a; sum += d[i] * d[i]; n++;
          s += d[i] * d[i]; if (i >= W) s -= d[i - W] * d[i - W]; if (s > best) best = s;
        }
      }
      const rms = Math.sqrt(sum / n), db = (x) => +(20 * Math.log10(x + 1e-9)).toFixed(1);
      out.push({ name: T.name, peak: +peak.toFixed(3), peakDb: db(peak), rmsDb: db(rms), st50Db: db(Math.sqrt(best / W)), ms: Math.round(performance.now() - t0) });
    }
    return out;
  }
}

// debug/test hooks (not needed by the game)
Audio.internals = { buildMaster, renderDef, DEFS, ensureNoise };

export default Audio;
