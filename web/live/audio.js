// Web Audio version of the offline layers (synths.py · _twofive). Controls
// arrive at the camera's frame rate and reach the sound through
// setTargetAtTime, which is exactly the one-pole glide of the offline code
// (time constant τ). Pitches glide in cents via `detune` on a 440 Hz base,
// so, as offline, every semitone step sounds equal.
import { CHORDS } from './harmony.js';
import { prepareAudioPlayback } from './audio-session.js';
import { percussionVoice } from './percussion.js';
import { INSTRUMENTS } from './scene/instruments.js';
const ATTACK = 0.06, RELEASE = 0.4;     // pad and bass: swell fast, ring out slowly

const cents = m => 100 * (m - 69);

export class Engine {
  constructor() { this.ctx = null; this.layers = {}; this.chord = null;this.activeNotes=new Map();this.noteListeners=new Set();this.noteId=0; }

  // Must run synchronously inside the user's tap: iOS only lets an
  // AudioContext make sound if it was created or resumed during a gesture,
  // and mutes Web Audio with the ring/silent switch unless the page says it
  // is playing media.
  unlock() {
    prepareAudioPlayback();
    if (!this.keepAlive) {              // older iOS: a playing <audio> element does the same
      const el = this.keepAlive = document.createElement('audio');
      el.src = URL.createObjectURL(silentWav()); el.loop = true;
      el.setAttribute('playsinline', ''); el.volume = 0.01;
    }
    this.keepAlive.play().catch(() => {});
    if (!this.ctx) this.ctx = new AudioContext({ latencyHint: 'interactive' });
    this.ctx.resume().catch(() => {});
    const b = this.ctx.createBuffer(1, 1, this.ctx.sampleRate), s = this.ctx.createBufferSource();
    s.buffer = b; s.connect(this.ctx.destination); s.start();
    return this.ctx;
  }

