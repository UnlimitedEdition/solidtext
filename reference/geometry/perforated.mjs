// Prismatic solids with through-holes along Y. Contours are validated exactly,
// then bridged into one loop and ear-clipped. A positive orientation of every
// triangle together with the paired-edge check in mesh.mjs proves the covering.
import { checkBudget, geometryError } from './mesh.mjs';
import { orient } from './predicates.mjs';

export const holeLimits = Object.freeze({ holes: 64, points: 2048 });

const span = (a, b, c, d) => (a < c && a < d && b < c && b < d) || (a > c && a > d && b > c && b > d);
function touches(a, b, c, d) {
  if (span(a[0], b[0], c[0], d[0]) || span(a[1], b[1], c[1], d[1])) return false;
  return orient(a, b, c) * orient(a, b, d) <= 0 && orient(c, d, a) * orient(c, d, b) <= 0;
}

function winding(points, code) {
  // The lowest, then leftmost vertex is convex, so its turn gives the sign.
  const n = points.length;
  let k = 0;
  for (let i = 1; i < n; i++) {
    if (points[i][1] < points[k][1] || (points[i][1] === points[k][1] && points[i][0] < points[k][0])) k = i;
  }
  const sign = orient(points[(k + n - 1) % n], points[k], points[(k + 1) % n]);
  if (sign) return sign;
  let area = 0;
  for (let i = 0; i < n; i++) {
    const a = points[i], b = points[(i + 1) % n];
    area += (a[0] - points[0][0]) * (b[1] - points[0][1]) - (b[0] - points[0][0]) * (a[1] - points[0][1]);
  }
  if (!area) geometryError(code, 'Zero-area profile.');
  return Math.sign(area);
}

function contains(loop, p) {
  let inside = false;
  for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
    const a = loop[j], b = loop[i];
    if ((a[1] > p[1]) !== (b[1] > p[1])) {
      const side = orient(a, b, p);
      if (b[1] > a[1] ? side > 0 : side < 0) inside = !inside;
    }
  }
  return inside;
}

function checkContours(contours, code) {
  const edges = [];
  contours.forEach((points, c) => points.forEach((a, i) => {
    edges.push({ a, b: points[(i + 1) % points.length], c, i, n: points.length });
  }));
  for (let i = 0; i < edges.length; i++) {
    const e = edges[i];
    for (let j = i + 1; j < edges.length; j++) {
      const f = edges[j];
      if (e.c === f.c && (f.i === e.i + 1 || (e.i === 0 && f.i === f.n - 1))) continue;
      if (touches(e.a, e.b, f.a, f.b)) {
        geometryError(code, e.c === f.c ? 'Profile edges cross or touch.'
          : e.c === 0 ? 'Hole ' + (f.c - 1) + ' crosses or touches the outer contour.'
          : 'Holes ' + (e.c - 1) + ' and ' + (f.c - 1) + ' cross or touch.');
      }
    }
  }
  for (let i = 1; i < contours.length; i++) {
    if (!contains(contours[0], contours[i][0])) geometryError(code, 'Hole ' + (i - 1) + ' lies outside the outer contour.');
    for (let j = 1; j < contours.length; j++) {
      if (i !== j && contains(contours[j], contours[i][0])) {
        geometryError(code, 'Hole ' + (i - 1) + ' lies inside hole ' + (j - 1) + '.');
      }
    }
  }
  return contours.map(points => winding(points, code));
}

// Is the direction toward q inside the polygon at this occurrence of a vertex?
function opensToward(p, loop, k, q) {
  const n = loop.length, a = p[loop[(k + n - 1) % n]], b = p[loop[k]], c = p[loop[(k + 1) % n]];
  const left = orient(a, b, q) > 0, right = orient(b, c, q) > 0;
  return orient(a, b, c) >= 0 ? left && right : left || right;
}

