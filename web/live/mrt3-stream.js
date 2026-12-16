// The helper echoes each input header. Google's A2A content lead is measured
// from the beginning of that audio frame, on the AudioContext clock.
const RATE = 48000, FRAMES = 1920, BYTES = 32 + FRAMES * 8;
const MAGIC = 0x334d3244; // D2M3, little endian
const MAX_PENDING = 4;    // 160 ms, within the 200 ms remaining after capture
const FADE = .04;

function ramp(gain, target, now) {
  if (gain.cancelAndHoldAtTime) gain.cancelAndHoldAtTime(now);
  else {
    gain.cancelScheduledValues(now);
    gain.setValueAtTime(gain.value, now);
  }
  gain.linearRampToValueAtTime(target, now + FADE);
}

export class Mrt3Stream {
  constructor(engine, settings, notify) {
    this.engine = engine;
    this.ctx = engine.ctx;
    this.settings = settings;
    this.notify = notify;
    this.session = crypto.getRandomValues(new Uint32Array(1))[0] || 1;
    this.generation = 1;
    this.abort = new AbortController();
    this.pending = new Map();
    this.scheduled = new Set();
    this.epoch = this.revision = 0;
    this.deadlines = [];
    this.closed = this.ready = this.started = this.playing = false;
    this.opened = performance.now();
  }

  async open() {
    try {
      this.timer = setInterval(() => this.watch(), 1000);
      const response = await fetch('/magenta/mrt3/status', {
        headers: {'X-D2M-Local': '1'}, signal: this.abort.signal, cache: 'no-store',
      });
      if (!response.ok) throw new Error('Use the local Live server or Mac launcher.');
      const status = await response.json();
      if (this.closed) return;
      if (status.busy) return this.notify('busy', {});
      if (!status.ready) throw new Error(status.message || 'Prepare MRT3 with python live.py --offline.');
      // Omit local filesystem paths and the session secret from recordings.
      const {upstream, models, manifest_sha256, catalog_sha256, helper_sha256} = status.provenance || {};
      this.notify('model', {upstream, models, manifest_sha256, catalog_sha256, helper_sha256});
      await this.ctx.audioWorklet.addModule(new URL('./mrt3-worklet.js', import.meta.url));
      if (this.closed) return;
      const capture = this.capture = new AudioWorkletNode(this.ctx, 'd2m-mrt3-capture', {
        channelCount: 2, channelCountMode: 'explicit', outputChannelCount: [2],
      });
      capture.connect(this.ctx.destination); // The processor's output is always silent.
      capture.onprocessorerror = () => this.fail('Audio capture stopped.');
      capture.port.onmessage = ({data}) => {
        if (this.closed) return;
        capture.port.postMessage({type: 'ack'});
        if (this.ready && data.epoch === this.epoch) this.input(data);
      };
      this.output = this.ctx.createGain();
      this.output.gain.value = 0;
      this.output.connect(this.engine.master);
      const query = new URLSearchParams({model: 'base', session: this.session,
        generation: this.generation, token: status.token});
      const socket = this.socket = new WebSocket('ws://' + location.host + '/magenta/mrt3/ws?' + query);
      socket.binaryType = 'arraybuffer';
      socket.onmessage = ({data}) => {
        if (this.closed) return;
        try {
          if (data instanceof ArrayBuffer) this.play(data);
          else this.control(JSON.parse(data));
        } catch (error) { this.fail(error.message); }
      };
      socket.onclose = event => {
        if (this.closed) return;
        // Another tab can claim the helper after the status check.
        if (event.code === 1013 && event.reason === 'busy') this.notify('busy', {});
        else this.fail('Local MRT3 helper disconnected.');
      };
    } catch (error) {
      if (!this.closed) this.fail(error.message);
    }
  }

  fail(message, overloaded = false) {
    if (!this.closed) this.notify(overloaded ? 'overload' : 'failure', {message});
  }

  send(type, fields = {}) {
    if (this.socket?.readyState === WebSocket.OPEN) {
      this.socket.send(JSON.stringify({...fields, type, session: this.session, generation: this.generation}));
    }
  }

  steer() {
    if (!this.loaded) return;
    const {role, style} = this.settings;
    this.send('steer', {role, style, revision: ++this.revision});
  }

  control(event) {
    if (event.session !== this.session || event.generation !== this.generation) return;
    if (event.type === 'error') this.fail(event.message);
    if (event.type === 'status' && event.state === 'ready') {
      if (event.lookahead_ms !== 240) throw new Error('Incompatible MRT3 timing. Run offline setup.');
      this.lead = event.lookahead_ms / 1000;
      this.loaded = true;
      this.steer();
    }
    if (event.type === 'steer' && event.state === 'ready' && event.revision === this.revision) {
      this.notify('applied', {style: event.style, role: event.role, revision: event.revision});
      if (!this.ready) {
        this.ready = true;
        this.route();
      }
    }
  }

