// web/experiments/spectral-bass/spectral.js: the body → spectrum mapping and the hand strokes.
// Run: node --test tests/spectral_bass.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { Sound, SB } from '../web/experiments/spectral-bass/sound.js';
import { Dictionary } from '../web/experiments/movement-dictionary/measure.js';
import { SP, controls, spectrum, centroid, scaleStep, Strokes, KNOBS, SOURCES, knobs, defaultRouting, volumeGain, lfoHz } from '../web/experiments/spectral-bass/spectral.js';
import { HandOpenness, openness } from '../web/experiments/spectral-bass/hands.js';

// a body facing the camera, world metres (origin at the hips, y down)
const BASE = {
  0: [0, -0.68, -0.1], 7: [0.07, -0.7, 0], 8: [-0.07, -0.7, 0],
  11: [0.18, -0.5, 0], 12: [-0.18, -0.5, 0], 13: [0.22, -0.25, 0], 14: [-0.22, -0.25, 0],
  15: [0.24, 0, 0], 16: [-0.24, 0, 0], 23: [0.1, 0, 0], 24: [-0.1, 0, 0], 25: [0.1, 0.45, 0], 26: [-0.1, 0.45, 0],
};
function frameOf(P) {
  const world = [], image = [];
  for (let i = 0; i < 33; i++) { const p = P[i];
    world.push(p ? { x: p[0], y: p[1], z: p[2] } : null);
    image.push(p ? { x: 0.5 + p[0] * 0.4, y: 0.5 + p[1] * 0.4, visibility: 1 } : { x: 0, y: 0, visibility: 0 }); }
  return { world, image };
}
const with_ = (over) => ({ ...BASE, ...over });
function hold(d, P, t0, secs) { let o; for (let i = 0; i <= secs * 30; i++) { const { image, world } = frameOf(P); o = d.update(image, world, t0 + i / 30); } return o; }
const NEUTRAL = { bright: 0.3, peak: 0.3, lean: 0, stretch: 0, energy: 0 };

test('the spectrum has unit energy whatever the body does', () => {
  for (const c of [NEUTRAL, { ...NEUTRAL, bright: 1, peak: 1 }, { ...NEUTRAL, lean: 1 }, { ...NEUTRAL, lean: -1, stretch: 1 }]) {
    const e = Math.hypot(...spectrum(73.4, c).gains);
    assert.ok(Math.abs(e - 1) < 1e-9, `energy ${e}`);
  }
});

test('hands up: brighter (the centroid rises); hands apart: the peak moves up', () => {
  const d = new Dictionary();
  const down = controls(hold(d, BASE, 0, 0.5));
  const up = controls(hold(d, with_({ 13: [0.22, -0.8, 0], 14: [-0.22, -0.8, 0], 15: [0.2, -1.05, 0], 16: [-0.2, -1.05, 0] }), 1, 0.5));
  assert.ok(down.bright < 0.1 && up.bright > 0.9, `bright ${down.bright} → ${up.bright}`);
  assert.ok(centroid(spectrum(73.4, { ...NEUTRAL, bright: up.bright })) > 2 * centroid(spectrum(73.4, { ...NEUTRAL, bright: down.bright })));
  const wide = controls(hold(d, with_({ 13: [0.45, -0.5, 0], 14: [-0.45, -0.5, 0], 15: [0.72, -0.5, 0], 16: [-0.72, -0.5, 0] }), 2, 0.5));
  assert.ok(wide.peak > 0.9 && down.peak < 0.4, `peak ${down.peak} → ${wide.peak}`);
  assert.ok(spectrum(73.4, { ...NEUTRAL, peak: wide.peak }).fc > 8 * spectrum(73.4, { ...NEUTRAL, peak: down.peak }).fc);
});