function bridge(p, loop, holes) {
  const open = (a, b) => {
    const clear = ring => {
      for (let i = 0; i < ring.length; i++) {
        const c = ring[i], d = ring[(i + 1) % ring.length];
        // An edge that shares an endpoint may not run along the bridge.
        if (c === a || c === b || d === a || d === b) {
          const shared = c === a || c === b ? c : d, far = shared === c ? d : c;
          const other = shared === a ? b : a;
          if (far !== other && orient(p[shared], p[other], p[far]) === 0 &&
              (p[far][0] - p[shared][0]) * (p[other][0] - p[shared][0]) +
              (p[far][1] - p[shared][1]) * (p[other][1] - p[shared][1]) > 0) return false;
          continue;
        }
        if (touches(p[a], p[b], p[c], p[d])) return false;
      }
      return true;
    };
    return clear(loop) && holes.every(clear);
  };
  const attempt = ({ k, h, m }) => {
    if (!opensToward(p, loop, k, p[holes[h][m]]) || !open(loop[k], holes[h][m])) return null;
    const ring = holes[h];
    const inserted = [...ring.slice(m), ...ring.slice(0, m + 1), loop[k]];
    return { loop: [...loop.slice(0, k + 1), ...inserted, ...loop.slice(k + 1)], holes: holes.filter((_, i) => i !== h) };
  };
  const nearest = [];
  for (let h = 0; h < holes.length; h++) for (let m = 0; m < holes[h].length; m++) {
    const q = p[holes[h][m]];
    let best = null;
    for (let k = 0; k < loop.length; k++) {
      const d = Math.hypot(p[loop[k]][0] - q[0], p[loop[k]][1] - q[1]);
      if (!best || d < best.d) best = { d, k, h, m };
    }
    nearest.push(best);
  }
  nearest.sort((a, b) => a.d - b.d || a.h - b.h || a.m - b.m);
  for (const candidate of nearest) {
    const result = attempt(candidate);
    if (result) return result;
  }
  for (let h = 0; h < holes.length; h++) for (let m = 0; m < holes[h].length; m++) for (let k = 0; k < loop.length; k++) {
    const result = attempt({ k, h, m });
    if (result) return result;
  }
  geometryError('G_PROFILE', 'Cannot connect a hole to the outer contour.');
}

function clip(p, loop) {
  const n = loop.length, next = loop.map((_, i) => (i + 1) % n), prev = loop.map((_, i) => (i + n - 1) % n);
  const at = i => p[loop[i]];
  const reflex = loop.map((_, i) => orient(at(prev[i]), at(i), at(next[i])) <= 0);
  const triangles = [];
  let left = n, i = 0, misses = 0;
  while (left > 3) {
    const a = prev[i], c = next[i];
    let ear = !reflex[i];
    if (ear) {
      const A = at(a), B = at(i), C = at(c);
      const x0 = Math.min(A[0], B[0], C[0]), x1 = Math.max(A[0], B[0], C[0]);
      const z0 = Math.min(A[1], B[1], C[1]), z1 = Math.max(A[1], B[1], C[1]);
      // Only a reflex vertex can obstruct an ear. Include the boundary.
      for (let k = next[c]; k !== a; k = next[k]) {
        if (!reflex[k] || loop[k] === loop[a] || loop[k] === loop[i] || loop[k] === loop[c]) continue;
        const P = at(k);
        if (P[0] < x0 || P[0] > x1 || P[1] < z0 || P[1] > z1) continue;
        if (orient(A, B, P) >= 0 && orient(B, C, P) >= 0 && orient(C, A, P) >= 0) { ear = false; break; }
      }
    }
    if (ear) {
      triangles.push([loop[a], loop[i], loop[c]]);
      next[a] = c; prev[c] = a; left--; misses = 0;
      reflex[a] = orient(at(prev[a]), at(a), at(c)) <= 0;
      reflex[c] = orient(at(a), at(c), at(next[c])) <= 0;
      i = next[c]; // Skipping one vertex spreads the fans and limits slivers.
    } else {
      i = c;
      if (++misses > left) geometryError('G_PROFILE', 'Cannot triangulate the perforated profile.');
    }
  }
  if (orient(at(prev[i]), at(i), at(next[i])) <= 0) geometryError('G_PROFILE', 'Cannot triangulate the perforated profile.');
  triangles.push([loop[prev[i]], loop[i], loop[next[i]]]);
  return triangles;
}

