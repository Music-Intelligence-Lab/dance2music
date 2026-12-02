// The Duet in the live app: two sung string lines, one per hand, and no harmony.
//
// The engine is the String Octave experiment's (../experiments/string-octave/):
// its analyzer reads the body one frame at a time, its arranger writes the two
// lines, its player sounds them on recorded strings. Nothing of it is copied
// here, and it is imported when the mode is first used, so the app still loads
// where that folder is not served.
//
//   duet.start(ctx, dest)      load (once); a player on the app's AudioContext, its output into `dest`
//   duet.frame(landmarks, world, W, H, ms, hands)     one tracked frame → analyzer → arranger → player
//   duet.setMidi(send, how)    also (send: bytes => …), or no longer (null), as MIDI: the upper line on channel 1,
//                              the lower on 3. how: 'notes' (slurred notes, any instrument) or 'bend' (one note a
//                              bow and the pitch curve as pitch bend; the instrument's bend range must be ± 24)
//   duet.idle()                the lines fall silent until the next frame
//   duet.stop()                the lines end
const ENGINE = new URL('../experiments/string-octave/', import.meta.url).href;
const MIX = { master: 0.6, reverb: 0.9 };             // the experiment page's levels (0.85, 0.9), less the 3.4 dB the app's limiter adds to everything
const LONG = 36000;                                   // frames (20 minutes at 30 a second) after which the score starts over
const EPS = 0.004;                                    // a line quieter than this is silent (song.js)
const NOTE = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
const noteName = m => NOTE[((Math.round(m) % 12) + 12) % 12] + (Math.floor(Math.round(m) / 12) - 1);

// The app's hand tracker (hands.js) as the engine reads hands: [left, right],
// each null (not read on this frame) or [fist, palm, curl, open]. Outside the
// instrument mode its L is the hand at pose landmark 15, the performer's own
// left, whether or not the picture is shown mirrored. With tracking off: null,
// and every hand counts as open.
export function handsOf(hands, ms) {
  if (!hands || hands.mode === 'off') return null;
  const one = h => (h && h.seen && h.lastSeen >= ms / 1000 - 1e-6
    ? [h.rawG === 'Closed_Fist' ? h.rawScore : 0, h.rawG === 'Open_Palm' ? h.rawScore : 0, 0, 0] : null);
  return [one(hands.L), one(hands.R)];
}

export class Duet {
  constructor() { this.engine = null; this.samples = null; this.player = null; this.an = null; this.arr = null; this.score = null; this.gen = 0; this.long = LONG; }

  // the engine's modules and its list of recordings; rejects where the experiment's folder is missing
  load() {
    return this.engine ||= (async () => {
      const [a, r, s, v, m] = await Promise.all(['analyze', 'arrange', 'sampler', 'versions', 'midi'].map(x => import(ENGINE + x + '.js')));
      this.samples = await new s.Samples(ENGINE + 'samples/').init();
      return { Analyzer: a.Analyzer, Arranger: r.Arranger, DEFAULTS: r.DEFAULTS, Player: s.Player, paramsOf: v.paramsOf, MidiOut: m.MidiOut, MIDI_OPTS: m.MIDI_OPTS };
    })().catch(error => { this.engine = null; throw error; });
  }

  // ctx: the app's AudioContext; dest: the node of the app's mix the lines join. Resolves to false when a
  // stop() or another start() came first.
  async start(ctx, dest, progress = () => {}) {
    this.stop(); const mine = this.gen;
    const E = await this.load(), params = { ...E.DEFAULTS, ...E.paramsOf('duet') }, all = this.samples.all(params);
    // decoded on an offline context of the same rate: the app closes its own context at every Stop
    if (all.some(e => !this.samples.ready || !this.samples.get(ctx, e)))
      await this.samples.load(new OfflineAudioContext(2, 1, ctx.sampleRate), all, (d, n) => progress(`loading the strings ${d}/${n}`));
    if (mine !== this.gen || ctx.state === 'closed') return false;
    const player = new E.Player(ctx, this.samples, MIX);
    player.tap.disconnect(ctx.destination); player.tap.connect(dest);      // the player wires itself to the speakers; here it joins the app's mix
    this.attach(E, player, params); return true;
  }
  attach(E, player, params = { ...E.DEFAULTS, ...E.paramsOf('duet') }) { this.E = E; this.player = player; this.params = params; this.an = null; this.setMidi(this.midiSend, this.midiHow); }

