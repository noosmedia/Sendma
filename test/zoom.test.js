import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_ZOOM, keyboardZoom, zoomFactor, zoomPercent, ZOOM_PRESETS } from '../public/js/zoom.js';

test('Bisherige 90 % sind Standard und werden als 100 % angezeigt', () => {
  assert.equal(DEFAULT_ZOOM, 0.9);
  assert.equal(zoomPercent(0.9), 100);
  assert.equal(zoomPercent(undefined), 100);
  assert.equal(zoomFactor(100), DEFAULT_ZOOM);
  assert.equal(keyboardZoom(1.2, '0'), DEFAULT_ZOOM);
});

test('Voreinstellungen und Tastenkürzel nutzen dieselbe Skala', () => {
  assert.deepEqual(ZOOM_PRESETS.map(zoomFactor), [0.72, 0.81, 0.9, 0.99, 1.08]);
  for (const n of ZOOM_PRESETS) {
    const z = zoomFactor(n);
    assert.equal(zoomPercent(z), n);
    assert.equal(keyboardZoom(keyboardZoom(z, '+'), '-'), z);
    assert.equal(keyboardZoom(keyboardZoom(z, '-'), '='), z);
  }
  assert.equal(zoomPercent(keyboardZoom(0.9, '-')), 95);
  assert.equal(zoomPercent(keyboardZoom(0.9, '+')), 105);
});
