// The Python reference and the Live page use the same portable values.
const schema = await (await fetch(new URL('./settings-link.json', import.meta.url))).json();
const publicLive = 'https://musicintelligencelab.com/dance2music/live/';

function tokenValues(rule) {
  if (rule.range) {
    const [min, max, step] = rule.range;
    const values = new Map();
    for (let n = min; n <= max; n += step) values.set(String(n), n);
    return values;
  }
  return new Map(Array.isArray(rule.values)
    ? rule.values.map(value => [value, value]) : Object.entries(rule.values));
}

const settings = Object.entries(schema).map(([key, rule]) => {
  const values = tokenValues(rule);
  const tokens = new Map([...values].map(([token, value]) => [value, token]));
  return {key, store: rule.store, numeric: !!rule.range, values, tokens};
});
const byKey = new Map(settings.map(rule => [rule.key, rule]));
const byStore = new Map(settings.map(rule => [rule.store, rule]));

export function validSetting(store, value) {
  return byStore.get(store).tokens.has(value);
}

export function parseSettings(search) {
  const linked = {};
  let requested = false;
  for (const [key, raw] of new URLSearchParams(search)) {
    const rule = byKey.get(key);
    if (!rule) continue;
    requested = true;
    let token = raw;
    if (rule.numeric) {
      if (!/^-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?$/.test(token)) continue;
      if (token.includes('.')) token = token.replace(/0+$/, '').replace(/\.$/, '');
      if (token === '-0') token = '0';
    }
    if (rule.values.has(token)) linked[rule.store] = rule.values.get(token);
  }
  return {linked, requested};
}

function settingsURL(target, presetName, pendingMagenta) {
  const current = new URL(location.href);
  // Build external destinations from scratch. Only public links support phone layout.
  const url = target === 'app' ? new URL('dance2music://mrt3/live/')
    : target === 'public' ? new URL(publicLive) : current;
  if (target === 'public' && current.searchParams.has('phone')) url.searchParams.set('phone', '1');
  for (const {key, store, tokens, numeric} of settings) {
    url.searchParams.delete(key);
    const control = document.getElementById(controlId(store));
    let value = control.value;
    if (store === 'mapping') value = presetName;
    else if (store === 'sceneMode' && value === 'none' && pendingMagenta) value = 'magenta';
    else if (control.type === 'checkbox') value = control.checked;
    else if (numeric) value = control.valueAsNumber;
    if (tokens.has(value)) url.searchParams.set(key, tokens.get(value));
  }
  return url.href;
}

// Most controls use their storage key as their element ID.
const controlId = store => ({drums: 'drumMode', mapping: 'preset'})[store] ?? store;

export function initSettingsLink(readPresetName, pendingMagenta) {
  const snapshot = target => settingsURL(target, readPresetName(), pendingMagenta());
  const copy = document.getElementById('copySettingsLink');
  const field = document.getElementById('settingsLink');
  const message = document.getElementById('shareStatus');
  let pendingUpdate;
  function updateAddress() {
    clearTimeout(pendingUpdate);
    const address = snapshot('current');
    // A selected camera scene can be dormant while a local file is playing.
    // Remember that source for reloads of this entry without putting it in the link.
    const fileSource = document.getElementById('source').value === 'file';
    if (address === location.href && fileSource === (history.state?.d2mFileSource === true)) return;
    history.replaceState({...history.state, d2mFileSource: fileSource}, '', address);
    field.hidden = true;
    message.textContent = '';
  }
  document.getElementById('source').addEventListener('change', updateAddress);

  for (const {store, numeric} of settings) {
    const control = document.getElementById(controlId(store));
    control.addEventListener('change', updateAddress);
    if (numeric) control.addEventListener('input', () => {
      // A long slider drag can exceed browser limits on history updates.
      clearTimeout(pendingUpdate);
      pendingUpdate = setTimeout(updateAddress, 150);
    });
  }
  copy.onclick = async () => {
    updateAddress();
    const link = snapshot('public');
    try {
      await navigator.clipboard.writeText(link);
      field.hidden = true;
      message.textContent = 'Settings link copied.';
    } catch {
      message.textContent = 'Select and copy the settings link.';
      field.value = link;
      field.hidden = false;
      field.focus();
      field.select();
    }
  };
  updateAddress();
  copy.disabled = false;
  return {updateAddress, handoffURL: () => snapshot('app')};
}