  async start(sinkId) {
    const ctx = this.ctx || this.unlock();
    if (sinkId && ctx.setSinkId) { try { await ctx.setSinkId(sinkId); } catch (e) {} }
    const now = ctx.currentTime;

    // master: dry + reverb → limiter → out
    this.bus = ctx.createGain();
    this.spectralInput = null;
    this.movementVoices = new Set();
    const dry = this.dry = ctx.createGain(); dry.gain.value = 0.8;
    const wet = this.wet = ctx.createGain(); wet.gain.value = 0.2;
    const verb = ctx.createConvolver(); verb.buffer = this.impulse(); verb.normalize = false;
    this.master = ctx.createGain(); this.master.gain.value = 1;
    // The conditioning tap includes scene listening and MRT2's blend. Neither
    // accompaniment nor an external return may feed back through this bus.
    this.liveMix = ctx.createGain();
    this.browserRoute = ctx.createGain();
    this.liveMix.connect(this.browserRoute).connect(this.master);
    this.dawReturn = ctx.createGain();
    this.originalMix=ctx.createGain();this.originalMonitor=ctx.createGain();
    this.originalMix.connect(this.originalMonitor).connect(this.liveMix);
    this.magentaMonitor=ctx.createGain();this.magentaMonitor.gain.value=0;
    this.magentaTracking=ctx.createGain();this.magentaTracking.connect(this.magentaMonitor).connect(this.liveMix);
    const lim = ctx.createDynamicsCompressor();
    lim.threshold.value = -6; lim.knee.value = 0; lim.ratio.value = 20;
    lim.attack.value = 0.003; lim.release.value = 0.1;
    // instrument volume (a mapping destination: e.g. the sphere) sits before the reverb split
    this.inst = ctx.createGain(); this.inst.gain.value = 1;
    this.movement=ctx.createGain();this.movement.gain.value=1;
    this.bus.connect(this.movement).connect(this.inst);
    this.inst.connect(dry).connect(this.originalMix);
    this.inst.connect(verb).connect(wet).connect(this.originalMix);
    this.master.connect(lim).connect(ctx.destination);
    this.meter = ctx.createAnalyser(); this.meter.fftSize = 512; lim.connect(this.meter);
    this.limiter = lim; this.recDest = null;

    const layer = name => { const g = ctx.createGain(); g.connect(this.bus);
                            this.layers[name] = g; return g; };
    for (const k of ['pad', 'bass', 'plucks', 'wind', 'wind tuned']) layer(k);
    // Contact notes have their own fader and share the master/reverb/recorder.
    // They stay audible even when movement maps the other instruments to zero.
    this.layers.objects=ctx.createGain();this.layers.objects.gain.value=.8;
    this.layers.objects.connect(dry);this.layers.objects.connect(verb);
    this.objectVoices=new Set();this.objectNotes=new Map();
    // drums: hits → dlevel (the mapping) → the drums fader
    this.layers['drums'] = ctx.createGain(); this.dlevel = ctx.createGain(); this.dlevel.gain.value = 0;
    this.drumFader = ctx.createGain();
    this.layers['drums'].connect(this.dlevel).connect(this.drumFader).connect(this.bus);
    this.beatAt = undefined;

    // shared noise source for both winds
    const nb = ctx.createBuffer(1, ctx.sampleRate * 4, ctx.sampleRate);
    const d = nb.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = gauss();
    this.noiseBuf = nb;
    const noise = ctx.createBufferSource(); noise.buffer = nb; noise.loop = true; noise.start();

    // wind: noise → (0.6 band-pass + 0.4 low-pass), cutoff and level from Weight
    this.wbp = ctx.createBiquadFilter(); this.wbp.type = 'bandpass'; this.wbp.Q.value = 1.2;
    this.wlp = ctx.createBiquadFilter(); this.wlp.type = 'lowpass'; this.wlp.Q.value = 1.6;
    const wb = ctx.createGain(); wb.gain.value = 0.6; const wl = ctx.createGain(); wl.gain.value = 0.4;
    this.wamp = ctx.createGain(); this.wamp.gain.value = 0;
    this.wpan = ctx.createStereoPanner();
    noise.connect(this.wbp).connect(wb).connect(this.wamp);
    noise.connect(this.wlp).connect(wl).connect(this.wamp);
    this.wamp.connect(this.wpan).connect(this.layers['wind']);

    // wind tuned: eight resonators on the chord tones, an octave and two up
    this.tamp = ctx.createGain(); this.tamp.gain.value = 0;
    this.tpan = ctx.createStereoPanner();
    const makeup = ctx.createGain(); makeup.gain.value = 4;
    this.res = [];
    for (let v = 0; v < 6; v++) for (const o of [12, 24]) {
      const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 60; f.frequency.value = 440;
      const level = ctx.createGain(); level.gain.value = 0;
      noise.connect(f).connect(level).connect(makeup); this.res.push({ f, level, v, o });
    }
    makeup.connect(this.tamp).connect(this.tpan).connect(this.layers['wind tuned']);

    // pad: six persistent slots; unused catalogue tones release independently.
    // sound (the timbre) is swappable; they all feed padBus → timbre post-chain
    // → level → brightness low-pass → the pad fader.
    this.pamp = ctx.createGain(); this.pamp.gain.value = 0;
    const plp = this.plp = ctx.createBiquadFilter(); plp.type = 'lowpass'; plp.frequency.value = 1600; plp.Q.value = -3;
    this.pamp.connect(plp).connect(this.layers['pad']);
    this.setTimbre(this.timbre || 'saw', true);

    // bass: FM on the root. Adding Δ to `frequency` is scaled by 2^(detune/1200)
    // like the base, so a deviation of I·440 on the 440 base is I·f at any pitch.
    this.bc = ctx.createOscillator(); this.bm = ctx.createOscillator();
    this.bc.frequency.value = 440; this.bm.frequency.value = 440;
    this.bdev = ctx.createGain(); this.bdev.gain.value = 0;
    this.bm.connect(this.bdev).connect(this.bc.frequency);
    this.bamp = ctx.createGain(); this.bamp.gain.value = 0;
    this.bc.connect(this.bamp).connect(this.layers['bass']);
    this.bc.start(now); this.bm.start(now);

    this.setChord('I', true);
    return ctx;
  }