  // The lines as MIDI too (the experiment's own sender, through the app's MIDI output), or not (send: null).
  // Asked before the engine is loaded, it takes effect when the lines start.
  setMidi(send = null, how = 'notes') {
    this.midiSend = send; this.midiHow = how;
    if (!this.E || !this.E.MidiOut) return;
    if (this.midi) { this.midi.stop(); this.midi.port = null; }               // what is sounding ends, on the old route
    if (!send) return;
    this.E.MIDI_OPTS.song = how === 'bend' ? 'bend' : 'notes';
    this.midi = this.midi || new this.E.MidiOut();
    // the sender asks for some messages a little later (the end of a slurred note, the note-offs of a stop)
    this.midi.port = { send: (bytes, when) => { const wait = when ? when - performance.now() : 0; if (wait > 2) setTimeout(() => send([...bytes]), wait); else send([...bytes]); } };
    if (this.score) { this.midi.liveStart(this.score); this.midi.live.next = this.score.notes.length; }       // from now on: not the notes already played
  }

  // a new score: at the start, after idle(), when the picture changes size, and when the score has grown long
  fresh(W, H, ms) {
    this.an = new this.E.Analyzer(W, H, 'duet'); this.arr = new this.E.Arranger(this.an, this.params);
    this.score = this.arr.score; this.t0 = ms; this.player.liveStart(this.score);
    if (this.midi && this.midi.port) this.midi.liveStart(this.score);
  }
  resting() { const C = this.score.curves, i = this.an.n - 1; return !(C.amp1[i] > EPS) && !(C.amp2[i] > EPS); }

  // landmarks, world: the pose model's 33 landmarks of this frame ({x, y, visibility} on the picture; {x, y, z}
  // in metres), or nothing when nobody is seen. ms: a rising clock. hands: the app's hand tracker.
  frame(landmarks, world, W, H, ms, hands = null) {
    if (!this.player) return;
    if (!this.an || this.an.W !== W || this.an.H !== H || (this.an.n >= this.long && this.resting())) this.fresh(W, H, ms);
    const body = landmarks && world && landmarks.length === 33 && world.length === 33, t = (ms - this.t0) / 1000;
    const i = this.an.push(body ? landmarks.map(p => [p.x, p.y, p.visibility ?? 0]) : null, body ? world.map(p => [p.x, p.y, p.z]) : null,
      t, body ? handsOf(hands, ms) : null);
    this.arr.step(i); this.player.liveFrame(i, t);
    if (this.midi && this.midi.port) this.midi.liveFrame(i, t);
  }

  // the notes the lines are on now, the upper line first ('·': at rest)
  label() {
    if (!this.an || !this.an.n) return '·  ·';
    const C = this.score.curves, i = this.an.n - 1;
    return [1, 2].map(k => (C['amp' + k][i] > EPS ? noteName(C['pitch' + k][i]) : '·')).join('  ');
  }

  // no frames are coming (the page is hidden): silence; the next frame starts a new score
  idle() { if (this.player) this.player.stop(); if (this.midi) this.midi.stop(); this.an = null; }

  stop() {
    this.gen++; const p = this.player; this.player = null; this.an = this.arr = this.score = null;
    if (this.midi) this.midi.stop();
    if (!p) return;
    p.stop();                                                    // the lines end; the hall rings out, then the player is let go
    if (p.tap) setTimeout(() => { try { p.tap.disconnect(); } catch (e) {} }, 4000);
  }
}

export const duet = new Duet();
