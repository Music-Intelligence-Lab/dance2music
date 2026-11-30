// The standalone instrument and Live edit the same routing schema.
import { KNOBS, SOURCES } from './spectral.js';

export function knobPanel(box, routing, save) {
  box.replaceChildren();
  const meters = [];
  for (const [id, label, , , format] of KNOBS) {
    const route = routing[id];
    const row = document.createElement('div'); row.className = 'knob';
    const name = document.createElement('span'); name.textContent = label;
    const select = document.createElement('select');
    select.setAttribute('aria-label', label + ' source');
    for (const [key, [title]] of Object.entries(SOURCES)) select.add(new Option(title, key));
    select.add(new Option('held (slider)', 'fixed')); select.value = route.src;
    const reverse = document.createElement('button'); reverse.className = 'inv';
    reverse.setAttribute('aria-label', 'Reverse ' + label); reverse.textContent = '⇄';
    const bar = document.createElement('div'); bar.className = 'bar';
    const fill = document.createElement('i'), value = document.createElement('span'); bar.append(fill, value);
    const slider = document.createElement('input'); slider.type = 'range';
    slider.setAttribute('aria-label', 'Held ' + label);
    slider.min = 0; slider.max = 1; slider.step = 0.01; slider.value = route.value;
    const refresh = () => {
      slider.hidden = route.src !== 'fixed';
      reverse.classList.toggle('on', route.inv); reverse.setAttribute('aria-pressed', String(route.inv));
    };
    select.onchange = () => { route.src = select.value; refresh(); save(); };
    reverse.onclick = () => { route.inv = !route.inv; refresh(); save(); };
    slider.oninput = () => { route.value = +slider.value; save(); };
    refresh(); row.append(name, select, reverse, bar, slider); box.append(row);
    meters.push(values => {
      fill.style.width = Math.round(100 * values[id]) + '%'; value.textContent = format(values[id]);
    });
  }
  return values => { if (values) for (const update of meters) update(values); };
}
