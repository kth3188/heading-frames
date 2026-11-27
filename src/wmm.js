// World Magnetic Model (WMM): magnetic declination, offline.
//
// Coefficients come from the official NOAA NCEI / British Geological Survey WMM.COF file,
// unmodified (see data/ and NOTICE). Standard method: geodetic -> geocentric spherical,
// spherical harmonics to the file's degree, Schmidt semi-normalised associated Legendre
// functions. Checked against the 100 official test values (test/wmm.test.js).
//
// WMM declination error is typically a few tenths of a degree (more where crustal anomalies
// are large), smaller than phone compass error. Outside a model's 5-year validity this
// returns null instead of extrapolating.

const A_REF = 6371.2; // reference radius of the coefficients, km
const WGS_A = 6378.137, WGS_F = 1 / 298.257223563;
const E2 = WGS_F * (2 - WGS_F);
const D2R = Math.PI / 180;
export const VALID_YEARS = 5;
// Fingerprint of known releases: sum over rows k (1-based) of k*(g + 2h + 3gdot + 5hdot) with
// coefficients x10 as integers. Changing any coefficient by 0.1 changes it. Not a crypto hash.
const KNOWN = { 'WMM-2025': -152746 };

const num = (v) => typeof v === 'number' && Number.isFinite(v);

/**
 * WMM.COF text -> { model, epoch, validUntil, released, degree, rows: [[n, m, g, h, gdot, hdot], ...] },
 * or null if the format is wrong, rows are missing, or the coefficients do not match a known release.
 */
export function parseCOF(text) {
  const lines = String(text == null ? '' : text).split(/\r?\n/);
  const head = /^\s*(\d{4}\.\d+)\s+(\S+)\s+(\S+)\s*$/.exec(lines[0] || '');
  if (!head) return null;
  const rows = [];
  let N = 0;
  for (let i = 1; i < lines.length; i++) {
    const l = lines[i].trim();
    if (!l) continue;
    if (/^9{10,}$/.test(l)) break;
    const p = l.split(/\s+/).map(Number);
    if (p.length !== 6 || !p.every(num) || p[1] > p[0] || p[0] < 1) return null;
    rows.push(p);
    if (p[0] > N) N = p[0];
  }
  if (rows.length !== (N * (N + 3)) / 2) return null;
  let fp = 0;
  rows.forEach((r, k) => {
    fp += (k + 1) * (Math.round(r[2] * 10) + 2 * Math.round(r[3] * 10) + 3 * Math.round(r[4] * 10) + 5 * Math.round(r[5] * 10));
  });
  if (KNOWN[head[2]] !== fp) return null;
  const epoch = Number(head[1]);
  return { model: head[2], epoch, validUntil: epoch + VALID_YEARS, released: head[3], degree: N, rows };
}

/** Date -> decimal year (UTC). */
export function decimalYear(date) {
  const y = date.getUTCFullYear();
  const start = Date.UTC(y, 0, 1), end = Date.UTC(y + 1, 0, 1);
  return y + (date.getTime() - start) / (end - start);
}

/**
 * Field elements at geodetic lat/lng (deg), height above the ellipsoid hKm, decimal year.
 * Returns { X, Y, Z, H, F, I, D } in nT and degrees, or null outside the validity period.
 */
