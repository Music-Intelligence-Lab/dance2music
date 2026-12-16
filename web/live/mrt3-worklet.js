// The caller sums the selected, pre-master Live and DAW buses into this input.
// Stay connected to the destination for its audio clock, always output silence.
const targetRate = 48000;
const frameSamples = 1920;
const maxPending = 4;
const audiblePower = 1e-6; // −60 dBFS RMS, as in native/mrt3/reference.py

function clip(value) {
  return Number.isFinite(value) ? Math.max(-1, Math.min(1, value)) : 0;
}

class Mrt3Capture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.running = true;
    this.sequence = 0;
    this.pending = 0;
    this.samples = new Float32Array(frameSamples * 2);
    this.reset(0);
    this.port.onmessage = ({data}) => {
      if (data.type === 'ack') this.pending = Math.max(0, this.pending - 1);
      if (data.type === 'reset') this.reset(data.epoch);
      if (data.type === 'stop') this.running = false;
    };
  }

  reset(epoch) {
    // Old messages are still outstanding until acknowledged by the main thread.
    this.epoch = epoch;
    this.phase = this.used = this.energy = 0;
    this.lastLeft = this.lastRight = 0;
  }

  send() {
    const sequence = this.sequence++;
    if (this.pending < maxPending) {
      const samples = this.samples;
      const audible = this.energy >= samples.length * audiblePower;
      this.pending++;
      this.port.postMessage(
        {samples, time: this.time, sequence, audible, epoch: this.epoch}, [samples.buffer]
      );
      this.samples = new Float32Array(frameSamples * 2);
    }
    // Drop whole frames on stalls. Sequence gaps preserve their place in time.
    this.used = this.energy = 0;
  }

  process(inputs, outputs) {
    const output = outputs[0];
    for (const channel of output) channel.fill(0);
    if (!this.running) return false;
    const left = inputs[0]?.[0];
    const right = inputs[0]?.[1] ?? left;
    for (let i = 0; i < output[0].length; i++) {
      const l = left?.[i] ?? 0;
      const r = right?.[i] ?? 0;
      // Phase is measured in 1/48000ths of an input sample. Keeping the
      // remainder across render quanta avoids drift at rates such as 44.1 kHz.
      while (this.phase <= 0) {
        const offset = this.phase / targetRate;
        if (!this.used) this.time = (currentTime + (i + offset) / sampleRate) * 1000;
        const a = clip(l + offset * (l - this.lastLeft));
        const b = clip(r + offset * (r - this.lastRight));
        this.samples[this.used++] = a;
        this.samples[this.used++] = b;
        this.energy += a * a + b * b;
        if (this.used === this.samples.length) this.send();
        this.phase += sampleRate;
      }
      this.phase -= targetRate;
      this.lastLeft = l;
      this.lastRight = r;
    }
    return true;
  }
}

registerProcessor('d2m-mrt3-capture', Mrt3Capture);
