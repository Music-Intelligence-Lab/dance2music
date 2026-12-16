// Runs inside the Live session initialized by mrt3-browser.js. Observe the
// captured signal at MRT3's input, including the actual instrument faders.
import {PianoPlayer} from '../web/live/piano.js';
import {INSTRUMENTS} from '../web/live/scene/instruments.js';

function assert(ok, message) {
  if (!ok) throw new Error(message + ' (peak ' + globalThis.signal + ', state ' + globalThis.backing.state + ')');
}

function choose(id, value) {
  const select = document.getElementById(id);
  select.value = value;
  assert(select.value === value, id + ' missing ' + value);
  select.dispatchEvent(new Event('change', {bubbles: true}));
}

async function frames(n) {
  const target = globalThis.blocks + n, deadline = performance.now() + 4000;
  while (globalThis.blocks < target) {
    assert(performance.now() < deadline, 'MRT3 capture stalled');
    await new Promise(resolve => setTimeout(resolve, 10));
  }
}

async function hear(name, trigger) {
  globalThis.signal = 0;
  const outputs = globalThis.outputs;
  trigger?.();
  await frames(5);
  assert(globalThis.signal > .002, 'No captured audio from ' + name);
  assert(globalThis.outputs > outputs && globalThis.backing.state === 'playing', 'No MRT3 output for ' + name);
}

async function quiet() {
  await frames(2); // flush the block in progress
  globalThis.signal = 0;
  await frames(2);
  assert(globalThis.signal < .0001, 'An earlier voice or the accompaniment leaked into capture');
}

function setGain(node, value) {
  node.gain.cancelScheduledValues(0);
  node.gain.value = value;
}

async function testScenes(engine) {
  for (const shape of ['cube', 'sphere', 'cylinder', ...Object.keys(INSTRUMENTS)]) {
    await quiet();
    await hear(shape, () => {
      const now = performance.now();
      const voice = engine.touchObject({timestamp_ms: now, effect_timestamp_ms: now,
        generation: 1, object_id: 0, shape, instrument: INSTRUMENTS[shape] ? shape : undefined});
      assert(voice, 'Contact refused for ' + shape);
    });
    for (const stop of [...engine.objectVoices]) stop();
  }
}

async function testPiano(engine) {
  // The real player and listening controls use a deterministic sample so the
  // note can be distinguished from movement and backing in the same block.
  const piano = new PianoPlayer(engine), rate = engine.ctx.sampleRate;
  const sample = engine.ctx.createBuffer(1, rate * 2, rate);
  const wave = sample.getChannelData(0);
  for (let i = 0; i < wave.length; i++) wave[i] = .2 * Math.sin(2 * Math.PI * 1000 * i / rate);
  piano.buffers = new Map([[60, sample]]);
  const body = globalThis.tone(engine.bus, 200);
  const epoch = {session: 1, generation: 1, source: 'fixture'};
  try {
    piano.setListening('piano-only');
    await frames(4);
    await quiet();
    await hear('Floor Piano', () => {
      assert(piano.event({...epoch, key_id: 0, type: 'piano-note-on', midi: 60}, epoch), 'Piano note refused');
    });
    assert(globalThis.frequencies[4] > .05 && globalThis.frequencies[0] < .001, 'Piano only leaked movement');
    piano.setListening('piano-body');
    await frames(5);
    assert(globalThis.frequencies[4] > .05 && globalThis.frequencies[0] > .05, 'Piano + body omitted a source');
  } finally {
    body.value = 0;
    piano.setListening('piano-body', false);
    piano.dispose();
  }
}

async function testMrt2(engine) {
  const generated = globalThis.tone(engine.magentaTracking, 1000);
  globalThis.liveTone.value = .1;
  try {
    for (const [dry, scene] of [[1, 0], [.3, .7], [0, 1]]) {
      engine.magentaMix(dry, scene, .02);
      await frames(4);
      const [live, , feedback, , mrt2] = globalThis.frequencies;
      assert(Math.abs(live - .1 * dry) < .003 && Math.abs(mrt2 - .1 * scene) < .003,
        'Capture ignored the MRT2 blend ' + dry + '/' + scene);
      assert(feedback < .001 && globalThis.monitor()[2] > .03, 'MRT3 feedback or missing backing');
    }
  } finally {
    generated.value = 0;
    engine.magentaMix(1, 0, .02);
  }
}

export async function runModeTests() {
  const {engine, liveTone} = globalThis;
  liveTone.value = 0;
  engine.bus.gain.value = 1;
  globalThis.gestures = true;
  for (const mode of ['instrument', 'six', 'fingers', 'twofive', 'twofive_alt', 'fixed']) {
    choose('mode', mode);
    await frames(5);
    await hear(mode);
  }
  choose('mode', 'spectral');
  for (const version of ['classic', 'routed']) {
    choose('spectralVersion', version);
    await frames(5);
    await hear('Spectral Bass ' + version);
  }
  globalThis.gestures = false;
  choose('mode', 'six');
  // Isolate individual transient voices. Remove the previous chord's reverb tail.
  const controls = [engine.wet, engine.dry, engine.dlevel, engine.inst, engine.layers.pad,
    engine.layers.bass, engine.layers.plucks, engine.layers.wind, engine.layers['wind tuned']];
  const saved = controls.map(node => node.gain.value);
  try {
    controls.forEach((node, i) => setGain(node, i >= 1 && i <= 3 ? 1 : 0));
    await quiet();
    await hear('body percussion', () => engine.hit('kick', engine.ctx.currentTime + .005, 1));
    for (const stop of [...engine.movementVoices]) stop();
    await testScenes(engine);
    await testPiano(engine);
    await testMrt2(engine);
  } finally {
    engine.bus.gain.value = 0;
    liveTone.value = .1;
    controls.forEach((node, i) => setGain(node, saved[i]));
    choose('mode', 'six');
  }
  return 'PASS all Harmony modes, both Spectral Bass versions, body percussion, 3D voices, Floor Piano and MRT2 blend';
}