test('lean left hollows (even partials fade), lean right keeps the octaves (odd fade); the fundamental stays', () => {
  const L = spectrum(73.4, { ...NEUTRAL, lean: 1 }).gains, R = spectrum(73.4, { ...NEUTRAL, lean: -1 }).gains;
  const even = g => g.filter((_, i) => (i + 1) % 2 === 0).reduce((s, x) => s + x * x, 0);
  assert.ok(even(L) < 0.02, `even energy leaning left ${even(L)}`);
  const N = spectrum(73.4, NEUTRAL).gains, oddUp = g => g.filter((_, i) => i > 0 && (i + 1) % 2 === 1).reduce((s, x) => s + x * x, 0);
  assert.ok(even(R) >= even(N) && oddUp(R) < 0.2 * oddUp(N), `leaning right: even ${even(R)} (upright ${even(N)}), odd above 1 ${oddUp(R)} (upright ${oddUp(N)})`);
  assert.ok(L[0] > 0.3 && R[0] > 0.3);
});

test('the spine curve stretches the partials sharp', () => {
  const f = spectrum(73.4, { ...NEUTRAL, stretch: 1 }).freqs;
  assert.ok(f[0] / 73.4 < 1.001 && f[19] / (73.4 * 20) > 1.1, `partial 20 ratio ${f[19] / (73.4 * 20)}`);
});

test('the note steps through D dorian and stays in range', () => {
  assert.equal(scaleStep(38, 1), 40); assert.equal(scaleStep(40, 1), 41); assert.equal(scaleStep(38, -1), 36);
  assert.equal(scaleStep(SP.high, 1), SP.high); assert.equal(scaleStep(SP.low, -1), SP.low);
});

test('a hand stroke up and then down steps once each; a sideways sweep does not', () => {
  const d = new Dictionary(), s = new Strokes();
  let t = 0; const run = (P, secs) => { const ev = []; for (let i = 0; i < secs * 30; i++) { t += 1 / 30; const { image, world } = frameOf(P(i / (secs * 30))); ev.push(...s.update(d.update(image, world, t), t)); } return ev; };
  run(() => BASE, 0.5);
  const up = run(u => with_({ 15: [0.24 + 0.1 * u, -0.9 * u, 0] }), 0.25);               // the left wrist up 0.9 m in a quarter second
  assert.deepEqual(up.map(e => [e.hand, e.dir]), [['left', 1]]);
  run(() => with_({ 15: [0.34, -0.9, 0] }), 0.6);
  const down = run(u => with_({ 15: [0.34 - 0.1 * u, -0.9 + 0.9 * u, 0] }), 0.25);
  assert.deepEqual(down.map(e => [e.hand, e.dir]), [['left', -1]]);
  run(() => BASE, 0.6);
  const side = run(u => with_({ 16: [-0.24 - 0.8 * u, -0.1 * u, 0] }), 0.25);            // a sideways sweep
  assert.equal(side.length, 0);
});

test('knobs follow their routed pose only; ⇄ reverses; held knobs sit on their slider', () => {
  const d = new Dictionary();
  const f = hold(d, with_({ 13: [0.22, -0.8, 0], 14: [-0.22, -0.8, 0], 15: [0.2, -1.05, 0], 16: [-0.2, -1.05, 0] }), 0, 0.5);   // hands up
  const c = controls(f), H = { openL: 0.2, openR: 0.9, openMax: 0.9 }, R = defaultRouting();
  let k = knobs(f, c, H, R);
  assert.equal(Object.keys(k).length, KNOBS.length);
  assert.ok(k.bright > 0.9 && Math.abs(k.volume - 0.9) < 1e-9 && Math.abs(k.sub - 0.3) < 1e-9);
  R.bright = { src: 'handsUp', inv: true }; R.volume = { src: 'openL' }; R.sub = { src: 'fixed', value: 0.7 };
  k = knobs(f, c, H, R);
  assert.ok(k.bright < 0.1 && Math.abs(k.volume - 0.2) < 1e-9 && Math.abs(k.sub - 0.7) < 1e-9);
  for (const [id, , src] of KNOBS) assert.ok(src === 'fixed' || SOURCES[src], `${id} → ${src}`);
});

