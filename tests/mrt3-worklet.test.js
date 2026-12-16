const assert = (ok, message) => { if (!ok) throw new Error(message); };
const constant = (size, value) => new Float32Array(size).fill(value);

// Exercise the shipped processor with deterministic render quanta and a clock
// that starts partway through a performance. Transfer detaches the real buffer.
function harness(source, rate) {
  const sent = [];
  class Processor {
    constructor() {
      this.port = {
        postMessage(data, transfer) { sent.push(structuredClone(data, {transfer})); }
      };
    }
  }
  let Capture;
  const register = (name, cls) => { if (name === 'd2m-mrt3-capture') Capture = cls; };
  const install = new Function('AudioWorkletProcessor', 'registerProcessor', 'sampleRate',
    'let currentTime;\n' + source + '\nreturn t => { currentTime = t; };');
  const setTime = install(Processor, register, rate);
  const capture = new Capture();
  let position = 0;
  return {
    sent,
    message(type, epoch) { capture.port.onmessage({data: {type, epoch}}); },
    render(size, channels = []) {
      setTime(2 + position / rate);
      const output = [constant(size, 1), constant(size, 1)];
      const running = capture.process([channels], [output]);
      assert(output.every(c => c.every(v => v === 0)), 'capture must never monitor input');
      position += size;
      return running;
    }
  };
}

function checkRate(source, rate) {
  const h = harness(source, rate);
  const signal = t => 0.2 * Math.sin(2 * Math.PI * 997 * t);
  let count = 0;
  for (let n = 0; n < rate * 2 + 1; n += 128) {
    const left = Float32Array.from({length: 128}, (_, i) => signal((n + i) / rate));
    h.render(128, [left, left.map(v => -v)]);
    for (const {samples, time, sequence, audible, epoch} of h.sent.splice(0)) {
      assert(samples.length === 3840 && audible, 'expected one stereo frame of tone');
      assert(sequence === count && epoch === 0, 'ordered capture');
      assert(Math.abs(time - (2000 + 40 * count)) < 1e-6, 'frame-start clock drift at ' + rate);
      for (let i = 0; i < 1920; i++) {
        const expected = signal((count * 1920 + i) / 48000);
        // Linear interpolation of a 997 Hz tone at ≥32 kHz stays within 0.001.
        assert(Math.abs(samples[2*i] - expected) < 0.001, 'pitch or phase error at ' + rate);
        assert(samples[2*i+1] === -samples[2*i], 'stereo ordering');
      }
      count++;
      h.message('ack');
    }
  }
  assert(count === 50, 'expected 25 frames per second at ' + rate);
}

function checkRouting(source) {
  const h = harness(source, 48000);
  h.render(1920);
  assert(!h.sent[0].audible && h.sent[0].samples.every(v => v === 0), 'unconnected silence');
  h.render(1920, [constant(1920, 0.0011), constant(1920, 0)]);
  assert(!h.sent[1].audible, 'gate uses the full stereo RMS');
  h.render(1920, [constant(1920, 0.0011)]);
  assert(h.sent[2].audible && h.sent[2].samples.every(v => v > 0.001), 'mono duplication');
  h.render(1920, [constant(1920, 1.7), constant(1920, -1.3)]);
  assert(h.sent[3].samples.every((v, i) => v === (i % 2 ? -1 : 1)), 'clamp summed inputs');
  for (let i = 0; i < 100; i++) h.render(1920);
  h.render(960, [constant(960, 1)]);
  h.message('reset', 2);
  h.render(1920);
  assert(h.sent.length === 4, 'reset cannot bypass outstanding message bound');
  h.message('ack');
  h.render(1920);
  const resumed = h.sent[4];
  assert(resumed.sequence === 105 && resumed.epoch === 2 && !resumed.audible,
    'resume with current audio and discard the partial old frame');
  assert(Math.abs(resumed.time - 6220) < 1e-6, 'reset and drops preserve audio clock');
  h.message('stop');
  assert(!h.render(1920) && h.sent.length === 5, 'stop ends processing');
}

async function checkBrowserGraph() {
  const ctx = new OfflineAudioContext(2, 3 * 1920, 48000);
  await ctx.audioWorklet.addModule('/live/mrt3-worklet.js');
  const capture = new AudioWorkletNode(ctx, 'd2m-mrt3-capture', {
    numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2]
  });
  const frame = new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('no MRT3 worklet output')), 3000);
    capture.port.onmessage = ({data}) => { clearTimeout(timeout); resolve(data); };
  });
  for (const value of [0.75, 0.5]) {
    const input = ctx.createConstantSource();
    input.offset.value = value;
    input.connect(capture);
    input.start();
  }
  capture.connect(ctx.destination);
  const [rendered, first] = await Promise.all([ctx.startRendering(), frame]);
  assert(first.time === 0 && first.samples.every(x => x === 1), 'real graph sums before clipping');
  assert([0, 1].every(i => rendered.getChannelData(i).every(v => v === 0)), 'silent destination');
  capture.disconnect();
  capture.port.close();
}

export async function runMrt3WorkletTests() {
  const source = await (await fetch('/live/mrt3-worklet.js')).text();
  for (const rate of [32000, 44100, 48000, 96000]) checkRate(source, rate);
  checkRouting(source);
  await checkBrowserGraph();
  return 'MRT3 stereo capture, 32/44.1/48/96 kHz, clock, RMS, summing, backpressure, reset and stop';
}
