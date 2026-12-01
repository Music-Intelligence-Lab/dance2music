// Spectral bass: the sound. Plain Web Audio.
//
//   bass           one oscillator per partial (spectral.js), each with its own gain,
//                  retuned every frame: the body moves the spectrum, the note glides
//   roughness      fast movement detunes the partials against each other (they beat)
//                  and flickers their levels (they shimmer)
//   knobs          volume (dB), pan, a sub-octave sine, and an LFO whose target is a
//                  switch: the peak (a slow wah), the brightness, the level (tremolo) or
//                  the pitch (vibrato); peak and brightness are moved per frame, tremolo
//                  and vibrato at audio rate
//   accompaniment  a quiet groove (kick, snare, hats) and an open fifth (D, A, E) high
//                  above, so the bass has a place; with it on, a hand stroke lands on
//                  the next eighth note
//
// Every constant is in SB and in README.md.
import { SP, spectrum, scaleStep, toSpectrum, lfoHz, volumeGain } from './spectral.js';

export const SB = {
  bassLevel: 0.32, glide: 0.06, specTau: 0.05,
  roughCents: 28, roughFlicker: 0.55,
  lfoPeak: 0.3, lfoBright: 0.4, lfoVibCents: 40, subLevel: 0.6,   // full-depth LFO swings: ±0.3 of the peak knob, ±0.4 of brightness, ±40 cents
  bpm: 92, drumLevel: 0.5, padLevel: 0.05, pad: [62, 69, 76],   // D4 A4 E5
};
const mtof = m => 440 * 2 ** ((m - 69) / 12);
const eighth = 60 / SB.bpm / 2;

export class Sound {
  constructor(version = 'routed') { this.version = version; this.ctx = null; this.note = SP.tonic; this.pending = []; this.accomp = true; }

  async start() {
    if (this.ctx) { await this.ctx.resume(); return; }
    const ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' });
    this.attach(ctx, ctx.destination);
    this.rec = ctx.createMediaStreamDestination(); this.output.connect(this.rec);
  }

  // Live owns its context, destination and recorder. Only standalone start() creates them.
  attach(ctx, destination) {
    this.ctx = ctx;
    this.voices = new Set();
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 3;
    const rev = this.reverb(ctx, 2.2), wet = ctx.createGain(); wet.gain.value = 0.22;
    this.out = ctx.createGain(); this.out.gain.value = 0.9;
    this.out.connect(comp); this.out.connect(rev).connect(wet).connect(comp); comp.connect(destination);
    this.output = comp;
    this.bass = ctx.createGain(); this.bass.gain.value = 0;
    if (this.version === 'classic') this.bass.connect(this.out);
    else this.buildRouted(ctx);
    this.det = Array.from({ length: SP.partials }, (_, i) => (i === 0 ? 0 : Math.random() * 2 - 1));   // roughness: a fixed random tuning per partial
    this.parts = [];
    for (let n = 1; n <= SP.partials; n++) {
      const o = ctx.createOscillator(), g = ctx.createGain(); o.type = 'sine'; o.frequency.value = mtof(this.note) * n; g.gain.value = 0;
      o.connect(g).connect(this.bass); this.vibDepth?.connect(o.detune); o.start(); this.voices.add(o); this.parts.push({ o, g });
    }
    // the accompaniment
    this.drums = ctx.createGain(); this.drums.gain.value = SB.drumLevel; this.drums.connect(this.out);
    this.padBus = ctx.createGain(); this.padBus.gain.value = 0; this.padBus.connect(this.out);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1400; lp.connect(this.padBus);
    for (const m of SB.pad) for (const c of [-6, 6]) { const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = mtof(m); o.detune.value = c; o.connect(lp); o.start(); this.voices.add(o); }
    this.noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = this.noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    this.step = 0; this.gridStart = ctx.currentTime + 0.1; this.nextT = this.gridStart;
    this.timer = setInterval(() => this.schedule(), 25);
  }

