// web/live/duet.js: the live app's Duet mode, on a synthetic body and without sound.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Duet, handsOf } from '../web/live/duet.js';
import { Analyzer } from '../web/experiments/string-octave/analyze.js';
import { Arranger, DEFAULTS } from '../web/experiments/string-octave/arrange.js';
import { paramsOf } from '../web/experiments/string-octave/versions.js';
import { MidiOut, MIDI_OPTS } from '../web/experiments/string-octave/midi.js';

const E = { Analyzer, Arranger, DEFAULTS, paramsOf };
// what the player is asked to do, in place of the sound
const player = () => ({ starts: 0, frames: 0, stops: 0, liveStart(score) { this.starts++; this.score = score; }, liveFrame() { this.frames++; }, stop() { this.stops++; } });
const playing = () => { const d = new Duet(), p = player(); d.attach(E, p); return [d, p]; };

// The pose model's 33 landmarks of an upright body, all of it in the picture, as the live app gets them: on the
// picture {x, y, visibility} and in metres {x, y, z} (origin at the hips, y down). wl, wr: each wrist below (+) or
// above (−) the shoulders, the hips being at 0.5. Landmark 15 is her left wrist, 16 her right.
function figure(wl, wr) {
  const s = 0.3, oy = 0.2, lm = Array.from({ length: 33 }, () => ({ x: 0.5, y: oy - 0.15 * s, visibility: 0.95 })), wd = Array.from({ length: 33 }, () => ({ x: 0, y: -0.65, z: 0 }));
  const put = (j, x, y, wx, wy) => { lm[j] = { x: 0.5 + x * s, y: oy + y * s, visibility: 0.95 }; wd[j] = { x: wx, y: wy, z: 0 }; };
  put(11, 0.1, 0, 0.18, -0.5); put(12, -0.1, 0, -0.18, -0.5); put(23, 0.07, 0.5, 0.1, 0); put(24, -0.07, 0.5, -0.1, 0);
  put(13, 0.16, 0.5 * wl, 0.25, -0.5 + 0.5 * wl); put(15, 0.18, wl, 0.28, -0.5 + wl);
  put(14, -0.16, 0.5 * wr, -0.25, -0.5 + 0.5 * wr); put(16, -0.18, wr, -0.28, -0.5 + wr);
  for (const [j, y] of [[25, 1.0], [26, 1.0], [27, 1.5], [28, 1.5], [29, 1.55], [30, 1.55], [31, 1.6], [32, 1.6]]) put(j, j % 2 ? 0.07 : -0.07, y, j % 2 ? 0.1 : -0.1, (y - 0.5) * 0.86);
  return [lm, wd];
}
const HANGS = 0.66;                                                   // a hand at her side, below the hips
const wave = (t, every = 2) => 0.2 - 0.9 * (1 - Math.abs(2 * ((t / every) % 1) - 1));   // from under the shoulder to above the head and back
const moving = t => [wave(t + 0.7, 2.6), wave(t)];                    // both hands, each in its own time
// `secs` of frames at 30 a second; wrists(t) → [left, right]; hands(t, ms) → the app's hand tracker, or nothing
function run(d, secs, wrists, hands = () => null, t0 = 0, size = [640, 480]) {
  for (let i = 0; i < secs * 30; i++) { const t = t0 + i / 30, ms = 5000 + 1000 * t; d.frame(...figure(...wrists(t)), ...size, ms, hands(t, ms)); }
}
const line = (d, k) => d.score.notes.filter(n => n.part === 's' + k);
const share = (d, k, a, b) => { let on = 0, n = 0; for (let i = 0; i < d.an.n; i++) if (d.an.t[i] >= a && d.an.t[i] < b) { n++; on += d.score.curves['gate' + k][i]; } return on / n; };

