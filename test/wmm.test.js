import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  parseCOF, field, decimalYear, convergence, gridMagneticAngle, utmZone, centralMeridian, WMM2025, WMM2025_COF,
} from '../index.js';

const cofText = readFileSync(new URL('../data/WMM.COF', import.meta.url), 'utf8');

test('bundled coefficients are the official file', () => {
  assert.equal(WMM2025_COF, cofText);
  const C = parseCOF(cofText);
  assert.equal(C.model, 'WMM-2025');
  assert.equal(C.epoch, 2025);
  assert.equal(C.validUntil, 2030);
  assert.equal(C.degree, 12);
  assert.equal(C.rows.length, 90);
  assert.deepEqual(C.rows[0], [1, 0, -29351.8, 0, 12, 0]);
  assert.deepEqual(WMM2025, C);
});

test('tampered or broken coefficient files are rejected', () => {
  assert.equal(parseCOF(cofText.replace('-29351.8', '-29351.9')), null);
  assert.equal(parseCOF(cofText.replace('WMM-2025', 'WMM-2099')), null);
  assert.equal(parseCOF(cofText.replace(/\n\s*12 12[^\n]*/, '')), null);
  assert.equal(parseCOF(cofText.replace('  1  1', '  1  x')), null);
  assert.equal(parseCOF(''), null);
  assert.equal(parseCOF(null), null);
});

test('matches the 100 official WMM2025 test values', () => {
  const rows = readFileSync(new URL('./fixtures/WMM2025_TestValues.txt', import.meta.url), 'utf8')
    .split(/\r?\n/).filter((l) => l.trim() && !l.startsWith('#'));
  assert.equal(rows.length, 100);
  const worst = { D: 0, I: 0, X: 0, Y: 0, Z: 0, F: 0 };
  for (const l of rows) {
    const [yr, h, lat, lng, D, I, , X, Y, Z, F] = l.trim().split(/\s+/).map(Number);
    const f = field(lat, lng, h, yr, WMM2025);
    for (const [k, want] of Object.entries({ D, I, X, Y, Z, F })) worst[k] = Math.max(worst[k], Math.abs(f[k] - want));
  }
  // components are given to 6 decimals (within 0.01 nT); angles to 2 decimals (rounding width 0.005 deg)
  for (const k of ['X', 'Y', 'Z', 'F']) assert.ok(worst[k] < 0.01, `${k} ${worst[k]}`);
  assert.ok(worst.D <= 0.005 && worst.I <= 0.005, JSON.stringify(worst));
});

test('UTM convergence and grid-magnetic angle', () => {
  assert.equal(utmZone(127), 52);
  assert.equal(centralMeridian(127), 129);
  assert.ok(Math.abs(convergence(37.5, 129)) < 1e-12);
  assert.ok(convergence(37.5, 127) < 0 && convergence(37.5, 131) > 0);
  const at = new Date(Date.UTC(2026, 8, 24));
  const g = gridMagneticAngle(WMM2025, 37.5, 127.0, at);
  assert.ok(Math.abs(g.gm - (g.decl - g.conv)) < 1e-12);
  assert.equal(g.year, 2026.73);
  const z51 = gridMagneticAngle(WMM2025, 37.5, 125.05, at);
  const z52 = gridMagneticAngle(WMM2025, 37.5, 125.05, at, 52);
  assert.equal(z51.zone, 51);
  assert.equal(z52.zone, 52);
  assert.ok(z52.conv < -2 && z51.conv > 0);
  assert.equal(gridMagneticAngle(WMM2025, 37.5, 127, new Date(Date.UTC(2031, 0, 1))).gm, null);
  assert.equal(gridMagneticAngle(null, 37, 127, at).gm, null);
  assert.equal(field(91, 0, 0, 2026, WMM2025), null);
});

test('decimal year', () => {
  assert.ok(Math.abs(decimalYear(new Date(Date.UTC(2026, 0, 1))) - 2026) < 1e-12);
  assert.ok(Math.abs(decimalYear(new Date(Date.UTC(2026, 6, 2, 12))) - 2026.5) < 1e-9);
});