// Ear clipping can leave needle triangles between aligned holes. Flip shared
// edges toward the constrained Delaunay triangulation, which has none that
// can be avoided. Contour edges belong to one triangle and never flip.
function relax(p, triangles) {
  const owner = new Map(), n = p.length, key = (a, b) => a * n + b;
  triangles.forEach((t, i) => { for (let k = 0; k < 3; k++) owner.set(key(t[k], t[(k + 1) % 3]), i); });
  const angle = (o, a, b) => {
    const ux = p[a][0] - p[o][0], uz = p[a][1] - p[o][1], vx = p[b][0] - p[o][0], vz = p[b][1] - p[o][1];
    return Math.atan2(Math.abs(ux * vz - uz * vx), ux * vx + uz * vz);
  };
  const queue = [...owner.keys()];
  let budget = 40 * triangles.length + 1000;
  while (queue.length && budget-- > 0) {
    const edge = queue.pop(), a = Math.floor(edge / n), b = edge % n, i = owner.get(edge), j = owner.get(key(b, a));
    if (i === undefined || j === undefined) continue;
    const c = triangles[i].find(v => v !== a && v !== b), d = triangles[j].find(v => v !== a && v !== b);
    if (c === d || owner.has(key(c, d)) || owner.has(key(d, c))) continue;
    if (!(angle(c, a, b) + angle(d, a, b) > Math.PI + 1e-9)) continue;
    if (orient(p[c], p[a], p[d]) <= 0 || orient(p[d], p[b], p[c]) <= 0) continue;
    owner.delete(edge); owner.delete(key(b, a));
    triangles[i] = [c, a, d]; triangles[j] = [d, b, c];
    for (const t of [i, j]) for (let k = 0; k < 3; k++) {
      const e = key(triangles[t][k], triangles[t][(k + 1) % 3]);
      owner.set(e, t);
      if (k !== 2) queue.push(e);
    }
  }
  return triangles;
}

export function perforatedPrism(height, outer, holes) {
  const contours = [outer, ...holes];
  const total = contours.reduce((n, points) => n + points.length, 0);
  if (total > holeLimits.points) geometryError('G_LIMIT', 'A perforated profile may contain at most ' + holeLimits.points + ' points.');
  checkBudget(2 * total, 4 * total + 4 * holes.length - 4);
  const signs = checkContours(contours, 'G_PROFILE');
  const narrow = checkContours(contours.map(c => c.map(q => q.map(Math.fround))), 'G_PRECISION');
  if (signs.some((s, i) => s !== narrow[i])) geometryError('G_PRECISION', 'Profile winding changes at binary32 precision.');
  const points = contours.flat();
  let offset = 0;
  const rings = contours.map((contour, c) => {
    const ring = contour.map((_, i) => offset + i);
    offset += contour.length;
    // Material stays on the left: outer counterclockwise, holes clockwise.
    return signs[c] === (c ? -1 : 1) ? ring : ring.reverse();
  });
  let state = { loop: rings[0], holes: rings.slice(1) };
  while (state.holes.length) state = bridge(points, state.loop, state.holes);
  const positions = [], indices = [];
  for (const y of [-height / 2, height / 2]) for (const [x, z] of points) positions.push([x, y, z]);
  for (const [a, b, c] of relax(points, clip(points, state.loop))) indices.push(a, b, c, c + total, b + total, a + total);
  for (const ring of rings) for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    indices.push(a, a + total, b + total, a, b + total, b);
  }
  return { positions, indices };
}