export function field(lat, lng, hKm, year, cof) {
  if (!num(lat) || !num(lng) || !cof || !num(year) || Math.abs(lat) > 90) return null;
  if (year < cof.epoch || year > cof.validUntil) return null;
  const h = num(hKm) ? hKm : 0;
  const N = cof.degree;
  const grid = () => Array.from({ length: N + 1 }, () => new Array(N + 1).fill(0));
  const g = grid(), hh = grid();
  const dt = year - cof.epoch;
  for (const r of cof.rows) { g[r[0]][r[1]] = r[2] + dt * r[4]; hh[r[0]][r[1]] = r[3] + dt * r[5]; }
  // geodetic -> geocentric spherical
  const phi = lat * D2R, lam = lng * D2R;
  const sp = Math.sin(phi), cp = Math.cos(phi);
  const Rc = WGS_A / Math.sqrt(1 - E2 * sp * sp);
  const p = (Rc + h) * cp, z = (Rc * (1 - E2) + h) * sp;
  const r = Math.sqrt(p * p + z * z);
  const phic = Math.asin(z / r);
  const theta = Math.PI / 2 - phic; // colatitude
  const ct = Math.cos(theta);
  let st = Math.sin(theta);
  if (Math.abs(st) < 1e-10) st = 1e-10; // pole guard
  // Gauss-normalised Legendre functions, derivatives, Schmidt factors
  const P = grid(), dP = grid(), S = grid();
  P[0][0] = 1; S[0][0] = 1;
  for (let n = 1; n <= N; n++) {
    S[n][0] = (S[n - 1][0] * (2 * n - 1)) / n;
    for (let m = 0; m <= n; m++) {
      if (m > 0) S[n][m] = S[n][m - 1] * Math.sqrt(((n - m + 1) * (m === 1 ? 2 : 1)) / (n + m));
      if (n === m) {
        P[n][m] = st * P[n - 1][m - 1];
        dP[n][m] = st * dP[n - 1][m - 1] + ct * P[n - 1][m - 1];
      } else if (n === 1 && m === 0) {
        P[n][m] = ct;
        dP[n][m] = -st;
      } else {
        const K = n > 1 ? ((n - 1) * (n - 1) - m * m) / ((2 * n - 1) * (2 * n - 3)) : 0;
        const p2 = n > 1 ? P[n - 2][m] : 0, dp2 = n > 1 ? dP[n - 2][m] : 0;
        P[n][m] = ct * P[n - 1][m] - K * p2;
        dP[n][m] = ct * dP[n - 1][m] - st * P[n - 1][m] - K * dp2;
      }
    }
  }
  let Br = 0, Bt = 0, Bp = 0;
  const ar = A_REF / r;
  for (let n = 1; n <= N; n++) {
    const arn = Math.pow(ar, n + 2);
    for (let m = 0; m <= n; m++) {
      const Ps = S[n][m] * P[n][m], dPs = S[n][m] * dP[n][m];
      const cm = Math.cos(m * lam), sm = Math.sin(m * lam);
      const gc = g[n][m] * cm + hh[n][m] * sm;
      Br += (n + 1) * arn * gc * Ps;
      Bt -= arn * gc * dPs;
      Bp -= (arn * m * (-g[n][m] * sm + hh[n][m] * cm) * Ps) / st;
    }
  }
  // spherical -> geodetic components
  const Xp = -Bt, Yp = Bp, Zp = -Br;
  const psi = phic - phi;
  const X = Xp * Math.cos(psi) - Zp * Math.sin(psi);
  const Y = Yp;
  const Z = Xp * Math.sin(psi) + Zp * Math.cos(psi);
  const H = Math.sqrt(X * X + Y * Y);
  return { X, Y, Z, H, F: Math.sqrt(H * H + Z * Z), I: Math.atan2(Z, H) / D2R, D: Math.atan2(Y, X) / D2R };
}

/**
 * Declination (deg, east positive) at a place and time.
 * Returns { decl: number | null, why: '' or the reason it is unknown, model }.
 */
export function declination(cof, lat, lng, date = new Date(), hKm = 0) {
  if (!cof) return { decl: null, why: 'no coefficients', model: '' };
  if (!num(lat) || !num(lng)) return { decl: null, why: 'no position', model: cof.model };
  const t = date instanceof Date ? date.getTime() : NaN;
  if (!Number.isFinite(t)) return { decl: null, why: 'no time', model: cof.model };
  const f = field(lat, lng, hKm, decimalYear(date), cof);
  if (!f) return { decl: null, why: `outside ${cof.model} validity ${cof.epoch}-${cof.validUntil}`, model: cof.model };
  return { decl: f.D, why: '', model: cof.model };
}

/** UTM zone 1..60 (Norway/Svalbard exceptions are not handled). */
export const utmZone = (lng) => Math.min(60, Math.max(1, Math.floor((lng + 180) / 6) + 1));
export const centralMeridian = (lng) => -183 + 6 * utmZone(lng);

/** UTM grid convergence (deg): positive when grid north is east of true north. */
export function convergence(lat, lng, zone) {
  if (!num(lat) || !num(lng)) return null;
  const z = num(zone) && zone >= 1 && zone <= 60 ? Math.round(zone) : utmZone(lng);
  const dl = (lng - (-183 + 6 * z)) * D2R;
  return Math.atan(Math.tan(dl) * Math.sin(lat * D2R)) / D2R;
}

/**
 * Grid-magnetic angle (deg) = declination - convergence: positive when magnetic north is east
 * of grid north. Returns { gm, decl, conv, zone, model, year } or { gm: null, why }.
 */
export function gridMagneticAngle(cof, lat, lng, date = new Date(), zone, hKm = 0) {
  const d = declination(cof, lat, lng, date, hKm);
  if (d.decl == null) return { gm: null, why: d.why };
  const z = num(zone) && zone >= 1 && zone <= 60 ? Math.round(zone) : utmZone(lng);
  const c = convergence(lat, lng, z);
  return { gm: d.decl - c, decl: d.decl, conv: c, zone: z, model: cof.model, year: Math.round(decimalYear(date) * 100) / 100 };
}