  // ── pad timbres ───────────────────────────────────────────────────
  // Each voice: oscillators whose `detune` params carry the pitch (in cents,
  // plus a fixed offset per oscillator), one LFO for the wander detune, and an
  // output panned into padBus. Swapping timbre rebuilds the voices and keeps
  // the chord.
  setTimbre(name, building = false) {
    this.timbre = name;
    if (!this.ctx || !this.pamp) return;
    const ctx = this.ctx, now = ctx.currentTime;
    if (this.voices) for (const v of this.voices) v.nodes.forEach(n => { try { n.stop && n.stop(); n.disconnect(); } catch (e) {} });
    if (this.padBus) { this.padBus.disconnect(); (this.padPost || []).forEach(n => n.disconnect()); }
    this.padBus = ctx.createGain(); this.formants = null; this.padPost = [];
    let post = this.padBus;
    if (name === 'choir') {          // three formant band-passes in parallel, vowel-morphed
      const sum = ctx.createGain(); sum.gain.value = 3.2;
      this.formants = [1, 0.55, 0.3].map(g => { const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 9;
        const a = ctx.createGain(); a.gain.value = g; this.padBus.connect(f).connect(a).connect(sum); this.padPost.push(f, a); return f; });
      this.padPost.push(sum); post = sum; this.setVowel(this.vowel ?? 0.5, now, true);
    }
    post.connect(this.pamp);
    const organ = ctx.createPeriodicWave(new Float32Array([0, 1, 0.8, 0.5, 0.6, 0, 0.35, 0, 0.3]), new Float32Array(9));
    const osc = (type, base = 440) => { const o = ctx.createOscillator(); if (type === 'organ') o.setPeriodicWave(organ); else o.type = type;
                                          o.frequency.value = base; o.start(now); return o; };
    this.voices = [[0.31, 1, -0.5], [0.47, -1, 0.5], [0.71, 1, -0.2], [0.23, -1, 0.2],
      [0.37, 1, -0.35], [0.59, -1, 0.35]].map(([r, sign, pan], i) => {
      const lfo = ctx.createOscillator(); lfo.frequency.value = r; lfo.start(now);
      const depth = ctx.createGain(); depth.gain.value = 0; lfo.connect(depth);
      const out = ctx.createGain(), pn = ctx.createStereoPanner(); out.gain.value = 0;
      pn.pan.value = name === 'native' ? 0 : pan; out.connect(pn).connect(this.padBus);
      const nodes = [lfo, depth, out, pn], pitch = [];
      const vib = (hz, cents) => { const l = ctx.createOscillator(), g = ctx.createGain(); l.frequency.value = hz * (1 + 0.07 * i);
                                   g.gain.value = cents; l.connect(g); l.start(now); nodes.push(l, g); return g; };
      const add = (o, off, gain, vibrato) => { const g = ctx.createGain(); g.gain.value = gain; o.connect(g).connect(out);
        depth.connect(o.detune); if (vibrato) vibrato.connect(o.detune); pitch.push([o.detune, off]); nodes.push(o, g); return o; };
      if (name === 'native') {
        add(osc('sine'), 0, 0.7 / 1.2);
        add(osc('sine', 880), 0, 0.7 * 0.2 / 1.2);
      } else if (name === 'strings') {       // two saws ±8 cents, 5.3 Hz vibrato
        const vb = vib(5.3, 12); add(osc('sawtooth'), -8, 0.13, vb); add(osc('sawtooth'), 8, 0.13, vb);
      } else if (name === 'glass') {  // FM bell: modulator at 3.5 × the carrier, index 1.2
        const c = add(osc('sine'), 0, 0.22), m = osc('sine', 440 * 3.5), dev = ctx.createGain();
        dev.gain.value = 1.2 * 440 * 3.5; m.connect(dev).connect(c.frequency); depth.connect(m.detune);
        pitch.push([m.detune, 0]); nodes.push(m, dev);
      } else if (name === 'organ') {  // drawbar-like harmonics 1, 2, 3, 4, 6, 8
        add(osc('organ'), 0, 0.16);
      } else if (name === 'choir') {  // saws through the formants, a slow vocal vibrato
        add(osc('sawtooth'), 0, 0.2, vib(4.8, 15));
      } else {
        add(osc('sawtooth'), 0, 0.2);
      }
      return { depth, sign, pitch, nodes, out };
    });
    if (!building && this.chord) { const c = this.chord; this.chordKey = null; this.setChord(c, true); }
  }

  // vowel 0 … 1: "oo" → "o" → "a" → "e" → "ee" (formant frequencies, Hz)
  setVowel(x, t, instant = false) {
    this.vowel = x;
    if (!this.formants) return;
    const V = [[300, 870, 2240], [450, 800, 2830], [730, 1090, 2440], [530, 1840, 2480], [270, 2290, 3010]];
    const u = Math.max(0, Math.min(1, x)) * (V.length - 1), i = Math.min(V.length - 2, Math.floor(u)), f = u - i;
    this.formants.forEach((flt, k) => { const hz = V[i][k] * (1 - f) + V[i + 1][k] * f;
      instant ? flt.frequency.setValueAtTime(hz, t) : flt.frequency.setTargetAtTime(hz, t, 0.08); });
  }

