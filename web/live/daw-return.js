// The DAW owns monitoring. Only a verified, explicitly selected track reaches
// the return bus. Permission checks and the separate recording mic never do.
const release = stream => stream?.getTracks().forEach(track => track.stop());
const namedInput = device => device.kind === 'audioinput' && device.label && device.deviceId &&
  device.deviceId !== 'default' && device.deviceId !== 'communications';

export class DawReturn {
  constructor(engine, onEvent, {media = navigator.mediaDevices, controls = document} = {}) {
    this.engine = engine;
    this.onEvent = onEvent;
    this.media = media;
    const control = name => controls.querySelector('#daw' + name);
    this.device = control('Device');
    this.list = control('List');
    this.connectButton = control('Connect');
    this.disconnectButton = control('Disconnect');
    this.meter = control('Meter');
    this.status = control('Status');
    this.request = this.enumeration = 0;
    this.device.onchange = () => this.update();
    this.list.onclick = () => this.showInputs();
    this.connectButton.onclick = () => this.connect();
    this.disconnectButton.onclick = () => this.disconnect('user');
    this.changed = () => this.refresh();
    this.stop();
  }

  get connected() { return !!this.stream; }

  update(message, issue = false) {
    const busy = this.pending || this.connected;
    this.device.disabled = !this.active || !!busy || !this.inputs.length;
    this.connectButton.disabled = this.device.disabled || !this.device.value;
    this.disconnectButton.disabled = !busy;
    this.list.hidden = !this.active || !!busy || !this.needsPermission;
    if (message) {
      this.status.dataset.issue = String(issue);
      this.status.textContent = message;
    }
  }

  start() {
    if (this.active) return;
    if (!this.media?.getUserMedia || !this.media.enumerateDevices) {
      this.update('Audio input is unavailable in this browser.');
      return;
    }
    this.active = true;
    this.media.addEventListener?.('devicechange', this.changed);
    this.update('Checking audio inputs…');
    return this.refresh();
  }

  stop() {
    this.active = false;
    this.needsPermission = false;
    this.media?.removeEventListener?.('devicechange', this.changed);
    this.inputs = [];
    this.device.replaceChildren(new Option('Choose DAW return', ''));
    this.disconnect('stop');
  }

  async refresh() {
    if (!this.active || this.pending === 'permission') return;
    const token = ++this.enumeration;
    let devices;
    try {
      devices = (await this.media.enumerateDevices()).filter(d => d.kind === 'audioinput');
    } catch {
      if (token === this.enumeration) {
        this.needsPermission = true;
        this.failure('list', 'Could not list audio inputs. Check browser permissions.');
      }
      return;
    }
    if (token !== this.enumeration) return;
    const previous = this.device.value;
    this.inputs = devices.filter(namedInput);
    this.needsPermission = !devices.length || devices.some(d => !d.label);
    this.device.replaceChildren(new Option('Choose DAW return', ''),
      ...this.inputs.map(d => new Option(d.label, d.deviceId)));
    if (this.inputs.some(d => d.deviceId === previous)) this.device.value = previous;
    if (this.requestedId && !this.inputs.some(d => d.deviceId === this.requestedId)) {
      this.disconnect('device-lost');
      return;
    }
    if (this.connected || this.pending) return;
    // devicechange may follow the track's ended event. Keep the warning
    // visible during that refresh, until the performer retries or stops.
    if (this.status.dataset.issue === 'true') { this.update(); return; }
    this.update(this.needsPermission
      ? 'Show audio inputs briefly opens the microphone to reveal device names. No audio is recorded.'
      : this.inputs.length ? 'Choose a loopback input or virtual cable, then Connect.'
        : 'No named audio inputs detected. Connect an audio interface or virtual cable.');
  }

  async showInputs() {
    if (this.list.hidden) return;
    const request = ++this.request;
    this.pending = 'permission';
    this.update('Allow audio access to show input names.');
    try {
      // Browsers can conceal every input ID until permission is granted.
      // Never retain, route or record this temporary permission stream.
      release(await this.media.getUserMedia({audio: true, video: false}));
    } catch {
      if (this.request === request) {
        this.failure('permission', 'Allow microphone access in the browser to list audio inputs.');
      }
      return;
    }
    if (this.request !== request) return;
    this.pending = null;
    await this.refresh();
  }

  async connect() {
    const id = this.device.value;
    if (this.connectButton.disabled || !this.inputs.some(d => d.deviceId === id)) return;
    const request = ++this.request;
    this.requestedId = id;
    this.pending = 'connect';
    this.update('Connecting DAW return…');
    let stream, settings;
    try {
      stream = await this.media.getUserMedia({video: false, audio: {
        deviceId: {exact: id}, channelCount: {ideal: 2}, sampleRate: {ideal: 48000},
        echoCancellation: false, noiseSuppression: false, autoGainControl: false,
      }});
      if (request !== this.request) { release(stream); return; }
      const tracks = stream.getAudioTracks();
      const track = tracks[0];
      settings = track?.getSettings();
      if (tracks.length !== 1 || settings?.deviceId !== id || track.readyState !== 'live') {
        throw new Error('Unverified audio input');
      }
      const {ctx, dawReturn} = this.engine;
      this.source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 2048;
      const samples = new Float32Array(analyser.fftSize);
      this.source.connect(analyser);
      this.source.connect(dawReturn);
      this.timer = setInterval(() => {
        analyser.getFloatTimeDomainData(samples);
        let peak = 0;
        for (const sample of samples) peak = Math.max(peak, Math.abs(sample));
        this.meter.value = Math.min(1, peak);
      }, 80);
      track.onended = () => {
        if (this.stream === stream) this.disconnect('device-lost');
      };
    } catch (error) {
      if (request !== this.request) return;
      release(stream);
      this.failure('connect', error.name === 'NotAllowedError'
        ? 'Audio permission denied. Allow audio input, then Connect.'
        : 'Could not open the selected DAW return. Check the device and reconnect.');
      return;
    }
    this.stream = stream;
    this.pending = null;
    this.update('DAW return connected. Monitor in your DAW.');
    this.onEvent('daw-connected', {
      sample_rate_hz: settings.sampleRate, channel_count: settings.channelCount,
    });
  }

  failure(operation, message) {
    if (operation !== 'list') this.disconnect('failed');
    this.update(message, true);
    this.onEvent('daw-failure', {operation, message});
  }

  disconnect(reason) {
    // A pending getUserMedia prompt cannot be canceled programmatically.
    // A late grant must stop its own stream, even after another Live start.
    ++this.request;
    ++this.enumeration;
    const wasConnected = this.connected;
    this.pending = this.requestedId = null;
    clearInterval(this.timer);
    this.meter.value = 0;
    this.source?.disconnect();
    this.source = null;
    if (this.stream) {
      for (const track of this.stream.getAudioTracks()) track.onended = null;
      release(this.stream);
      this.stream = null;
    }
    if (reason === 'device-lost') this.device.value = '';
    this.update(!this.active ? 'Start Live to connect a DAW return.'
      : reason === 'device-lost' ? 'DAW return lost. Select a device and reconnect.'
        : 'DAW return disconnected.', reason === 'device-lost');
    if (wasConnected || reason === 'device-lost') this.onEvent('daw-disconnected', {reason});
  }
}
