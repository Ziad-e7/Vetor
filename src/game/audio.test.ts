import assert from 'node:assert/strict';
import test from 'node:test';
import {
  clampVolume,
  computeHitComboPitch,
  computeSlowMoCutoff,
  computeSlowMoPitch,
  computeSpatialParams,
  DEFAULT_AUDIO_VOLUME,
} from './audio';

test('clampVolume keeps gain strictly within [0, 1] and guards non-finite inputs', () => {
  assert.equal(clampVolume(0), 0);
  assert.equal(clampVolume(1), 1);
  assert.equal(clampVolume(0.45), 0.45);
  assert.equal(clampVolume(-0.2), 0);
  assert.equal(clampVolume(1.9), 1);
  assert.equal(clampVolume(Number.NaN), DEFAULT_AUDIO_VOLUME);
  assert.equal(clampVolume(Number.POSITIVE_INFINITY), DEFAULT_AUDIO_VOLUME);
});

test('computeSpatialParams pans accurately left, center, and right within [-1, 1]', () => {
  const center = computeSpatialParams(800, 475, 800, 475);
  assert.equal(center.pan, 0);
  assert.equal(center.gain, 1);
  assert.equal(center.lowpassFreq, 20000);
  assert.equal(center.dopplerRate, 1);

  const left = computeSpatialParams(800, 475, 300, 475);
  const right = computeSpatialParams(800, 475, 1300, 475);
  assert.ok(left.pan < -0.7, `expected strong left pan, got ${left.pan}`);
  assert.ok(right.pan > 0.7, `expected strong right pan, got ${right.pan}`);
  assert.ok(Math.abs(left.pan + right.pan) < 0.001, 'stereo panning should be symmetric');

  const farLeft = computeSpatialParams(800, 475, -2000, 475);
  const farRight = computeSpatialParams(800, 475, 4000, 475);
  assert.ok(farLeft.pan >= -1 && farLeft.pan <= -0.99);
  assert.ok(farRight.pan <= 1 && farRight.pan >= 0.99);
});

test('computeSpatialParams attenuates gain and rolls off high frequencies with distance', () => {
  const near = computeSpatialParams(800, 475, 850, 475, 1480);
  const mid = computeSpatialParams(800, 475, 1400, 475, 1480);
  const far = computeSpatialParams(800, 475, 2200, 475, 1480);

  assert.ok(near.gain > mid.gain && mid.gain > far.gain);
  assert.ok(far.gain >= 0.05, 'gain retains a subtle minimum floor');
  assert.ok(near.lowpassFreq > mid.lowpassFreq && mid.lowpassFreq > far.lowpassFreq);
  assert.ok(far.lowpassFreq >= 1400 && far.lowpassFreq < 2500);
});

test('computeSpatialParams shifts Doppler pitch up when approaching and down when receding', () => {
  // Sound to the right moving left (approaching listener)
  const approaching = computeSpatialParams(800, 475, 1100, 475, 1480, -600, 0, 0, 0);
  // Sound to the right moving right (receding from listener)
  const receding = computeSpatialParams(800, 475, 1100, 475, 1480, 600, 0, 0, 0);
  // Passing directly perpendicular (no radial velocity)
  const perpendicular = computeSpatialParams(800, 475, 1100, 475, 1480, 0, 600, 0, 0);

  assert.ok(approaching.dopplerRate > 1.1, `approaching should pitch up, got ${approaching.dopplerRate}`);
  assert.ok(receding.dopplerRate < 0.9, `receding should pitch down, got ${receding.dopplerRate}`);
  assert.ok(Math.abs(perpendicular.dopplerRate - 1) < 0.001, 'perpendicular motion has neutral Doppler');
});

test('slow-motion filter cutoff sweeps from 20kHz down to ~600Hz and gently drops pitch', () => {
  assert.equal(computeSlowMoCutoff(1.0), 20000);
  assert.equal(computeSlowMoCutoff(0.22), 600);
  assert.ok(computeSlowMoCutoff(0.5) > 600 && computeSlowMoCutoff(0.5) < 6000);

  assert.equal(computeSlowMoPitch(1.0), 1);
  assert.equal(computeSlowMoPitch(0.22), 0.72);
  assert.ok(computeSlowMoPitch(0.5) > 0.72 && computeSlowMoPitch(0.5) < 1);
});

test('consecutive hit-marker combo pitch climbs smoothly and caps cleanly', () => {
  assert.equal(computeHitComboPitch(0), 1);
  assert.ok(computeHitComboPitch(3) > computeHitComboPitch(1));
  assert.ok(computeHitComboPitch(8) > computeHitComboPitch(3));
  assert.equal(computeHitComboPitch(20), computeHitComboPitch(8));
});
