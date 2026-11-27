// Headings that carry their reference frame, so magnetic and true north are never mixed.
//
// Every heading is { deg, frame } with frame one of:
//   'mag'  magnetic north  - phone compass (Android deviceorientationabsolute, and iOS
//                            webkitCompassHeading, which WebKit fills from magneticHeading)
//   'true' true north      - GPS course (W3C Geolocation coords.heading), map bearings
//   'grid' grid north      - map grids such as UTM
//   'rel'  relative        - no fixed reference
// Converting between frames happens only in toTrue / toMag, which add or subtract the
// magnetic declination exactly once (true = magnetic + declination, east positive).
// Calling toTrue on a value that is already true returns it unchanged: no double correction.
// If the frame or the declination is unknown the result is null; nothing is guessed.

import { rotation, pickAxis, axisHeading } from './orientation.js';

export const FRAMES = Object.freeze(['mag', 'true', 'grid', 'rel']);
export const COURSE_MIN_SPEED = 1.0; // m/s: GPS course below this speed is noise
export const SMOOTH = 0.25;
export const ACCURACY_WARN_DEG = 30;
export const DECL_MAX = 90; // larger declinations are treated as errors
const DIRS = Object.freeze(['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']);

/** Normalise to 0..360, or null. Note: null and '' stay null (Number(null) would be 0 = north). */
export function norm(deg) {
  if (deg == null || deg === '') return null;
  const d = Number(deg);
  if (!Number.isFinite(d)) return null;
  return ((d % 360) + 360) % 360;
}

/** A frame-tagged heading { deg, frame }, or null if the value or frame is invalid. */
export function tag(deg, frame) {
  const d = norm(deg);
  return d == null || !FRAMES.includes(frame) ? null : { deg: d, frame };
}

function declOk(decl) {
  return typeof decl === 'number' && Number.isFinite(decl) && Math.abs(decl) <= DECL_MAX ? decl : null;
}

/** To true north. 'true' -> unchanged; 'mag' -> deg + declination; anything else -> null. */
export function toTrue(sample, decl) {
  if (!sample || typeof sample !== 'object') return null;
  const d = norm(sample.deg);
  if (d == null) return null;
  if (sample.frame === 'true') return { ...sample, deg: d };
  if (sample.frame === 'mag') {
    const D = declOk(decl);
    return D == null ? null : { ...sample, deg: norm(d + D), frame: 'true', decl: D };
  }
  return null;
}

/** To magnetic north: the mirror of toTrue. */
export function toMag(sample, decl) {
  if (!sample || typeof sample !== 'object') return null;
  const d = norm(sample.deg);
  if (d == null) return null;
  if (sample.frame === 'mag') return { ...sample, deg: d };
  if (sample.frame === 'true') {
    const D = declOk(decl);
    return D == null ? null : { ...sample, deg: norm(d - D), frame: 'mag', decl: D };
  }
  return null;
}

/**
 * A DeviceOrientationEvent-like object -> magnetic heading sample
 * { deg, frame: 'mag', axis, cond, src }, or null.
 *  - iOS: webkitCompassHeading as is (axis 'ios', chosen by the OS; cond null).
 *    A negative value means "not calibrated" and gives null.
 *  - Android absolute: rotation matrix; axis '-z' (upright) or 'screen-up' (flat),
 *    cond = horizontal part of the chosen axis (1 = well defined). Missing beta/gamma = flat.
 *  - alpha without an absolute reference is not a heading: null.
 * `screenAngle` = screen.orientation.angle; `prev` = previous sample (axis hysteresis).
 */
export function headingSample(ev, screenAngle, prev) {
  if (!ev) return null;
  const wk = ev.webkitCompassHeading;
  if (Number.isFinite(wk) && wk >= 0) {
    return { deg: norm(wk), frame: 'mag', axis: 'ios', cond: null, src: 'ios' };
  }
  if (ev.absolute === true && Number.isFinite(ev.alpha)) {
    const sa = Number(screenAngle) || 0;
    const R = rotation(ev.alpha, Number.isFinite(ev.beta) ? ev.beta : 0, Number.isFinite(ev.gamma) ? ev.gamma : 0);
    const axis = pickAxis(R, prev && prev.axis);
    const h = axisHeading(R, axis, sa);
    if (h.deg == null) return null;
    return { deg: h.deg, frame: 'mag', axis, cond: h.horiz, src: 'absolute' };
  }
  return null;
}

/** GPS coords -> course { deg, frame: 'true' }, or null when stopped or missing. */
export function courseFromCoords(coords, minSpeed = COURSE_MIN_SPEED) {
  if (!coords) return null;
  const { heading: h, speed: v } = coords;
  if (!Number.isFinite(h) || !Number.isFinite(v) || v < minSpeed) return null;
  return tag(h, 'true');
}

/** Circular smoothing: 359 -> 1 goes the short way. Same-frame numbers only. */
export function smoothHeading(prev, next, factor = SMOOTH) {
  const n = norm(next);
  if (n == null) return norm(prev);
  const p = norm(prev);
  if (p == null) return n;
  const k = Number.isFinite(factor) ? Math.min(1, Math.max(0, factor)) : SMOOTH;
  let diff = n - p;
  if (diff > 180) diff -= 360;
  if (diff < -180) diff += 360;
  return norm(p + diff * k);
}

/** 8-point compass label ('N', 'NE', ...), or '' . */
export function cardinal(deg) {
  const d = norm(deg);
  return d == null ? '' : DIRS[Math.round(d / 45) % 8];
}

/** iOS accuracy in degrees -> should the user calibrate? Unknown (Android) -> false. */
export function needsCalibration(accuracyDeg, warnDeg = ACCURACY_WARN_DEG) {
  if (!Number.isFinite(accuracyDeg)) return false;
  return accuracyDeg < 0 || accuracyDeg > warnDeg;
}

/**
 * Heading for a north-up map (true north only).
 * Uses the compass converted to true north when the declination is known, else the GPS
 * course, else null. A magnetic heading is never drawn on a true-north map unconverted.
 */
export function mapHeading({ heading, course, decl } = {}) {
  const h = toTrue(heading, decl);
  if (h) return { deg: h.deg, frame: 'true', src: 'compass' };
  const c = toTrue(course, decl);
  if (c) return { deg: c.deg, frame: 'true', src: 'course' };
  return null;
}
