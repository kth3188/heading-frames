# heading-frames

Phone compass headings for the web that never mix magnetic and true north.

Building a compass in the browser looks easy and is full of quiet errors:

- `360 - alpha` is only right when the phone lies **flat**. Held upright (the way people
  point a phone, or use the camera), the split between `alpha` and `gamma` is arbitrary and
  the result can be off by up to 180°.
- The phone compass is **magnetic** north. GPS course (`coords.heading`) and map bearings are
  **true** north. Mixing them puts arrows several degrees off; correcting twice doubles it.
- iOS gives `webkitCompassHeading` (magnetic, already tilt-handled by the OS); Android gives
  Euler angles on `deviceorientationabsolute`; plain `deviceorientation` alpha is relative to
  wherever the page started and is not a heading at all.
- True north needs the local magnetic declination, which needs a geomagnetic model.

This small, dependency-free ES module handles those:

- every heading carries its frame: `{ deg, frame: 'mag' | 'true' | 'grid' | 'rel' }`;
- `toTrue` / `toMag` are the only conversions, add the declination exactly once, and return
  `null` instead of guessing when the frame or declination is unknown;
- `headingSample` turns a device orientation event into a magnetic heading using the rotation
  matrix: the top of the screen when flat, the back of the phone when upright, with hysteresis
  so it does not flicker between them;
- offline declination from the bundled official **WMM2025** coefficients, checked against the
  100 official test values; plus UTM grid convergence and grid-magnetic angle.

## Install

```
npm install heading-frames
```

## Use

```js
import { headingSample, toTrue, courseFromCoords, mapHeading, declination, WMM2025 } from 'heading-frames';

let prev = null, decl = null;

navigator.geolocation.watchPosition((p) => {
  decl = declination(WMM2025, p.coords.latitude, p.coords.longitude, new Date()).decl;
});

addEventListener('deviceorientationabsolute', onEvent); // Android
addEventListener('deviceorientation', onEvent);         // iOS (webkitCompassHeading)

function onEvent(ev) {
  const mag = headingSample(ev, screen.orientation?.angle ?? 0, prev); // { deg, frame: 'mag', axis, cond }
  if (!mag) return;
  prev = mag;
  const tru = toTrue(mag, decl); // null until the declination is known
}

// For a north-up map: compass converted to true north, else GPS course, else null.
mapHeading({ heading: prev, course: courseFromCoords(gpsCoords), decl });
```

On iOS, call `DeviceOrientationEvent.requestPermission()` from a user gesture first.
A complete page is in [`example/index.html`](example/index.html) (serve it over HTTPS).

## API

| Function | Returns |
|---|---|
| `headingSample(event, screenAngle, prev)` | `{ deg, frame: 'mag', axis: 'ios' \| '-z' \| 'screen-up', cond, src }` or `null` |
| `courseFromCoords(coords, minSpeed = 1)` | `{ deg, frame: 'true' }` or `null` when slower than `minSpeed` m/s |
| `toTrue(sample, decl)` / `toMag(sample, decl)` | converted copy, or `null` |
| `tag(deg, frame)` | `{ deg, frame }` or `null` |
| `mapHeading({ heading, course, decl })` | `{ deg, frame: 'true', src: 'compass' \| 'course' }` or `null` |
| `smoothHeading(prev, next, factor)` | circular smoothing (359 → 1 goes the short way) |
| `cardinal(deg)` | `'N'`, `'NE'`, ... |
| `needsCalibration(iosAccuracyDeg)` | `true` when iOS reports poor accuracy |
| `declination(cof, lat, lng, date)` | `{ decl, why, model }`; `decl` is `null` outside the model's validity |
| `field(lat, lng, hKm, year, cof)` | full field `{ X, Y, Z, H, F, I, D }` |
| `convergence(lat, lng, zone?)`, `gridMagneticAngle(cof, lat, lng, date, zone?)` | UTM grid north |
| `rotation`, `axisHeading`, `pickAxis` | the underlying orientation geometry |
| `parseCOF(text)` | load another official WMM.COF; tampered files are rejected |

Declination is east positive: `true = magnetic + declination`.

## Status and limits

- The geometry, frame rules and WMM implementation are unit tested (`npm test`, 19 tests,
  including the 100 official WMM2025 test values).
- **Not yet measured in the field.** Real phone accuracy depends on sensor calibration
  (typically a few degrees), nearby metal and vehicles, and local crustal anomalies, none of
  which this library can correct. Field measurements and contributions are welcome.
- The upright handling on iOS is whatever the OS does for `webkitCompassHeading`.
- WMM2025 is valid until 2030.0; after that, load the next release with `parseCOF` (the
  fingerprint list will need the new release).

## License

MIT. The bundled WMM2025 data is a public domain product of NOAA NCEI and the British
Geological Survey; see [NOTICE](NOTICE).