  impulse() {   // same recipe as synths.reverb: noise · e^{-t/0.35}, 1.6 s, smoothed, unit energy
    const ctx = this.ctx, n = Math.floor(1.6 * ctx.sampleRate);
    const b = ctx.createBuffer(2, n, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = b.getChannelData(c); let e = 0;
      for (let i = 0; i < n; i++) d[i] = gauss() * Math.exp(-i / (0.35 * ctx.sampleRate));
      for (let i = n - 1; i >= 5; i--) d[i] = (d[i] + d[i - 1] + d[i - 2] + d[i - 3] + d[i - 4] + d[i - 5]) / 6;
      for (let i = 0; i < n; i++) e += d[i] * d[i];
      const g = 1 / Math.sqrt(e); for (let i = 0; i < n; i++) d[i] *= g;
    }
    return b;
  }

  // chord: {key, bass, voices} (voices may be voice-led, not fixed)
  setChord(chord, instant = false) {
    if (typeof chord === 'string') chord = { key: chord, ...CHORDS[chord] };
    const sig = `${chord.key}:${chord.bass}:${chord.voices.join()}:${!!chord.instrument}`;
    if (!this.ctx || !this.voices || sig === this.chordKey) return;
    this.chordKey = sig; this.chord = chord;
    const t = this.ctx.currentTime, set = (param, v, tau) =>
      instant ? param.setValueAtTime(v, t) : param.setTargetAtTime(v, t, tau);
    const tau = chord.instrument ? 0.060 : 0.25, count = chord.voices.length;
    this.voices.forEach((v, i) => {
      set(v.out.gain, i < count ? (this.timbre === 'native' ? 1 / count : Math.min(1, 4 / count)) : 0, 0.030);
      if (i < count) v.pitch.forEach(([param, off]) => set(param, cents(chord.voices[i]) + off, tau));
    });
    this.res.forEach(r => {
      set(r.level.gain, r.v < count ? Math.min(1, 4 / count) : 0, 0.030);
      if (r.v < count) set(r.f.detune, cents(chord.voices[r.v] + r.o), tau);
    });
    set(this.bc.detune, cents(this.chord.bass), 0.12);
    set(this.bm.detune, cents(this.chord.bass), 0.12);
    this.syncNotes();
  }

  // f: live features, mirror: whether the picture (and so pan) is mirrored
  // v: destination values from mapping.evaluate; dest: their glide times
  update(f, v, dest, mirror, drums) {
    if (!this.ctx || !f) return;
    const t = this.ctx.currentTime;
    const sx = x => (mirror ? 1 - x : x) * 2 - 1;          // screen x → pan −1…1
    const set = (param, k, scale = 1) => this.ar(param, scale * v[k], t, dest[k].att, dest[k].rel);
    set(this.pamp.gain, 'pad.level');
    set(this.inst.gain, 'inst.level');
    if (this.chord?.instrument) this.inst.gain.setTargetAtTime(f.instrumentGain ?? 0, t, 0.030);
    if (this.formants) this.setVowel(v['pad.vowel'], t);
    set(this.plp.frequency, 'pad.bright');
    this.voices.forEach(o => this.ar(o.depth.gain, o.sign * v['pad.detune'], t, dest['pad.detune'].att, dest['pad.detune'].rel));
    set(this.bamp.gain, 'bass.level', 0.2);
    set(this.bdev.gain, 'bass.harsh', 440);                // deviation I·440 on the 440 base = I·f
    set(this.wamp.gain, 'wind.level', 0.5);
    set(this.tamp.gain, 'tuned.level', 0.5);
    set(this.wbp.frequency, 'wind.bright'); set(this.wlp.frequency, 'wind.bright');
    const pan = Math.max(-1, Math.min(1, (mirror ? -1 : 1) * v['wind.pan']));   // as seen
    this.ar(this.wpan.pan, pan, t, dest['wind.pan'].att, dest['wind.pan'].rel);
    this.ar(this.tpan.pan, pan, t, dest['wind.pan'].att, dest['wind.pan'].rel);
    set(this.wet.gain, 'reverb'); this.ar(this.dry.gain, 1 - v['reverb'], t, 0.3, 0.3);
    set(this.dlevel.gain, 'drums.level');
    this.pluckLevel = v['plucks.level'];
    const instrumentLevel = this.chord?.instrument ? f.instrumentGain ?? 0 : v['inst.level'];
    this.noteLevels={pad:v['pad.level']*instrumentLevel,bass:v['bass.level']*instrumentLevel,tuned:v['tuned.level']*instrumentLevel};this.syncNotes();
    for (const ev of f.events) {
      this.pluck(ev, sx(ev.x));
      if (drums.hits) this.hit({ lfoot: 'kick', rfoot: 'kick', lhand: 'snare', rhand: 'hat' }[ev.part],
                               this.ctx.currentTime, ev.strength, sx(ev.x));
    }
    if (drums.groove && drums.enabled !== false) this.groove(f, drums);
    if (drums.bounce) this.bounceGroove(drums.bounce, drums);
  }