  route() {
    if (!this.ready) return;
    // A source change invalidates collected samples, model history and all
    // pending scheduled music. Never disconnect an instrument's monitor.
    if (this.epoch) this.send('reset-input');
    this.capture.port.postMessage({type: 'reset', epoch: ++this.epoch});
    this.pending.clear();
    this.deadlines.length = 0;
    this.started = false;
    this.quiet = 0;
    this.playing = false;
    this.level();
    this.flush();
    for (const bus of this.inputs || []) bus.disconnect(this.capture);
    this.inputs = [];
    if (this.settings.source !== 'daw') this.inputs.push(this.engine.liveMix);
    if (this.settings.source !== 'live') this.inputs.push(this.engine.dawReturn);
    for (const bus of this.inputs) bus.connect(this.capture);
    this.notify('waiting');
  }

  setPlaying(playing) {
    if (this.playing === playing) return;
    this.playing = playing;
    this.level();
    this.notify(playing ? 'playing' : 'waiting');
  }

  level() {
    if (this.output) ramp(this.output.gain, this.playing ? 10 ** (this.settings.level / 20) : 0,
      this.ctx.currentTime);
  }

  input({samples, time, sequence, audible}) {
    if (this.socket.readyState !== WebSocket.OPEN) return;
    if (audible) this.started = true;
    if (!this.started) return;
    // Continue conditioning through rests so the stream retains its beat.
    // Fade over frame 51, immediately after 50 complete quiet frames.
    this.quiet = audible ? 0 : this.quiet + 1;
    this.gateOpen = this.settings.silence === 'keep' || this.quiet < 50;
    if (!this.gateOpen) this.setPlaying(false);
    if (this.pending.size >= MAX_PENDING || this.socket.bufferedAmount >= MAX_PENDING * BYTES ||
        time / 1000 + this.lead <= this.ctx.currentTime) {
      this.missed();
      return;
    }
    const packet = new ArrayBuffer(BYTES), view = new DataView(packet);
    view.setUint32(0, MAGIC, true);
    view.setUint32(4, this.session, true);
    view.setUint32(8, this.generation, true);
    view.setUint32(12, sequence, true);
    view.setFloat64(16, time, true);
    view.setUint32(24, RATE, true);
    view.setUint32(28, FRAMES, true);
    new Float32Array(packet, 32).set(samples);
    this.pending.set(sequence, time);
    this.socket.send(packet);
  }

  play(packet) {
    if (packet.byteLength !== BYTES) throw new Error('Invalid MRT3 frame length.');
    const header = new DataView(packet);
    const get = offset => header.getUint32(offset, true);
    if (get(4) !== this.session || get(8) !== this.generation) return;
    const sequence = get(12), time = header.getFloat64(16, true);
    this.send('output-ack', {sequence});
    if (!this.pending.has(sequence)) return;
    if (get(0) !== MAGIC || get(24) !== RATE || get(28) !== FRAMES || this.pending.get(sequence) !== time)
      throw new Error('Invalid MRT3 audio header.');
    this.pending.delete(sequence);
    const start = time / 1000 + this.lead;
    if (start <= this.ctx.currentTime || this.scheduled.size >= 8) {
      this.missed();
      return;
    }
    if (!this.gateOpen) return;
    // BufferSource resamples from 48 kHz and schedules to sample precision.
    // Each block uses its original timestamp, so a slow frame cannot add lag.
    const buffer = this.ctx.createBuffer(2, FRAMES, RATE);
    const left = buffer.getChannelData(0), right = buffer.getChannelData(1);
    const pcm = new Float32Array(packet, 32);
    for (let i = 0; i < FRAMES; i++) {
      left[i] = pcm[2*i];
      right[i] = pcm[2*i+1];
    }
    const node = this.ctx.createBufferSource();
    node.buffer = buffer;
    node.connect(this.output);
    node.onended = () => { this.scheduled.delete(node); node.disconnect(); };
    this.scheduled.add(node);
    node.start(start);
    this.setPlaying(true);
  }

  missed() {
    const now = performance.now();
    this.deadlines.push(now);
    this.deadlines = this.deadlines.filter(t => now - t < 5000);
    if (this.deadlines.length >= 12 && now - this.deadlines[0] > 1500)
      this.fail('Audio could not keep up.', true);
  }

  watch() {
    // The bridge has a five-second idle timeout, including during model load.
    this.send('ping');
    if (!this.ready && performance.now() - this.opened > 90000) this.fail('MRT3 load timed out.');
  }

  flush() {
    const end = this.ctx.currentTime + FADE;
    for (const node of this.scheduled) node.stop(end);
    this.scheduled.clear();
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    clearInterval(this.timer);
    this.abort.abort();
    if (this.capture) {
      for (const bus of this.inputs || []) bus.disconnect(this.capture);
      this.capture.port.postMessage({type: 'stop'});
      this.capture.port.close();
      this.capture.disconnect();
      this.capture.onprocessorerror = null;
    }
    if (this.output) {
      ramp(this.output.gain, 0, this.ctx.currentTime);
      this.flush();
      setTimeout(() => this.output.disconnect(), 60);
    }
    if (!this.socket) return;
    this.send('stop');
    this.socket.close();
  }
}
