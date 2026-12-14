import assert from 'node:assert/strict';
import test from 'node:test';
import { PRESETS, applyPreset, builtInPresetName } from '../../web/live/mapping.js';

test('each built-in mapping is recognized independently of JSON field order', () => {
  for (const name of Object.keys(PRESETS)) {
    const imported = Object.fromEntries(Object.entries(applyPreset(name)).reverse().map(
      ([destination, controls]) => [destination, Object.fromEntries(Object.entries(controls).reverse())]
    ));
    assert.equal(builtInPresetName(imported), name);
  }
});

test('editing and restoring an inherited control changes the detected preset', () => {
  const mapping = applyPreset('Rhythm');
  const detune = mapping['pad.detune'];
  const edits = {src: 'energy', lo: 2, hi: 40, gain: 1.5, exp: 2, inv: false};
  for (const [field, changed] of Object.entries(edits)) {
    const original = detune[field];
    detune[field] = changed;
    assert.equal(builtInPresetName(mapping), null, field);
    detune[field] = original;
    assert.equal(builtInPresetName(mapping), 'Rhythm');
  }
});
