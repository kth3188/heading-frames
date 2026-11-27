import test from 'node:test';
import assert from 'node:assert/strict';
import {
  norm, tag, toTrue, toMag, headingSample, courseFromCoords, smoothHeading, cardinal,
  needsCalibration, mapHeading, declination, WMM2025,
} from '../index.js';

const near = (a, b, tol) => a != null && Math.abs(a - b) <= tol;
const angDiff = (a, b) => Math.abs((((a - b) % 360) + 540) % 360 - 180);
const classicFlat = (alpha, sa) => (((360 - alpha + sa) % 360) + 360) % 360;
const D = -8.7; // a westerly declination

test('norm keeps null as null (not north)', () => {
  assert.equal(norm(-10), 350);
  assert.equal(norm(725), 5);
  assert.equal(norm(null), null);
  assert.equal(norm(''), null);
  assert.equal(norm('x'), null);
});

test('flat Android samples match the classic formula and are tagged magnetic', () => {
  let worst = 0;
  for (const sa of [0, 90, 180, 270]) for (let a = 0; a < 360; a += 15) {
    const s = headingSample({ absolute: true, alpha: a, beta: 0, gamma: 0 }, sa, null);
    worst = Math.max(worst, angDiff(s.deg, classicFlat(a, sa)));
    assert.equal(s.frame, 'mag');
    assert.equal(s.axis, 'screen-up');
    assert.ok(near(s.cond, 1, 1e-12));
  }
  assert.ok(worst < 1e-9);
  assert.ok(angDiff(headingSample({ absolute: true, alpha: 30 }, 0).deg, 330) < 1e-9); // missing beta/gamma = flat
});

test('upright Android uses the back of the phone, with hysteresis from the previous sample', () => {
  const up = headingSample({ absolute: true, alpha: 0, beta: 90, gamma: 30 }, 0, null);
  assert.equal(up.axis, '-z');
  assert.ok(angDiff(up.deg, 330) < 1e-9); // classic formula would say 0
  const a = headingSample({ absolute: true, alpha: 0, beta: 45, gamma: 0 }, 0, { axis: '-z' });
  const b = headingSample({ absolute: true, alpha: 0, beta: 45, gamma: 0 }, 0, { axis: 'screen-up' });
  assert.equal(a.axis, '-z');
  assert.equal(b.axis, 'screen-up');
});

test('iOS heading is used as is; negative (uncalibrated) and relative alpha give null', () => {
  const ios = headingSample({ webkitCompassHeading: 45, alpha: 999, beta: 90, gamma: 40 }, 90, null);
  assert.deepEqual(ios, { deg: 45, frame: 'mag', axis: 'ios', cond: null, src: 'ios' });
  assert.equal(headingSample({ webkitCompassHeading: -1, alpha: 10 }, 0), null);
  assert.equal(headingSample({ absolute: false, alpha: 30, beta: 0, gamma: 0 }, 0), null);
  assert.equal(headingSample({ absolute: true, alpha: NaN }, 0), null);
  assert.equal(headingSample(null, 0), null);
});

test('frame conversion happens once and never guesses', () => {
  assert.ok(near(toTrue({ deg: 0, frame: 'mag' }, D).deg, 351.3, 1e-9));
  assert.ok(near(toMag({ deg: 0, frame: 'true' }, D).deg, 8.7, 1e-9));
  const t = toTrue({ deg: 10, frame: 'mag' }, D);
  assert.equal(toTrue(toTrue(t, D), D).deg, t.deg, 'no double correction');
  assert.equal(toMag({ deg: 33, frame: 'mag' }, null).deg, 33);
  assert.ok(near(toMag(toTrue({ deg: 123.4, frame: 'mag' }, D), D).deg, 123.4, 1e-9));
  for (const d of [null, NaN, '8', 120, undefined]) {
    assert.equal(toTrue({ deg: 10, frame: 'mag' }, d), null);
    assert.equal(toMag({ deg: 10, frame: 'true' }, d), null);
  }
  assert.equal(toTrue(10, D), null);
  assert.equal(toTrue({ deg: 10 }, D), null);
  assert.equal(toTrue({ deg: 10, frame: 'grid' }, D), null);
  assert.equal(toTrue({ deg: 5, frame: 'mag', axis: '-z' }, D).axis, '-z');
  assert.equal(tag(370, 'true').deg, 10);
  assert.equal(tag(10, 'magnetic'), null);
});

test('declination from the bundled WMM2025', () => {
  const at = new Date(Date.UTC(2026, 9, 18));
  const d = declination(WMM2025, 36.019, 129.3435, at); // a city in south-east Korea
  assert.ok(near(d.decl, -8.7, 0.1), JSON.stringify(d));
  assert.equal(d.model, 'WMM-2025');
  assert.equal(declination(null, 36, 129, at).decl, null);
  assert.equal(declination(WMM2025, NaN, 129, at).decl, null);
  const late = declination(WMM2025, 36, 129, new Date(Date.UTC(2031, 0, 1)));
  assert.equal(late.decl, null);
  assert.match(late.why, /outside/);
});

test('GPS course is true north and ignored when stopped', () => {
  assert.deepEqual(courseFromCoords({ heading: 370, speed: 2 }), { deg: 10, frame: 'true' });
  assert.equal(courseFromCoords({ heading: 90, speed: 0.5 }), null);
  assert.equal(courseFromCoords({ heading: NaN, speed: 3 }), null);
  assert.equal(courseFromCoords(null), null);
});

test('circular smoothing, labels, calibration', () => {
  assert.equal(smoothHeading(null, 120), 120);
  assert.ok(Math.abs(smoothHeading(359, 1, 0.5)) < 1e-9);
  assert.ok(Math.abs(smoothHeading(1, 359, 0.5)) < 1e-9);
  assert.equal(smoothHeading(0, 100, 0.25), 25);
  assert.equal(smoothHeading(40, null), 40);
  assert.equal(cardinal(0), 'N');
  assert.equal(cardinal(44), 'NE');
  assert.equal(cardinal(293), 'NW');
  assert.equal(cardinal(null), '');
  assert.ok(needsCalibration(-1) && needsCalibration(45));
  assert.ok(!needsCalibration(10) && !needsCalibration(undefined));
});

test('map heading is true north only', () => {
  const mag10 = { deg: 10, frame: 'mag' }, course200 = { deg: 200, frame: 'true' };
  const a = mapHeading({ heading: mag10, course: course200, decl: D });
  assert.equal(a.src, 'compass');
  assert.ok(near(a.deg, 1.3, 1e-9));
  assert.deepEqual(mapHeading({ heading: mag10, course: course200, decl: null }), { deg: 200, frame: 'true', src: 'course' });
  assert.equal(mapHeading({ heading: mag10, decl: null }), null);
  assert.equal(mapHeading({ heading: 10, course: 200 }), null); // untagged numbers are refused
  assert.equal(mapHeading(), null);
});
