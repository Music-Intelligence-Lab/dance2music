// Spectral Bass consumes the current Live session's observations, audio bus and stage.
import { Dictionary } from '../experiments/movement-dictionary/measure.js';
import { controls, knobs, centroid, Strokes, defaultRouting } from '../experiments/spectral-bass/spectral.js';
import { HandOpenness } from '../experiments/spectral-bass/hands.js';
import { Sound } from '../experiments/spectral-bass/sound.js';
import { View } from '../experiments/spectral-bass/view.js';
import { knobPanel } from '../experiments/spectral-bass/knob-panel.js';

const $ = id => document.getElementById(id);
export class SpectralBass {
  constructor(canvas, store, onVersion, onSettings, onNote) {
    this.dict = new Dictionary();
    this.strokes = new Strokes();
    this.view = new View(canvas);
    this.onNote = onNote; this.onSettings = onSettings;
    const version = $('spectralVersion');
    version.value = store.get('spectralVersion', 'classic') === 'routed' ? 'routed' : 'classic';
    version.onchange = () => {
      store.set('spectralVersion', version.value);
      this.showVersion(); onVersion(); onSettings();
    };
    for (const id of ['spectralGroove', 'spectralTiming', 'spectralThreshold', 'spectralTarget']) {
      const el = $(id); el.value = store.get(id, el.value);
      el.onchange = () => {
        store.set(id, el.value);
        this.sound?.setOptions(this.options()); onSettings();
      };
    }
    this.routing = { ...defaultRouting(), ...store.get('spectralRouting', {}) };
    const save = () => { store.set('spectralRouting', this.routing); onSettings(); };
    const build = () => knobPanel($('spectralKnobs'), this.routing, save);
    this.showKnobs = build();
    $('spectralReset').onclick = () => { this.routing = defaultRouting(); this.showKnobs = build(); save(); };
    $('spectralCalibrate').onclick = () => this.calibrate();
    this.showVersion();
  }
  get version() { return $('spectralVersion').value; }
  get routed() { return this.version === 'routed'; }
  get label() { return [this.routed ? 'Routed' : 'Classic', 'Spectral Bass', '#efe9df']; }
  showVersion() { $('spectralRouted').hidden = !this.routed; }
  options() {
    return { accomp: $('spectralGroove').value === 'on', quantise: $('spectralTiming').value === 'eighth',
      lfoTarget: $('spectralTarget').value };
  }
  configuration() {
    const { accomp, quantise, lfoTarget } = this.options();
    return { version: this.version, accomp, quantise, strokeAt: +$('spectralThreshold').value,
      neutral: this.dict.neutral, ...(this.routed ? { lfoTarget, routing: this.routing } : {}) };
  }
  start(ctx, destination) {
    // Changing version retains the upright reference and current pose measurements.
    const switching = !!this.sound;
    this.stop();
    if (!switching) this.dict.reset();
    this.hands = new HandOpenness();
    this.sound = new Sound(this.version);
    this.sound.attach(ctx, destination);
    this.sound.setOptions(this.options());
    this.sound.onNote = (note, dir) => this.onNote(this.version, note, dir);
    $('spectralCalibrate').disabled = false;
  }
  stop() {
    clearInterval(this.countdown);
    this.sound?.stop(); this.sound = null;
    this.frame = null; this.values = null; this.events = [];
    this.view.flash = []; this.strokes.reset();
    $('spectralCalibrate').disabled = true; $('spectralCalibration').textContent = '';
  }
  calibrate() {
    const message = $('spectralCalibration');
    let count = 3; message.textContent = 'Stand upright · ' + count;
    $('spectralCalibrate').disabled = true;
    this.countdown = setInterval(() => {
      if (--count) { message.textContent = 'Stand upright · ' + count; return; }
      clearInterval(this.countdown); $('spectralCalibrate').disabled = false;
      const ok = this.frame && this.dict.calibrate();
      message.textContent = ok ? 'Upright posture saved' : 'Step into view and calibrate again';
      if (ok) this.onSettings();
    }, 1000);
  }
  update(image, world, nowMs, width, height) {
    const t = nowMs / 1000;
    this.frame = this.dict.update(image, world, t, width, height);
    this.events = [];
    if (!this.frame) {
      this.sound.rest(); this.strokes.reset(); this.values = null;
      return;
    }
    const c = controls(this.frame);
    this.values = this.routed ? knobs(this.frame, c, this.hands.sources(), this.routing) : c;
    this.events = this.strokes.update(this.frame, t, +$('spectralThreshold').value);
    for (const event of this.events) this.sound.stroke(event.dir);
    this.sound.update(this.values, this.options());
    if (this.routed) this.showKnobs(this.values);
  }
  draw(scale, mirror) {
    if (this.sound) this.view.draw(this.frame, scale, mirror, this.values, this.sound.spec,
      this.sound.note, this.events, this.routed ? this.hands.h : null);
  }
  observation() {
    if (!this.values) return null;
    const { height, span, bright, peak, lean, stretch, energy } = this.values;
    const columns = this.routed ? this.values : { hands_height: height, hands_span: span,
      bright, peak, lean, stretch, energy, speed: this.frame.motion.speed };
    return { version: this.version, ...columns, centroid_hz: centroid(this.sound.spec), note: this.sound.note,
      strokes: this.events.map(e => e.hand + (e.dir > 0 ? ':up' : ':down')).join(' ') };
  }
}