  // The hip-locked groove. bo.nextBeat is the next bottom of her bounce, on
  // the camera's capture clock (performance.now, in s). getOutputTimestamp maps
  // that clock to the audio clock *at the speaker*, so a hit scheduled at the
  // mapped time is heard when her hip is at the bottom (plus the sync offset).
  bounceGroove(bo, cfg) {
    const ctx = this.ctx, now = ctx.currentTime, T = bo.period;
    const ts = ctx.getOutputTimestamp ? ctx.getOutputTimestamp() : null;
    const toCtx = ms => (ts && ts.performanceTime ? ts.contextTime + (ms - ts.performanceTime) / 1000
                                                  : now + (ms - performance.now()) / 1000);
    const base = bo.nextBeat * 1000 + (cfg.offsetMs || 0) + (cfg.accent === 'up' ? 500 * T : 0);
    this.scheduled = (this.scheduled || []).filter(b => b > performance.now() - 2000);
    for (const ms of [base, base + 1000 * T]) {
      const at = toCtx(ms);
      if (at < now + 0.005 || at > now + 0.25) continue;               // too late, or not yet
      if (this.lastBeatAt !== undefined && at - this.lastBeatAt < 0.6 * T) continue;   // already have it
      this.lastBeatAt = at; this.beatN = (this.beatN || 0) + 1;
      this.hit('kick', at, 0.95);
      if (this.beatN % 2 === 0) this.hit('snare', at, 0.8);
      this.hit('hat', at + T / 2, 0.55, 0.3);
      this.scheduled.push(ms - (cfg.offsetMs || 0));   // for the ring drawn at her hip
    }
  }

  // ── percussion ─────────────────────────────────────────────────────
  // Three synthesised voices; each hit is a handful of nodes that stop themselves.
  hit(kind, t, vel, pan = 0) {
    const finish = percussionVoice(this.ctx, this.noiseBuf, this.layers.drums, kind, t, vel, pan,
      voice => this.movementVoices.delete(voice));
    this.movementVoices.add(finish);
  }

  // A beat at the detected tempo, phase-locked to her onsets: kick on 1 and 3,
  // snare on 2 and 4, hats on the eighths. Its level is the drums.level mapping
  // (by default the rhythm regularity), so it fades in only as she gets regular.
  groove(f, drums) {
    const ctx = this.ctx, now = ctx.currentTime, T = f.period;
    const toAudio = x => x - drums.clock;                  // feature time → audio time
    if (this.beatAt === undefined || this.beatAt < now - 60) { this.beatAt = toAudio(f.lastOnset); this.step = 0; this.Tprev = T; }
    // tempo drifted: keep the next scheduled eighth where it was, change the spacing after it
    if (Math.abs(T - this.Tprev) > 1e-3) { this.beatAt += (this.step / 2) * (this.Tprev - T); this.Tprev = T; }
    if (this.beatAt + (this.step / 2) * T < now - 2 * T) {        // fell behind (tab hidden…): catch up
      this.step += 2 * Math.ceil((now - this.beatAt - (this.step / 2) * T) / T); }
    // nudge the grid toward a fresh onset that lands near a beat
    if (f.lastOnset !== this.seenOnset) {
      this.seenOnset = f.lastOnset;
      const on = toAudio(f.lastOnset), k = Math.round((on - this.beatAt) / T), err = on - (this.beatAt + k * T);
      if (Math.abs(err) < T / 4) this.beatAt += 0.3 * err;
    }
    while (this.beatAt + (this.step / 2) * T < now + 0.12) {  // schedule 120 ms ahead
      const at = this.beatAt + (this.step / 2) * T, eighth = this.step % 8;
      if (at > now - 0.01) {
        if (eighth === 0 || eighth === 4) this.hit('kick', at, 0.9);
        if (eighth === 2 || eighth === 6) this.hit('snare', at, 0.8);
        this.hit('hat', at, eighth % 2 ? 0.45 : 0.7, 0.3);
      }
      this.step++;
    }
  }


