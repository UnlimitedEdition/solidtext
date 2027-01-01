import { geometryError } from './mesh.mjs';

// Orientations must agree for edge crossings and ear clipping. Integer input
// fits exactly in binary64 under the profile limits. For other input represent
// every binary64 coordinate as an integer times the same power of two.
function predicatePoints(points) {
  if (points.every(([x, z]) => Number.isInteger(x) && Number.isInteger(z))) return points;
  const view = new DataView(new ArrayBuffer(8));
  let unit = 2046;
  const parts = points.map(pair => pair.map(value => {
    if (value === 0) return null;
    view.setFloat64(0, Math.abs(value));
    const exponent = view.getUint16(0) >>> 4;
    const scale = Math.max(1, exponent);
    const fraction = view.getBigUint64(0) & ((1n << 52n) - 1n);
    const mantissa = exponent === 0 ? fraction : fraction + (1n << 52n);
    unit = Math.min(scale, unit);
    return [value < 0 ? -mantissa : mantissa, scale];
  }));
  return parts.map(pair => pair.map(part => part ? part[0] << BigInt(part[1] - unit) : 0n));
}

function turn(a, b, c) {
  const d = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
  return d > 0 ? 1 : d < 0 ? -1 : 0;
}

function separated(a, b, c, d) {
  return (a < c && a < d && b < c && b < d) || (a > c && a > d && b > c && b > d);
}

function intersects(a, b, c, d) {
  if (separated(a[0], b[0], c[0], d[0]) || separated(a[1], b[1], c[1], d[1])) return false;
  return turn(a, b, c) * turn(a, b, d) <= 0 && turn(c, d, a) * turn(c, d, b) <= 0;
}

function checkLoop(points, code) {
  const n = points.length;
  const unique = new Set(points.map(pair => pair.join(',')));
  if (unique.size !== n) geometryError(code, 'Repeated profile vertex. The loop closes implicitly.');
  const p = predicatePoints(points);
  let area = p[0][0] - p[0][0];
  for (let i = 0; i < n; i++) {
    const prev = p[(i + n - 1) % n], a = p[i], b = p[(i + 1) % n];
    area += a[0] * b[1] - b[0] * a[1];
    if (turn(prev, a, b) === 0 &&
        (separated(a[0], a[0], prev[0], b[0]) || separated(a[1], a[1], prev[1], b[1]))) {
      geometryError(code, 'Overlapping consecutive profile edges.');
    }
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      if (intersects(a, b, p[j], p[(j + 1) % n])) {
        geometryError(code, 'Profile edges cross or touch.');
      }
    }
  }
  if (!(area > 0 || area < 0)) geometryError(code, 'Zero-area profile.');
  return { p, clockwise: area < 0 };
}

function isEar(p, active, a, b, c) {
  if (turn(p[a], p[b], p[c]) <= 0) return false;
  for (const i of active) {
    if (i === a || i === b || i === c) continue;
    // Include the diagonal boundary so clipping never strands a collinear point.
    if (turn(p[a], p[b], p[i]) >= 0 && turn(p[b], p[c], p[i]) >= 0 &&
        turn(p[c], p[a], p[i]) >= 0) return false;
  }
  return true;
}

export function triangulateProfile(points) {
  const { p, clockwise } = checkLoop(points, 'G_PROFILE');
  const preview = points.map(([x, z]) => [Math.fround(x), Math.fround(z)]);
  if (checkLoop(preview, 'G_PRECISION').clockwise !== clockwise) {
    geometryError('G_PRECISION', 'Profile winding changes at binary32 precision.');
  }
  const loop = Array.from({ length: p.length }, (_, i) => i);
  if (clockwise) loop.reverse();
  const active = loop.slice();
  const triangles = [];
  while (active.length >= 3) {
    const n = active.length;
    for (let i = 0; i < n; i++) {
      const a = active[(i + n - 1) % n], b = active[i], c = active[(i + 1) % n];
      if (!isEar(p, active, a, b, c)) continue;
      triangles.push([a, b, c]);
      active.splice(i, 1);
      break;
    }
    if (active.length === n) geometryError('G_PROFILE', 'Cannot triangulate the simple profile.');
  }
  return { loop, triangles };
}