test('the hand tracker is read as the engine wants it: a fresh reading per hand, or nothing', () => {
  assert.equal(handsOf(null, 1000), null);
  assert.equal(handsOf({ mode: 'off', L: { seen: true }, R: { seen: true } }, 1000), null, 'tracking off: every hand counts as open');
  const fist = { seen: true, lastSeen: 1, rawG: 'Closed_Fist', rawScore: 0.9 }, palm = { seen: true, lastSeen: 1, rawG: 'Open_Palm', rawScore: 0.8 };
  assert.deepEqual(handsOf({ mode: 'near', L: fist, R: palm }, 1000), [[0.9, 0, 0, 0], [0, 0.8, 0, 0]], 'left first: the hand at landmark 15');
  assert.deepEqual(handsOf({ mode: 'far', L: { ...fist, lastSeen: 0.96 }, R: { seen: true, lastSeen: 1, rawG: 'None', rawScore: 0.2 } }, 1000), [null, [0, 0, 0, 0]],
    'a hand not read on this frame gives nothing (its last reading is held); one read with no gesture is open');
  assert.deepEqual(handsOf({ mode: 'far', L: { seen: false, lastSeen: 1, rawG: 'Closed_Fist', rawScore: 0.9 }, R: palm }, 1000)[0], null);
});

test('two moving hands write two lines, frame by frame, and the player follows', () => {
  const [d, p] = playing();
  d.frame(null, null, 640, 480, 4000); d.frame(undefined, undefined, 640, 480, 4033);     // nobody yet: nothing breaks
  run(d, 16, moving);
  assert.equal(p.starts, 1); assert.equal(p.frames, 2 + 16 * 30); assert.equal(p.score, d.score);
  assert.ok(line(d, 1).length >= 4 && line(d, 2).length >= 4, `both lines have notes (${line(d, 1).length}, ${line(d, 2).length})`);
  assert.ok(Math.min(...line(d, 2).map(n => n.midi)) < Math.min(...line(d, 1).map(n => n.midi)), 'the second line lies under the first');
  assert.equal(d.score.mode, 'song'); assert.equal(d.score.chords.length, 0, 'and there is no harmony');
  assert.match(d.label(), /^(·|[A-G][♯♭]?\d)  (·|[A-G][♯♭]?\d)$/);
  assert.ok(d.an.t[0] === 0 && Math.abs(d.an.dur - (1 + 16 - 1 / 30)) < 0.01, 'the score runs on its own clock, from the first frame');
});

test('her right hand (landmark 16) is the upper line, her left the lower', () => {
  const [r] = playing(); run(r, 12, t => [HANGS, wave(t)]);
  assert.ok(line(r, 1).length >= 4 && line(r, 2).length === 0, `right hand alone: upper line only (${line(r, 1).length}, ${line(r, 2).length})`);
  const [l] = playing(); run(l, 12, t => [wave(t), HANGS]);
  assert.ok(line(l, 2).length >= 4 && line(l, 1).length === 0, `left hand alone: lower line only (${line(l, 1).length}, ${line(l, 2).length})`);
});

test('a fist read by the hand tracker lifts that hand\'s bow; with tracking off the same movement sounds', () => {
  const tracker = (t, ms) => ({ mode: 'near', L: { seen: true, lastSeen: ms / 1000, rawG: 'Open_Palm', rawScore: 0.9 },
    R: { seen: true, lastSeen: ms / 1000, rawG: t >= 6 && t < 11 ? 'Closed_Fist' : 'Open_Palm', rawScore: 0.9 } });
  const [d] = playing(); run(d, 16, moving, tracker);
  assert.ok(d.an.hasHands && d.an.sig.fistR[30 * 8] > 0.8 && d.an.sig.fistL[30 * 8] < 0.05);
  assert.ok(share(d, 1, 1, 6) > 0.6, `open: the upper line sounds (${share(d, 1, 1, 6).toFixed(2)} of the time)`);
  assert.equal(share(d, 1, 6.5, 11), 0, 'her right hand closed: the upper line is silent');
  assert.ok(share(d, 2, 6.5, 11) > 0.6, 'the lower line carries on');
  assert.ok(share(d, 1, 11.5, 16) > 0.6, 'and the upper line returns when the hand opens');
  const [o] = playing(); run(o, 16, moving, () => ({ mode: 'off', L: { seen: true }, R: { seen: true } }));
  assert.ok(!o.an.hasHands && share(o, 1, 6.5, 11) > 0.6, 'tracking off: no fist is ever read');
});

