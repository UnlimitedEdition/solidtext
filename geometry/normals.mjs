// Shading normals shared by the preview and GLB export. Gently curved strips
// are smoothed; rims, profile corners and caps stay sharp (about 29.5 degrees).
const SMOOTH = 0.87;
const unit = v => { const l = Math.hypot(...v); return v.map(x => x / l); };
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cache = new WeakMap();

// One normal per triangle corner, in index order. Corner angles weight the
// average, so the diagonal chosen for a quad does not tilt the result.
export function cornerNormals(mesh) {
  const prior = Object.isFrozen(mesh) && cache.get(mesh);
  if (prior) return prior;
  const { positions, indices } = mesh;
  const faces = [], around = positions.map(() => new Map());
  for (let i = 0; i < indices.length; i += 3) {
    const p = [0, 1, 2].map(k => positions[indices[i + k]]);
    const sides = [0, 1, 2].map(k => unit(p[(k + 1) % 3].map((x, j) => x - p[k][j])));
    const d = p[1].map((x, j) => x - p[0][j]), e = p[2].map((x, j) => x - p[0][j]);
    const n = unit([d[1] * e[2] - d[2] * e[1], d[2] * e[0] - d[0] * e[2], d[0] * e[1] - d[1] * e[0]]);
    faces.push(n);
    for (let k = 0; k < 3; k++) {
      const angle = Math.acos(Math.max(-1, Math.min(1, -dot(sides[k], sides[(k + 2) % 3]))));
      // Coplanar faces share one record. This keeps large flat fans linear.
      const key = n.map(x => Math.round(x * 1e6)).join(), list = around[indices[i + k]], known = list.get(key);
      if (known) known.angle += angle; else list.set(key, { n, angle });
    }
  }
  const result = indices.map((vertex, i) => {
    const base = faces[Math.floor(i / 3)], sum = [0, 0, 0];
    for (const { n, angle } of around[vertex].values()) {
      if (dot(n, base) > SMOOTH) for (let j = 0; j < 3; j++) sum[j] += n[j] * angle;
    }
    return Math.hypot(...sum) > 0 ? unit(sum) : base;
  });
  if (Object.isFrozen(mesh)) cache.set(mesh, result);
  return result;
}