  buildRouted(ctx) {
    // bass → tremolo → volume → pan → out
    this.pan = ctx.createStereoPanner(); this.vol = ctx.createGain(); this.vol.gain.value = 0;
    this.trem = ctx.createGain(); this.trem.gain.value = 1;
    this.bass.connect(this.trem).connect(this.vol).connect(this.pan).connect(this.out);
    // the LFO at audio rate (tremolo, vibrato); the per-frame targets use its phase, kept in step
    this.lfo = ctx.createOscillator(); this.lfo.frequency.value = 1; this.lfo.start(); this.voices.add(this.lfo);
    this.tremDepth = ctx.createGain(); this.tremDepth.gain.value = 0; this.lfo.connect(this.tremDepth).connect(this.trem.gain);
    this.vibDepth = ctx.createGain(); this.vibDepth.gain.value = 0; this.lfo.connect(this.vibDepth);
    this.phase = 0; this.tPrev = null;
    this.sub = ctx.createOscillator(); this.subG = ctx.createGain(); this.subG.gain.value = 0;
    this.sub.frequency.value = mtof(this.note) / 2; this.sub.connect(this.subG).connect(this.trem); this.sub.start(); this.voices.add(this.sub);
    this.vibDepth.connect(this.sub.detune);
  }

  now() { return this.ctx.currentTime; }
  set(p, v, tau) { p.setTargetAtTime(v, this.now(), tau); }

  // k: knob values (spectral.js); opts: accompaniment, quantise, lfo target
  update(k, opts) {
    if (!this.ctx) return;
    this.setOptions(opts);
    this.set(this.bass.gain, SB.bassLevel, 0.2);
    if (this.version === 'classic') this.applySpectrum(k, SB.specTau);
    else this.updateRouted(k, opts.lfoTarget);
  }

  setOptions(opts) {
    this.accomp = opts.accomp; this.quantise = opts.accomp && opts.quantise;
    this.set(this.drums.gain, opts.accomp ? SB.drumLevel : 0, 0.2);
    this.set(this.padBus.gain, opts.accomp ? SB.padLevel : 0, 0.4);
    if (!this.quantise && this.pending.length) this.flush(this.now());
  }

  updateRouted(k, tg) {
    const t = this.now();
    this.set(this.vol.gain, volumeGain(k.volume), 0.03);
    this.set(this.pan.pan, 2 * k.pan - 1, 0.05);
    this.set(this.subG.gain, SB.bassLevel * SB.subLevel * k.sub, 0.05);
    this.set(this.sub.frequency, mtof(this.note) / 2, SB.glide);
    // the LFO: one rate, one depth, one target
    const hz = lfoHz(k.lfoRate), d = k.lfoDepth;
    this.set(this.lfo.frequency, hz, 0.05);
    this.phase += 2 * Math.PI * hz * (this.tPrev === null ? 0 : Math.min(0.2, t - this.tPrev)); this.tPrev = t;
    const wob = Math.sin(this.phase) * d;
    this.lfoNow = wob;
    this.set(this.tremDepth.gain, tg === 'tremolo' ? 0.5 * d : 0, 0.05);
    this.set(this.trem.gain, tg === 'tremolo' ? 1 - 0.5 * d : 1, 0.05);
    this.set(this.vibDepth.gain, tg === 'vibrato' ? SB.lfoVibCents * d : 0, 0.05);
    const c = toSpectrum(k);
    if (tg === 'peak') c.peak = Math.min(1, Math.max(0, c.peak + SB.lfoPeak * wob));
    if (tg === 'bright') c.bright = Math.min(1, Math.max(0, c.bright + SB.lfoBright * wob));
    this.applySpectrum(c, tg === 'peak' || tg === 'bright' ? 0.02 : SB.specTau);
  }

  applySpectrum(c, tau) {
    this.lastControls = c; this.partialTau = tau;
    const sp = spectrum(mtof(this.note), c, this.version), e = c.energy;
    this.spec = sp;
    sp.freqs.forEach((fq, i) => {
      const p = this.parts[i];
      this.set(p.o.frequency, fq * 2 ** (SB.roughCents * e * this.det[i] / 1200), SB.glide);
      const flick = 1 - SB.roughFlicker * e * Math.random();
      this.set(p.g.gain, sp.gains[i] * flick, tau);
    });
  }

