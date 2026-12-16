// Install synthetic sources in a fresh Live page without replacing its audio
// graph, capture processor, scheduler, recorder or ZIP writer.
async native => {
  const {Engine} = await import('/live/audio.js');
  const {Accompaniment} = await import('/live/mrt3.js');
  const {Recorder} = await import('/live/recorder.js');
  const {MagentaScene} = await import('/live/magenta.js');
  const {SceneController} = await import('/live/scene/controller.js');
  const {installDragFixture} = await import('/test-fixtures/scene-drag.test.js');
  SceneController.prototype.start = function(video, _source, mode) {
    return installDragFixture(this, video, mode);
  };
  for (const [cls, name] of [[Engine,'engine'],[Accompaniment,'backing'],[Recorder,'recorder'],[MagentaScene,'sceneMusic']]) {
    const start = cls.prototype.start;
    cls.prototype.start = function(...args) { globalThis[name] = this; return start.apply(this, args); };
  }
  // Isolate the controllable tone from gesture noise except during mode checks.
  const update = Engine.prototype.update;
  Engine.prototype.update = function(f, values, ...rest) {
    if (globalThis.gestures) update.call(this, {...f,instrumentGain:1},
      {...values,'pad.level':.6,'inst.level':1}, ...rest);
  };
  globalThis.tone = (destination, frequency, amplitude = .1) => {
    const ctx = destination.context;
    const osc = ctx.createOscillator(), volume = ctx.createGain();
    osc.frequency.value = frequency;
    volume.gain.value = amplitude;
    osc.connect(volume).connect(destination);
    osc.start();
    return volume.gain;
  };
  const devs = navigator.mediaDevices;
  const getMedia = devs.getUserMedia.bind(devs);
  const enumerate = devs.enumerateDevices.bind(devs);
  devs.enumerateDevices = async () => [
    ...(await enumerate()).filter(d => d.kind !== 'audioinput'),
    {kind:'audioinput',deviceId:'loopback',label:'Synthetic return'},
  ];
  globalThis.openedTracks = [];
  devs.getUserMedia = options => {
    if (!options.audio) return getMedia(options);
    const mic = options.audio === true;
    if (!mic && options.audio.deviceId?.exact !== 'loopback') throw Error('Missing exact device');
    const destination = engine.ctx.createMediaStreamDestination();
    globalThis[mic ? 'micTone' : 'dawTone'] = tone(destination, mic ? 800 : 400);
    const track = destination.stream.getAudioTracks()[0];
    track.getSettings = () => ({deviceId:mic ? 'microphone' : 'loopback',sampleRate:engine.ctx.sampleRate,channelCount:2});
    openedTracks.push(track);
    return Promise.resolve(destination.stream);
  };
  // Project each 40 ms input onto an integer number of cycles. Distinct
  // signals measure both inclusion and isolation without inspecting wires.
  globalThis.spectrum = (samples, rate=48000, stride=2) => [200,400,600,800,1000].map(hz => {
    let a=0,b=0;
    const n=samples.length/stride;
    for(let i=0;i<n;i++) {
      const angle=2*Math.PI*hz*i/rate;
      a+=samples[i*stride]*Math.sin(angle);
      b+=samples[i*stride]*Math.cos(angle);
    }
    return 2*Math.hypot(a,b)/n;
  });
  globalThis.analyse = node => {
    const a = engine.ctx.createAnalyser();
    a.fftSize = 8192;
    node.connect(a);
    return () => {
      const samples = new Float32Array(a.fftSize);
      a.getFloatTimeDomainData(samples);
      return spectrum(samples.slice(-Math.round(engine.ctx.sampleRate*.12)), engine.ctx.sampleRate, 1);
    };
  };
  const {Mrt3Stream} = await import('/live/mrt3-stream.js');
  const input = Mrt3Stream.prototype.input, play = Mrt3Stream.prototype.play;
  globalThis.blocks = globalThis.outputs = globalThis.signal = 0;
  Mrt3Stream.prototype.input = function(frame) {
    globalThis.frequencies = spectrum(frame.samples);
    globalThis.signal = Math.max(signal, frame.samples.reduce((m,s)=>Math.max(m,Math.abs(s)),0));
    globalThis.blocks++;
    return input.call(this, frame);
  };
  Mrt3Stream.prototype.play = function(packet) {
    globalThis.outputs++;
    return play.call(this, packet);
  };
  if (native) return;
  const Socket = globalThis.WebSocket;
  globalThis.WebSocket = class extends EventTarget {
    static OPEN = 1;
    constructor(url) {
      super();
      if (!url.includes('/mrt3/')) return new Socket(url);
      const q = new URL(url).searchParams;
      this.session = +q.get('session');
      this.generation = +q.get('generation');
      this.readyState = 1;
      this.bufferedAmount = 0;
      this.emit({type:'status', state:'ready', lookahead_ms:240});
    }
    emit(data) {
      setTimeout(() => {
        if (this.readyState === 1) this.onmessage?.({data:data instanceof ArrayBuffer ? data :
          JSON.stringify({...data,session:this.session,generation:this.generation})});
      }, 5);
    }
    send(data) {
      if (typeof data === 'string') {
        const cmd = JSON.parse(data);
        if (cmd.type === 'steer') this.emit({...cmd,state:'ready'});
      } else if (!globalThis.stall) {
        const pcm = new Float32Array(data,32);
        for (let i=0;i<1920;i++) pcm[i*2]=pcm[i*2+1]=.1*Math.sin(2*Math.PI*600*i/48000);
        this.emit(data);
      }
    }
    close() { this.readyState = 3; this.onclose?.(); }
  };
}