  ar(param, v, t, att = ATTACK, rel = RELEASE) {   // one-pole glide, separate rise and fall times
    const last = param._target ?? param.value;
    if (Math.abs(v - last) < 1e-4 * (Math.abs(v) + 1e-3)) return;
    param.setTargetAtTime(v, t, v > last ? att : rel);
    param._target = v;
  }

  idle() {   // nobody in frame: everything that follows movement falls silent
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    if (this.chord?.instrument) this.inst.gain.setTargetAtTime(0, t, 0.030);
    for (const g of [this.wamp, this.tamp]) g.gain.setTargetAtTime(0, t, 0.3);
    for (const g of [this.pamp, this.bamp]) { g.gain.setTargetAtTime(0, t, 0.6); g.gain._target = 0; }
    this.noteLevels={};this.syncNotes();
  }

  pluck(ev, pan) {
    const c = this.chord, midi = { lfoot: c.bass + 12, rfoot: c.voices[1],
                                     lhand: c.voices[2 % c.voices.length] + 12,
                                     rhand: c.voices[3 % c.voices.length] + 12 }[ev.part];
    const ctx = this.ctx, sr = ctx.sampleRate, n = Math.floor(2.5 * sr);
    const buf = ctx.createBuffer(1, n, sr), y = buf.getChannelData(0);
    const hz = 440 * 2 ** ((midi - 69) / 12), N = Math.max(2, Math.floor(sr / hz));
    const z = new Float32Array(N);
    for (let i = 0; i < N; i++) z[i] = Math.random() * 2 - 1;
    const passes = Math.floor(3 * (1 - (0.35 + 0.6 * ev.strength))) + 1;
    for (let p = 0; p < passes; p++) for (let i = 0; i < N; i++) z[i] = 0.5 * (z[i] + z[(i + N - 1) % N]);
    for (let i = 0, j = 0; i < n; i++) {
      const a = z[j], b = z[(j + 1) % N]; y[i] = a; z[j] = 0.996 * 0.5 * (a + b); j = (j + 1) % N;
    }
    const s = ctx.createBufferSource(); s.buffer = buf;
    const g = ctx.createGain(); g.gain.value = (this.pluckLevel ?? 1) * 0.55 * (0.25 + 0.75 * ev.strength);
    const p = ctx.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, pan));
    s.connect(g).connect(p).connect(this.layers['plucks']); s.start();
    const owner = 'pluck-' + (++this.noteId);
    if (g.gain.value * this.layers.plucks.gain.value * this.inst.gain.value > .001)
      this.note(owner, midi, true, ctx.currentTime, true);
    const finish = () => {
      s.onended = null; s.stop(); p.disconnect();
      this.note(owner, midi, false, ctx.currentTime); this.movementVoices.delete(finish);
    };
    s.onended = finish; this.movementVoices.add(finish);
  }

  // A bright chord accent, independent of the movement-driven instrument gate.
  touchObject(event, mirror=false) {
    const ctx=this.ctx,c=this.chord;
    if(!ctx||ctx.state!=='running'||(!event.instrument&&!c)||!this.layers.objects||performance.now()-event.effect_timestamp_ms>200)return null;
    if(event.instrument&&!Object.hasOwn(INSTRUMENTS,event.instrument))return null;
    const key=`${event.generation}:${event.object_id}:${event.timestamp_ms}`;
    if(this.objectNotes.get(event.object_id)===key)return null;
    this.objectNotes.set(event.object_id,key);
    if(this.objectVoices.size>=6)this.objectVoices.values().next().value();
    if(event.instrument){
      const t=ctx.currentTime+.005,pan=Math.max(-1,Math.min(1,((mirror?1-(event.x??.5):(event.x??.5))*2-1)));
      const voice=percussionVoice(ctx,this.noiseBuf,this.layers.objects,event.instrument,t,1,pan,finish=>this.objectVoices.delete(finish));
      this.objectVoices.add(voice);
      return {instrument:event.instrument,timbre:'synthesized-percussion',pan,audio_time_s:t};
    }
    const shape=event.shape||['cube','sphere','cylinder'][event.object_id%3];
    const midi=shape==='cube'?c.bass+36:shape==='sphere'?c.voices[1]+12:c.voices[2]+12;
    const hz=440*2**((midi-69)/12),duration=shape==='sphere'?1.1:shape==='cube'?.85:.65,t=ctx.currentTime+.005;
    const pan=Math.max(-1,Math.min(1,((mirror?1-(event.x??.5):(event.x??.5))*2-1)));
    const out=ctx.createStereoPanner();out.pan.value=pan;out.connect(this.layers.objects);
    const env=ctx.createGain();env.gain.setValueAtTime(0,t);env.gain.linearRampToValueAtTime(.3,t+.006);
    env.gain.exponentialRampToValueAtTime(.0001,t+duration);env.connect(out);
    const nodes=[out,env],oscillators=[];
    const owner='object-'+(++this.noteId);this.note(owner,midi,true,t,true);
    const finish=()=>{this.note(owner,midi,false,ctx.currentTime);for(const o of oscillators){o.onended=null;try{o.stop();}catch{}}for(const n of nodes)n.disconnect();this.objectVoices.delete(finish);};
    this.objectVoices.add(finish);
    for(const [ratio,gain] of [[1,1],[shape==='sphere'?3:2,.35]]) {
      const o=ctx.createOscillator(),g=ctx.createGain();o.type=shape==='cylinder'?'triangle':'sine';o.frequency.value=hz*ratio;g.gain.value=gain;
      o.connect(g).connect(env);nodes.push(o,g);oscillators.push(o);o.start(t);o.stop(t+duration+.02);
    }
    oscillators[0].onended=finish;
    return {chord:c.key,midi,frequency_hz:hz,timbre:shape==='sphere'?'bell':shape==='cube'?'mallet':'wood',pan,audio_time_s:t};
  }

  // Swap only the movement instrument. Scene voices keep their own audio path.
  // Spectral Bass brings its own reverb/compressor and bypasses the pad's gain mapping.
  setSpectralMode(active) {
    if (active === !!this.spectralInput) return;
    if (active) {
      this.bus.disconnect(this.movement);
      for (const finish of this.movementVoices) finish();
      for (const node of [this.wamp, this.tamp, this.pamp, this.bamp]) {
        node.gain.cancelScheduledValues(this.ctx.currentTime);
        node.gain.setValueAtTime(0, this.ctx.currentTime); node.gain._target = 0;
      }
      this.noteLevels = {}; this.syncNotes();
      this.movement.disconnect(this.inst);
      this.movement.connect(this.originalMix);
      this.spectralInput = this.ctx.createGain();
      this.spectralInput.gain.value = this.noteFaders?.bass ?? 1;
      this.spectralInput.connect(this.movement);
    } else {
      this.spectralInput.disconnect(); this.spectralInput = null;
      this.movement.disconnect(this.originalMix);
      this.bus.connect(this.movement).connect(this.inst);
      this.beatAt = undefined; this.lastBeatAt = undefined; this.scheduled = [];
    }
  }

  // The DAW is monitored externally. Mix it once into the same persistent
  // destination as the limited master, independent of model/recording restarts.
  recordStream() {
    if (!this.recDest) {
      this.recDest = this.ctx.createMediaStreamDestination();
      this.limiter.connect(this.recDest);
      this.dawReturn.connect(this.recDest);
    }
    return this.recDest.stream;
  }

  level(name, v) {
    const g = name === 'drums' ? this.drumFader : this.layers[name];
    if (name === 'bass' && this.spectralInput)
      this.spectralInput.gain.setTargetAtTime(v, this.ctx.currentTime, 0.03);
    if (g) g.gain.setTargetAtTime(v, this.ctx.currentTime, 0.03);
    this.noteFaders??={};this.noteFaders[name]=v;this.syncNotes();
  }
  note(owner,midi,on,time=this.ctx?.currentTime||0,attack=false){
    const old=this.activeNotes.get(owner);
    if(old!==undefined&&(!on||old!==midi)){this.activeNotes.delete(owner);for(const fn of this.noteListeners)fn({owner,note:old,on:false,time});}
    if(on&&(old!==midi||attack)){this.activeNotes.set(owner,midi);for(const fn of this.noteListeners)fn({owner,note:midi,on:true,time,attack});}
  }
  syncNotes(){
    if(!this.chord)return;
    const levels=this.noteLevels||{},faders=this.noteFaders||{};
    // Anthony's catalogue varies from three to six voices. End observer notes
    // for removed slots as well as releasing their Web Audio oscillators.
    for(const [owner,note] of this.activeNotes){
      const slot=/^(?:pad|tuned)-(\d+)/.exec(owner);
      if(slot&&Number(slot[1])>=this.chord.voices.length)this.note(owner,note,false);
    }
    this.chord.voices.forEach((n,i)=>this.note('pad-'+i,n,(levels.pad||0)*(faders.pad??1)>.005));
    this.note('bass',this.chord.bass,(levels.bass||0)*(faders.bass??1)>.005);
    this.chord.voices.forEach((n,i)=>{for(const oct of [12,24])this.note('tuned-'+i+'-'+oct,n+oct,(levels.tuned||0)*(faders['wind tuned']??1)>.005);});
  }
  magentaMix(original,generated,seconds=.3){
    if(!this.ctx||!this.originalMonitor)return;
    const now=this.ctx.currentTime;
    for(const [node,value] of [[this.originalMonitor,original],[this.magentaMonitor,generated]]){
      const g=node.gain;
      if(g.cancelAndHoldAtTime)g.cancelAndHoldAtTime(now);else g.cancelScheduledValues(now);
      const from=g.value;g.setValueAtTime(from,now);
      // Ramp segments can be interrupted repeatedly at the same audio quantum.
      // Truncated setValueCurveAtTime curves can overlap in Chrome after hold.
      for(let i=1;i<=63;i++)g.linearRampToValueAtTime(Math.sqrt((1-i/63)*from*from+i/63*value*value),now+seconds*i/63);
    }
  }
  magentaTrackingLost(lost){
    if(!this.ctx||!this.magentaTracking)return;
    const now=this.ctx.currentTime,g=this.magentaTracking.gain;
    g.cancelAndHoldAtTime?.(now);g.setValueAtTime(g.value,now);g.linearRampToValueAtTime(lost?0:1,now+(lost?1:.3));
  }
  masterLevel(v) { if (this.master) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.03); }
  movementLevel(value){
    if(!this.ctx||!this.movement)return;
    const t=this.ctx.currentTime,g=this.movement.gain;
    if(g.cancelAndHoldAtTime)g.cancelAndHoldAtTime(t);else {g.cancelScheduledValues(t);g.setValueAtTime(g.value,t);}
    g.linearRampToValueAtTime(value,t+.1);
  }
  peak() {
    if (!this.meter) return 0;
    const a = new Float32Array(this.meter.fftSize); this.meter.getFloatTimeDomainData(a);
    let m = 0; for (const x of a) m = Math.max(m, Math.abs(x)); return m;
  }
  async stop() {
    for(const [owner,note] of [...this.activeNotes])this.note(owner,note,false);
    this.noteLevels={};this.noteFaders={};
    for (const finish of this.movementVoices || []) finish();
    for(const finish of this.objectVoices||[])finish();
    this.objectNotes?.clear();
    if (this.ctx) await this.ctx.close();
    this.ctx = null; this.chordKey = null; this.layers = {}; this.recDest = null;
    if (this.keepAlive) this.keepAlive.pause();
  }
}

function gauss() {   // Box–Muller
  let u = 0; while (!u) u = Math.random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * Math.random());
}

function silentWav(seconds = 1, sr = 8000) {   // a tiny silent 8-bit WAV
  const n = seconds * sr, b = new DataView(new ArrayBuffer(44 + n));
  const w = (o, str) => [...str].forEach((c, i) => b.setUint8(o + i, c.charCodeAt(0)));
  w(0, 'RIFF'); b.setUint32(4, 36 + n, true); w(8, 'WAVEfmt '); b.setUint32(16, 16, true);
  b.setUint16(20, 1, true); b.setUint16(22, 1, true); b.setUint32(24, sr, true);
  b.setUint32(28, sr, true); b.setUint16(32, 1, true); b.setUint16(34, 8, true);
  w(36, 'data'); b.setUint32(40, n, true);
  for (let i = 0; i < n; i++) b.setUint8(44 + i, 128);
  return new Blob([b], { type: 'audio/wav' });
}
