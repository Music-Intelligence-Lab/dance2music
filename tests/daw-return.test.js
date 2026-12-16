import {DawReturn} from '../web/live/daw-return.js';

const assert = (condition, message) => { if (!condition) throw new Error(message); };
const input = (deviceId, label) => ({kind: 'audioinput', deviceId, label});
const loopback = input('loopback', 'DAW <Loopback>');

function fakeStream(deviceId) {
  const track = {
    readyState: 'live',
    stop() { this.readyState = 'ended'; },
    getSettings: () => ({deviceId, sampleRate: 48000, channelCount: 2}),
  };
  return {track, getTracks: () => [track], getAudioTracks: () => [track]};
}

export async function runDawReturnTests() {
  const controls = document.createElement('div');
  controls.innerHTML = '<select id="dawDevice"></select><button id="dawList"></button>' +
    '<button id="dawConnect"></button><button id="dawDisconnect"></button>' +
    '<meter id="dawMeter"></meter><span id="dawStatus"></span>';
  const media = new EventTarget(), requests = [], sessions = [], events = [];
  let devices = [input('', '')];
  const denied = () => Promise.reject(new DOMException('Permission denied', 'NotAllowedError'));
  let acquire = denied;
  media.enumerateDevices = () => Promise.resolve(devices);
  media.getUserMedia = constraints => { requests.push(constraints); return Promise.resolve(acquire()); };
  const analyser = {getFloatTimeDomainData(data) { data[1] = -0.25; }};
  const engine = {
    dawReturn: {},
    ctx: {
      destination: {},
      createAnalyser: () => analyser,
      createMediaStreamSource(stream) {
        const node = {stream, outputs: [], connect(n) { this.outputs.push(n); },
          disconnect() { this.outputs = []; }};
        sessions.push(node);
        return node;
      },
    },
  };
  const daw = new DawReturn(engine, (type, details) => {
    events.push({type, details, connected: daw.connected});
  }, {media, controls});
  const select = () => {
    daw.device.value = loopback.deviceId;
    daw.device.dispatchEvent(new Event('change'));
  };
  try {
    await daw.start();
    await daw.connect();
    assert(!requests.length && !daw.list.hidden, 'no audio request on start or empty selection');
    await daw.showInputs();
    assert(events.at(-1).details.operation === 'permission' && !daw.connected,
      'denied permission is reported and retryable');
    assert(daw.status.dataset.issue === 'true', 'permission denial flags the Sound section');

    const permission = fakeStream('built-in');
    acquire = () => {
      devices = [input('default', 'Default mic'), input('communications', 'System mic'),
        {kind: 'audiooutput', deviceId: 'out', label: 'Speakers'}, loopback];
      return permission;
    };
    await daw.showInputs();
    assert(permission.track.readyState === 'ended' && !sessions.length,
      'permission stream is released without routing it');
    assert(daw.device.options.length === 2 && !daw.device.value && daw.connectButton.disabled,
      'only named non-default inputs are offered and none is preselected');
    assert(daw.device.options[1].text === loopback.label, 'device labels are plain text');
    select();
    acquire = denied;
    await daw.connect();
    assert(!daw.connected && events.at(-1).type === 'daw-failure' && !daw.connectButton.disabled,
      'a denied DAW connection leaves the user in control');
    const wrong = fakeStream('built-in');
    acquire = () => wrong;
    await daw.connect();
    assert(!daw.connected && !sessions.length && wrong.track.readyState === 'ended',
      'mic fallback is rejected and released even if the browser ignores exact selection');

    const late = fakeStream('loopback');
    let finish;
    acquire = () => new Promise(resolve => { finish = resolve; });
    const pending = daw.connect();
    daw.disconnectButton.click();
    const live = fakeStream('loopback');
    acquire = () => live;
    await daw.connect();
    finish(late);
    await pending;
    assert(late.track.readyState === 'ended' && daw.connected && sessions.length === 1,
      'late stream cannot replace a new explicit connection');
    assert(requests.slice(2).every(c => c.audio.deviceId.exact === 'loopback' &&
      !c.audio.echoCancellation && !c.audio.autoGainControl && !c.audio.noiseSuppression),
      'every return request requires the chosen device and unprocessed audio');
    const outputs = sessions[0].outputs;
    assert(outputs.length === 2 && outputs.includes(engine.dawReturn) && outputs.includes(analyser),
      'one feed to the DAW bus plus a meter and no speaker monitor');
    assert(events.at(-1).connected && events.at(-1).details.sample_rate_hz === 48000,
      'events see the new connection state');
    await new Promise(resolve => setTimeout(resolve, 150));
    assert(daw.meter.value === 0.25, 'meter follows signal peak');
    const count = requests.length;
    devices = [input('built-in', 'Microphone')];
    media.dispatchEvent(new Event('devicechange'));
    await Promise.resolve();
    assert(!daw.connected && live.track.readyState === 'ended' && !sessions[0].outputs.length &&
      !daw.meter.value && !daw.device.value && requests.length === count,
      'removing the DAW device releases it without selecting or opening the microphone');
    assert(events.at(-1).details.reason === 'device-lost' && !events.at(-1).connected,
      'loss is recorded after release');
    assert(daw.status.dataset.issue === 'true', 'lost input flags the Sound section');

    devices = [loopback];
    await daw.refresh();
    select();
    const ended = fakeStream('loopback');
    acquire = () => ended;
    await daw.connect();
    ended.track.onended();
    await daw.refresh();
    assert(!daw.connected && !sessions.at(-1).outputs.length, 'ended track disconnects immediately');
    assert(daw.status.dataset.issue === 'true', 'device refresh preserves the loss warning');
    select();
    const detached = fakeStream('loopback');
    acquire = () => detached;
    await daw.connect();
    daw.disconnectButton.click();
    assert(detached.track.readyState === 'ended' && daw.status.dataset.issue === 'false',
      'manual Disconnect does not flag a problem');
    const stopped = fakeStream('loopback');
    acquire = () => stopped;
    await daw.connect();
    daw.stop();
    assert(stopped.track.readyState === 'ended' && events.at(-1).details.reason === 'stop',
      'Live stop releases external audio');
    await daw.start();
    assert(!daw.connected && !daw.device.value, 'Live restart requires a fresh selection');
    select();
    const stale = fakeStream('loopback');
    acquire = () => new Promise(resolve => { finish = resolve; });
    const waiting = daw.connect();
    daw.stop();
    finish(stale);
    await waiting;
    assert(stale.track.readyState === 'ended' && !daw.connected, 'late permission after Live stop');
    assert(!JSON.stringify(events).includes('loopback'), 'no persistent device ID in events');
    return ['DAW permission, exact input, denied and late requests, meter, loss, restart and release'];
  } finally {
    daw.stop();
  }
}