test('a new score starts when the picture changes size, after idle(), and once a long one comes to rest', () => {
  const [d, p] = playing();
  run(d, 2, moving); run(d, 2, moving, undefined, 2, [1280, 720]);
  assert.equal(p.starts, 2); assert.equal(d.an.W, 1280); assert.equal(d.an.n, 60);
  d.idle(); assert.equal(p.stops, 1); assert.equal(d.label(), '·  ·');
  run(d, 2, moving, undefined, 4, [1280, 720]); assert.equal(p.starts, 3); assert.equal(d.an.n, 60);
  d.long = 90;                                              // (20 minutes in the app)
  run(d, 4, moving, undefined, 6, [1280, 720]);
  assert.equal(p.starts, 3, 'not while a line sounds'); assert.equal(d.an.n, 180);
  run(d, 6, () => [HANGS, HANGS], undefined, 10, [1280, 720]);
  assert.equal(p.starts, 4, 'both hands at rest: the score starts over'); assert.ok(d.an.n < 180);
  d.stop(); assert.equal(d.player, null); assert.equal(d.score, null);
  d.frame(...figure(0, 0), 1280, 720, 99000);              // a frame after the end is ignored
  assert.equal(p.frames, 2 * 60 + 60 + 120 + 180);
});

test('with a MIDI route the lines go out on channels 1 and 3, only from then on, and every note is closed when it ends', async () => {
  const d = new Duet(), p = player(), sent = [], later = ms => new Promise(r => setTimeout(r, ms));
  d.attach({ ...E, MidiOut, MIDI_OPTS }, p);
  run(d, 4, moving); const before = d.score.notes.length;                 // already singing in the browser
  assert.equal(sent.length, 0);
  d.setMidi(b => sent.push(b), 'notes'); run(d, 12, moving, () => null, 4);
  const ons = sent.filter(b => (b[0] & 0xf0) === 0x90), written = d.score.notes.length - before;
  assert.deepEqual([...new Set(ons.map(b => (b[0] & 15) + 1))].sort(), [1, 3], 'upper line on channel 1, lower on channel 3');
  assert.ok(ons.length >= 6 && ons.length <= written, `the notes written since (${ons.length} of ${written}), not the earlier ones`);
  assert.ok(sent.some(b => (b[0] & 0xf0) === 0xB0 && b[1] === 11) && sent.some(b => (b[0] & 0xf0) === 0xB0 && b[1] === 1), 'loudness and vibrato go out');
  assert.ok(!sent.some(b => (b[0] & 0xf0) === 0xE0), 'no pitch bend with slurred notes');
  d.setMidi(null); await later(260);
  const open = new Map(); for (const b of sent) { const k = (b[0] & 15) + ':' + b[1]; if ((b[0] & 0xf0) === 0x90) open.set(k, 1); if ((b[0] & 0xf0) === 0x80) open.delete(k); }
  assert.equal(open.size, 0, 'no note is left sounding');
  const n = sent.length; run(d, 2, moving, () => null, 16); await later(60); assert.equal(sent.length, n, 'and nothing more is sent');
  d.setMidi(b => sent.push(b), 'bend'); run(d, 8, moving, () => null, 18);
  assert.ok(sent.slice(n).some(b => (b[0] & 0xf0) === 0xE0), 'as bows with pitch bend when asked');
  d.stop(); await later(260);
  for (const b of sent.slice(n)) { const k = (b[0] & 15) + ':' + b[1]; if ((b[0] & 0xf0) === 0x90) open.set(k, 1); if ((b[0] & 0xf0) === 0x80) open.delete(k); }
  assert.equal(open.size, 0, 'stopping closes them too'); MIDI_OPTS.song = 'notes';
});
