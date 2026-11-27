import test from 'node:test';
import assert from 'node:assert/strict';
import { rotation, axisHeading, axisVector, pickAxis, UP_LEAVE } from '../index.js';

const angDiff = (a, b) => Math.abs((((a - b) % 360) + 540) % 360 - 180);

test('rotation matrix is orthogonal with determinant 1', () => {
  let worst = 0;
  for (const [a, b, g] of [[0, 0, 0], [30, 45, -20], [200, 89.9, 60], [359, -120, 89], [123.4, 170, -45]]) {
    const R = rotation(a, b, g);
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
      let dot = 0;
      for (let k = 0; k < 3; k++) dot += R[k * 3 + i] * R[k * 3 + j];
      worst = Math.max(worst, Math.abs(dot - (i === j ? 1 : 0)));
    }
    const det = R[0] * (R[4] * R[8] - R[5] * R[7]) - R[1] * (R[3] * R[8] - R[5] * R[6]) + R[2] * (R[3] * R[7] - R[4] * R[6]);
    worst = Math.max(worst, Math.abs(det - 1));
  }
  assert.ok(worst < 1e-12, String(worst));
});

test('flat: screen-up axis equals the classic 360 - alpha + screenAngle', () => {
  let worst = 0;
  for (const sa of [0, 90, 180, 270]) for (let a = 0; a < 360; a += 7.5) {
    const h = axisHeading(rotation(a, 0, 0), 'screen-up', sa);
    worst = Math.max(worst, angDiff(h.deg, (((360 - a + sa) % 360) + 360) % 360));
  }
  assert.ok(worst < 1e-9, String(worst));
  assert.equal(axisHeading(rotation(30, 0, 0), '-z').deg, null); // back of a flat phone points down
});

test('upright: back of the phone, heading = -(alpha + gamma); the classic formula is off by gamma', () => {
  assert.ok(angDiff(axisHeading(rotation(0, 90, 0), '-z').deg, 0) < 1e-9);
  assert.ok(angDiff(axisHeading(rotation(90, 90, 0), '-z').deg, 270) < 1e-9);
  assert.ok(angDiff(axisHeading(rotation(0, 0, -90), '-z').deg, 90) < 1e-9);
  let worst = 0, classic = 0;
  for (const [a, g] of [[10, 0], [0, 10], [5, 5], [100, -90], [-80, 170], [200, 20]]) {
    const want = (((-(a + g)) % 360) + 360) % 360;
    worst = Math.max(worst, angDiff(axisHeading(rotation(a, 90, g), '-z').deg, want));
    classic = Math.max(classic, angDiff(360 - a, want));
  }
  assert.ok(worst < 1e-9);
  assert.ok(Math.abs(classic - 170) < 1e-9);
  const a1 = axisHeading(rotation(40, 89.99, -30), '-z').deg;
  const a2 = axisHeading(rotation(40, 90.01, -30), '-z').deg;
  assert.ok(angDiff(a1, a2) < 0.1, 'no jump when passing beta = 90');
});

test('axis choice has hysteresis between 40 and 50 degrees', () => {
  const R = (tilt) => rotation(0, tilt, 0);
  assert.equal(pickAxis(R(30), null), 'screen-up');
  assert.equal(pickAxis(R(49)), 'screen-up');
  assert.equal(pickAxis(R(51), null), '-z');
  assert.equal(pickAxis(R(45), '-z'), '-z');
  assert.equal(pickAxis(R(45), 'screen-up'), 'screen-up');
  assert.equal(pickAxis(R(39), '-z'), 'screen-up');
  let minCond = 1;
  for (let b = -180; b <= 180; b += 5) for (let g = -90; g <= 90; g += 5) {
    const M = rotation(77, b, g);
    for (const prev of [null, '-z', 'screen-up']) {
      const ax = pickAxis(M, prev);
      if (ax && pickAxis(M, ax) === ax) minCond = Math.min(minCond, axisHeading(M, ax, 0).horiz);
    }
  }
  assert.ok(minCond >= UP_LEAVE - 1e-12, String(minCond));
});

test('missing or odd input gives null, never a fake 0', () => {
  assert.equal(rotation(NaN, 0, 0), null);
  assert.equal(rotation(0, null, 0), null);
  assert.equal(rotation('10', 0, 0), null);
  assert.deepEqual(axisHeading(null, '-z'), { deg: null, horiz: 0 });
  assert.equal(pickAxis(null, '-z'), null);
  assert.equal(axisVector(rotation(0, 0, 0), 'up'), null);
  const at = (sa) => axisHeading(rotation(30, 0, 0), 'screen-up', sa).deg;
  assert.equal(at(NaN), at(0));
  assert.ok(Math.abs(at(450) - at(90)) < 1e-12);
});
