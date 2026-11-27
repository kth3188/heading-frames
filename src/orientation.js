// Device orientation (W3C DeviceOrientation Euler angles) -> rotation matrix -> axis heading.
//
// Why: the common formula `360 - alpha + screenAngle` is only right when the phone lies flat.
// When the phone is held upright (beta near 90), how the rotation splits between alpha and
// gamma is arbitrary, and that formula can be off by up to 180 degrees. The heading of the
// back of the phone is -(alpha + gamma) there (W3C DeviceOrientation, Appendix A).
//
// Frame: W3C ZXY, R = Rz(alpha) * Rx(beta) * Ry(gamma), device frame (x right, y up the screen,
// z out of the screen) -> earth frame (x east, y north, z up). R is row-major, 9 numbers.
//
// Two axes:
//   '-z'        the back of the phone (where the rear camera looks): well defined when upright.
//   'screen-up' the top edge of the screen (honours screen rotation): well defined when flat.
//               When flat it equals the classic formula 360 - alpha + screenAngle.
// pickAxis switches to '-z' when the horizontal part of -z reaches sin(50 deg) and back to
// 'screen-up' only below sin(40 deg) (hysteresis). The two axes are orthogonal, so the chosen
// axis always has a horizontal part of at least sin(40 deg).
//
// Scope: geometry only. Sensor noise and magnetic disturbance are not handled here.

const D = Math.PI / 180;
export const UP_ENTER_DEG = 50;
export const UP_LEAVE_DEG = 40;
export const UP_ENTER = Math.sin(UP_ENTER_DEG * D);
export const UP_LEAVE = Math.sin(UP_LEAVE_DEG * D);
export const MIN_HORIZ = 1e-6; // an almost vertical axis has no heading
export const AXES = Object.freeze(['-z', 'screen-up']);

const num = (v) => typeof v === 'number' && Number.isFinite(v);
export const norm360 = (d) => ((d % 360) + 360) % 360;

/** W3C ZXY rotation matrix from degrees, or null if any angle is not a finite number. */
export function rotation(alpha, beta, gamma) {
  if (!num(alpha) || !num(beta) || !num(gamma)) return null;
  const a = alpha * D, b = beta * D, g = gamma * D;
  const ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b);
  const cg = Math.cos(g), sg = Math.sin(g);
  return [
    ca * cg - sa * sb * sg, -sa * cb, ca * sg + sa * sb * cg,
    sa * cg + ca * sb * sg, ca * cb, sa * sg - ca * sb * cg,
    -cb * sg, sb, cb * cg,
  ];
}

/** Screen rotation angle -> [sin, cos], exact for the four right angles. */
export function screenSinCos(screenAngle) {
  const t = num(screenAngle) ? norm360(screenAngle) : 0;
  if (t === 0) return [0, 1];
  if (t === 90) return [1, 0];
  if (t === 180) return [0, -1];
  if (t === 270) return [-1, 0];
  return [Math.sin(t * D), Math.cos(t * D)];
}

/**
 * Earth-frame vector [east, north, up] of an axis, or null.
 * '-z' = R * (0, 0, -1). 'screen-up' = R * (sin t, cos t, 0) with t = screen rotation angle.
 */
export function axisVector(R, axis, screenAngle) {
  if (!Array.isArray(R) || R.length !== 9) return null;
  if (axis === '-z') return [-R[2], -R[5], -R[8]];
  if (axis === 'screen-up') {
    const [s, c] = screenSinCos(screenAngle);
    return [R[0] * s + R[1] * c, R[3] * s + R[4] * c, R[6] * s + R[7] * c];
  }
  return null;
}

/**
 * Heading of an axis: { deg: 0..360 clockwise from the sensor's north, or null,
 * horiz: horizontal part 0..1 (1 = well defined) }.
 */
export function axisHeading(R, axis, screenAngle) {
  const v = axisVector(R, axis, screenAngle);
  if (!v) return { deg: null, horiz: 0 };
  const horiz = Math.hypot(v[0], v[1]);
  return { deg: horiz < MIN_HORIZ ? null : norm360(Math.atan2(v[0], v[1]) / D), horiz };
}

/**
 * Which axis to measure: '-z' (upright), 'screen-up' (flat) or null (no matrix).
 * `prev` is the previous choice; without it we start flat.
 */
export function pickAxis(R, prev) {
  const v = axisVector(R, '-z');
  if (!v) return null;
  const h = Math.hypot(v[0], v[1]);
  if (prev === '-z') return h < UP_LEAVE ? 'screen-up' : '-z';
  return h >= UP_ENTER ? '-z' : 'screen-up';
}