test('volume is in dB (−36 → 0) and off at the bottom; the LFO rate is logarithmic', () => {
  assert.equal(volumeGain(0), 0); assert.equal(volumeGain(1), 1);
  assert.ok(Math.abs(20 * Math.log10(volumeGain(0.5)) + 18) < 1e-9);
  assert.ok(Math.abs(lfoHz(0) - 0.25) < 1e-9 && Math.abs(lfoHz(1) - 8) < 1e-9 && Math.abs(lfoHz(0.5) - Math.sqrt(2)) < 1e-9);
});

test('hand openness: a fist reads near 0, an open palm near 1, on a log scale', () => {
  // a hand in its own frame: wrist at 0, knuckles 1 out, fingertips at r × the knuckles
  const hand = r => { const L = Array.from({ length: 21 }, () => ({ x: 0, y: 0, z: 0 }));
    [[5, 8], [9, 12], [13, 16], [17, 20]].forEach(([m, t], i) => { const x = (i - 1.5) * 0.25;
      L[m] = { x, y: -1, z: 0 }; L[t] = { x: x * r, y: -r, z: 0 }; }); return L; };
  assert.ok(openness(hand(1.0)).open < 0.05);
  assert.ok(openness(hand(2.0)).open > 0.95);
  const mid = openness(hand(Math.sqrt(1.05 * 1.9))).open;
  assert.ok(Math.abs(mid - 0.5) < 0.02, `geometric middle reads ${mid}`);
});

test('Classic matches the original fixed resonance response at D2', () => {
  // Golden values from experiments/spectral-bass at 041d3d3.
  const c = { bright: 0.7, peak: 0.32, lean: -0.2, stretch: 0.6, energy: 0.8 };
  const sp = spectrum(73.41619197935188, c, 'classic');
  const gains = [0.5350354168306953, 0.2959520390729991, 0.3320507952150587,
    0.1073068555916788, 0.02338108576246522, 0.011812717625994446];
  [0, 1, 2, 7, 23, 47].forEach((i, j) => assert.ok(Math.abs(sp.gains[i] - gains[j]) < 1e-12));
  assert.ok(Math.abs(centroid(sp) - 266.58235415227654) < 1e-9);
  assert.notDeepEqual(sp.gains, spectrum(73.41619197935188, c).gains);
});

test('Routed reads fresh 3D openness, holds a lost hand for one second, then opens', () => {
  const hands = new HandOpenness();
  const points = Array.from({ length: 21 }, () => ({ x: 0, y: 0, z: 1 }));
  points[0].z = 0;
  for (let i = 0; i < 30; i++) hands.observe('left', points, i / 30);
  const held = hands.sources().openL;
  assert.ok(held < 0.001);
  hands.observe('left', null, 1.9);
  assert.equal(hands.sources().openL, held);
  for (let i = 60; i < 150; i++) hands.observe('left', null, i / 30);
  assert.ok(hands.sources().openL > 0.99);
  assert.equal(hands.sources().openR, 1);
});


for (const version of ['classic', 'routed']) {
  test(version + ' lands a late-lookahead stroke on the next eighth and cancels on Stop', t => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const sound = new Sound(version), notes = [];
    sound.onNote = (note, dir, time) => notes.push([note, dir, time]);
    sound.ctx = { currentTime: 0.1 };
    sound.gridStart = 0.1; sound.quantise = false;
    sound.stroke(1);
    const beat = 0.1 + 60 / SB.bpm / 2;
    sound.ctx.currentTime = beat - 0.04;
    sound.quantise = true; sound.stroke(1);
    assert.deepEqual(notes, [[40, 1, 0.1]]);
    sound.ctx.currentTime = beat; t.mock.timers.tick(41);
    assert.deepEqual(notes[1], [41, 1, beat]);
    sound.ctx.currentTime += 0.01;
    sound.stroke(-1); assert.equal(sound.pending.length, 1);
    sound.stop(); t.mock.timers.tick(500);
    assert.equal(sound.pending.length, 0); assert.equal(notes.length, 2);
  });
}