  // a stroke: step the note now, or on the next eighth when the groove is on
  stroke(dir) {
    const now = this.now();
    this.pending.push(dir);
    if (!this.quantise) return this.flush(now);
    if (this.strokeTimer != null) return;
    const beat = this.gridStart + Math.max(0, Math.ceil((now - this.gridStart) / eighth)) * eighth;
    const land = () => {
      // Audio time can pause (e.g. a suspended tab) while wall time continues.
      const remaining = beat - this.now();
      if (remaining > 0.002) this.strokeTimer = setTimeout(land, remaining * 1000);
      else this.flush(beat);
    };
    land();
  }
  flush(t) {
    clearTimeout(this.strokeTimer); this.strokeTimer = null;
    while (this.pending.length) {
      const dir = this.pending.shift(), m = scaleStep(this.note, dir);
      if (m !== this.note) {
        this.note = m;
        if (this.lastControls) this.applySpectrum(this.lastControls, this.partialTau);
        if (this.sub) this.set(this.sub.frequency, mtof(m) / 2, SB.glide);
        this.onNote?.(m, dir, t);
      }
    }
  }

  // the groove, scheduled ahead: kick, snare, hats on a 16-step bar; strokes land on eighths
  schedule() {
    const ctx = this.ctx, sixteenth = 60 / SB.bpm / 4;
    // Skip elapsed subdivisions when a background tab resumes.
    const missed = Math.max(0, Math.floor((ctx.currentTime - this.nextT) / sixteenth));
    this.step += missed; this.nextT += missed * sixteenth;
    while (this.nextT < ctx.currentTime + 0.12) {
      const s = this.step % 16, t = this.nextT;
      if (this.accomp) {
        if (s === 0 || s === 7 || s === 10) this.kick(t);
        if (s === 4 || s === 12) this.snare(t);
        if (s % 2 === 0) this.hat(t, s % 4 === 2 ? 0.5 : 0.28);
      }
      this.step++; this.nextT += sixteenth;
    }
  }
  kick(t) { const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.frequency.setValueAtTime(140, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.12);
    g.gain.setValueAtTime(0.9, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
    o.connect(g).connect(this.drums); this.trackHit(o); o.start(t); o.stop(t + 0.4); }
  snare(t) { const n = this.ctx.createBufferSource(), f = this.ctx.createBiquadFilter(), g = this.ctx.createGain();
    n.buffer = this.noise; f.type = 'bandpass'; f.frequency.value = 1900; f.Q.value = 0.8;
    g.gain.setValueAtTime(0.45, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
    n.connect(f).connect(g).connect(this.drums); this.trackHit(n); n.start(t); n.stop(t + 0.2); }
  hat(t, a) { const n = this.ctx.createBufferSource(), f = this.ctx.createBiquadFilter(), g = this.ctx.createGain();
    n.buffer = this.noise; f.type = 'highpass'; f.frequency.value = 7500;
    g.gain.setValueAtTime(a * 0.3, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.05);
    n.connect(f).connect(g).connect(this.drums); this.trackHit(n); n.start(t, Math.random() * 0.5); n.stop(t + 0.06); }

  rest() {
    clearTimeout(this.strokeTimer); this.strokeTimer = null; this.pending.length = 0;
    this.set(this.bass.gain, 0, 0.06);
    if (this.subG) this.set(this.subG.gain, 0, 0.06);
  }

  trackHit(source) {
    this.voices.add(source);
    source.onended = () => this.voices.delete(source);
  }

  stop() {
    clearInterval(this.timer); clearTimeout(this.strokeTimer);
    this.strokeTimer = null; this.pending.length = 0;
    this.output?.disconnect();
    for (const voice of this.voices || []) { voice.stop(); voice.disconnect(); }
    this.voices?.clear(); this.ctx = null;
  }

  reverb(ctx, secs) {
    const n = Math.round(ctx.sampleRate * secs), ir = ctx.createBuffer(2, n, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 2.5; }
    const c = ctx.createConvolver(); c.buffer = ir; return c;
  }
}
