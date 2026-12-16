import {DawReturn} from './daw-return.js';
import {Mrt3Stream} from './mrt3-stream.js';

const $ = id => document.getElementById(id);
const states = {off: 'Off', loading: 'Loading', waiting: 'Waiting', playing: 'Playing',
  failure: 'Unavailable', overload: 'Overloaded', busy: 'Busy — Retry'};
const issues = new Set(['failure', 'overload', 'busy']);

function preferences(saved) {
  const result = {};
  for (const [key, id] of Object.entries({source: 'mrt3Source', role: 'mrt3Role', silence: 'mrt3Silence'})) {
    const select = $(id);
    if ([...select.options].some(option => option.value === saved?.[key])) select.value = saved[key];
    result[key] = select.value;
  }
  if (Number.isFinite(saved?.level)) $('mrt3Level').value = saved.level;
  result.level = +$('mrt3Level').value;
  if (typeof saved?.style === 'string' && saved.style.trim() && saved.style.length <= 250)
    $('mrt3Style').value = saved.style;
  result.style = $('mrt3Style').value;
  return result;
}

export class Accompaniment {
  constructor(engine, store, record) {
    this.engine = engine;
    this.store = store;
    this.record = record;
    this.settings = preferences(store.get('mrt3', null));
    this.preferredSource = this.settings.source;
    this.midiOnly = this.running = this.enabled = false;
    this.poses = [];
    this.recoveryUntil = 0;
    this.daw = new DawReturn(engine, (type, details) => {
      if (this.settings.source !== 'live' && type !== 'daw-failure') this.stream?.route();
      this.record(type, details);
    });
    $('mrt3Controls').hidden = false;
    $('mrt3Enable').checked = false;
    $('mrt3Enable').onchange = () => this.enable($('mrt3Enable').checked);
    $('mrt3Retry').onclick = () => this.enable(true);
    $('mrt3Source').onchange = () => {
      this.preferredSource = $('mrt3Source').value;
      this.selectSource(this.preferredSource);
      this.save();
    };
    $('mrt3Level').oninput = () => {
      this.settings.level = +$('mrt3Level').value;
      this.showLevel();
      this.stream?.level();
      this.save();
    };
    $('mrt3Silence').onchange = () => {
      this.settings.silence = $('mrt3Silence').value;
      this.save();
    };
    $('mrt3Role').onchange = () => {
      this.settings.role = $('mrt3Role').value;
      this.steer();
    };
    $('mrt3Style').oninput = () => $('mrt3Apply').disabled = !$('mrt3Style').value.trim();
    $('mrt3Apply').onclick = () => {
      this.settings.style = $('mrt3Style').value.trim();
      $('mrt3Style').value = this.settings.style;
      this.steer();
    };
    this.showLevel();
    this.status('off');
  }

  showLevel() {
    $('mrt3LevelValue').value = String(this.settings.level).replace('-', '−') + ' dB';
  }

  save() {
    this.store.set('mrt3', {...this.settings, source: this.preferredSource});
  }

  steer() {
    this.save();
    this.record('steer', {role: this.settings.role, style: this.settings.style});
    $('mrt3Applied').textContent = this.stream ? 'Applying…' : 'Saved for next start.';
    this.stream?.steer();
  }

  soundRoute(midiOnly) {
    if (this.midiOnly === midiOnly) return;
    this.midiOnly = midiOnly;
    this.selectSource(midiOnly ? 'daw' : this.preferredSource);
  }

  selectSource(source) {
    if (source === this.settings.source) return;
    this.settings.source = $('mrt3Source').value = source;
    this.stream?.route();
    this.record('source', {source});
  }

  status(state, message) {
    this.state = state;
    const issue = issues.has(state);
    $('mrt3State').dataset.state = state;
    $('mrt3State').textContent = states[state];
    $('mrt3Status').dataset.issue = String(issue);
    $('mrt3Status').textContent = message || ({
      off: 'Optional local backing for any instrument.',
      loading: 'Loading MRT3 Base…',
      busy: 'Another tab is using MRT3. Disable accompaniment there, then choose Retry here.',
      waiting: this.settings.source === 'daw' && !this.daw.connected
        ? 'Waiting for sound. Connect a DAW return below.' : 'Waiting for sound…',
      playing: 'Playing along with ' + $('mrt3Source').selectedOptions[0].textContent + '.',
    })[state];
    $('mrt3Retry').hidden = !issue;
  }

  configuration() {
    const {level, ...settings} = this.settings;
    return {...settings, level_db: level, enabled: this.enabled, state: this.state,
      daw_connected: this.daw.connected, applied: this.applied, model: this.provenance};
  }

  start() {
    this.running = true;
    this.resetBaseline();
    this.daw.start();
    if (this.enabled) this.enable(true);
  }

  resetBaseline() {
    this.poses = [];
    this.started = performance.now();
    this.slowSince = this.baseline = null;
  }

  observe(now) {
    this.poses.push(now);
    while (this.poses.length && now - this.poses[0] >= 2000) this.poses.shift();
  }

  enable(enabled) {
    this.release();
    this.enabled = $('mrt3Enable').checked = enabled;
    this.applied = this.provenance = null;
    $('mrt3Applied').textContent = '';
    if (!enabled) this.status('off');
    else if (!this.running) this.status('waiting', 'Start Live to load MRT3.');
    else {
      this.status('loading');
      // Accumulate a short pose baseline before adding GPU load. Late
      // activation can reuse the preceding two seconds of live pose callbacks.
      this.loading = setTimeout(() => this.load(), Math.max(0, this.started + 2500 - performance.now()));
    }
    this.record(enabled ? 'enable' : 'disable');
  }

  load() {
    this.baseline = this.poses.filter(t => performance.now() - t < 2000).length;
    const stream = this.stream = new Mrt3Stream(this.engine, this.settings, (type, data) => {
      if (this.stream !== stream) return;
      if (issues.has(type)) {
        if (type === 'overload') this.recoveryUntil = performance.now() + 5000;
        this.release();
        this.status(type, data.message && states[type] + ' · ' + data.message);
        $('mrt3Applied').textContent = '';
      } else if (type === 'applied') {
        this.applied = data;
        $('mrt3Applied').textContent = 'Applied · ' + data.style;
      } else if (type === 'model') this.provenance = data;
      else this.status(type);
      this.record(type, data);
    });
    stream.open();
    this.watch = setInterval(() => {
      if (!stream.ready || document.hidden || this.engine.ctx.state !== 'running') {
        this.slowSince = null;
        return;
      }
      const now = performance.now();
      const recent = this.poses.filter(t => now - t < 2000).length;
      if (!this.baseline && now - this.started >= 2500) this.baseline = recent;
      if (recent >= this.baseline * .85) this.slowSince = null;
      else if (now - (this.slowSince ??= now) >= 5000) this.overload('Pose tracking slowed down.');
    }, 500);
  }

  overload(reason) {
    if (!this.stream) return performance.now() < this.recoveryUntil;
    this.stream.fail(reason, true);
    return true;
  }

  release() {
    clearTimeout(this.loading);
    clearInterval(this.watch);
    this.stream?.close();
    this.stream = null;
  }

  stop() {
    this.running = false;
    if (this.enabled) this.enable(false);
    this.daw.stop();
    this.poses = [];
    this.recoveryUntil = 0;
  }
}
