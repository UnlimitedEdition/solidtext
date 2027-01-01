// Edge treatments: quarter-circle samples and the box with chamfered or rounded edges.
import { checkBudget } from './mesh.mjs';

// sin of 90° * t / steps for t = 0..steps. Reading it backwards gives the cosine.
export function quarter(steps) {
  return Array.from({ length: steps + 1 }, (_, t) => Math.sin(t / steps * (Math.PI / 2)));
}

// The box is convex around the origin, so every triangle can be oriented alone.
function face(positions, indices, a, b, c) {
  const [ax, ay, az] = positions[a], p = positions[b], q = positions[c];
  const ux = p[0] - ax, uy = p[1] - ay, uz = p[2] - az;
  const vx = q[0] - ax, vy = q[1] - ay, vz = q[2] - az;
  const out = ax * (uy * vz - uz * vy) + ay * (uz * vx - ux * vz) + az * (ux * vy - uy * vx);
  if (out > 0) indices.push(a, b, c);
  else indices.push(a, c, b);
}

// An inner box swept by a ball of radius size, sampled with steps per quarter turn.
// Each of the 8 corners owns an octant patch; edge strips and flat faces reuse
// the patch boundaries, so there are no cracks or T-junctions. With one step the
// patch is a single triangle, which is the flat chamfer.
export function roundedBox(dimensions, size, steps) {
  const perCorner = (steps + 1) * (steps + 2) / 2;
  const vertices = 8 * perCorner;
  checkBudget(vertices, 2 * vertices - 4);
  const arc = quarter(steps);
  const half = dimensions.map(value => value / 2);
  const positions = [];
  const indices = [];
  // Patch point (i, j) leans i steps toward X, j toward Y and the rest toward Z.
  const at = (corner, i, j) => corner * perCorner + i * (steps + 1) - i * (i - 1) / 2 + j;
  for (let corner = 0; corner < 8; corner++) {
    for (let i = 0; i <= steps; i++) {
      for (let j = 0; i + j <= steps; j++) {
        const direction = [arc[i], arc[j], arc[steps - i - j]];
        // On the patch boundary the samples are already a unit circle.
        const norm = i && j && i + j < steps ? Math.hypot(...direction) : 1;
        // Measured from the outer face, so the outer dimensions stay exact.
        positions.push(direction.map((d, axis) =>
          (corner >> axis & 1 ? 1 : -1) * (half[axis] - size * (1 - d / norm))));
      }
    }
  }
  const add = (a, b, c) => face(positions, indices, a, b, c);
  const patch = (a, b, c, d) => { add(a, b, c); add(a, c, d); };
  for (let corner = 0; corner < 8; corner++) {
    for (let i = 0; i < steps; i++) {
      for (let j = 0; i + j < steps; j++) {
        add(at(corner, i, j), at(corner, i + 1, j), at(corner, i, j + 1));
        if (i + j < steps - 1) add(at(corner, i + 1, j), at(corner, i + 1, j + 1), at(corner, i, j + 1));
      }
    }
  }
  // Boundary arcs of a patch, one for the edges running along each axis.
  const arcs = [t => [0, t], t => [t, 0], t => [t, steps - t]];
  for (let axis = 0; axis < 3; axis++) {
    for (let low = 0; low < 8; low++) {
      if (low >> axis & 1) continue;
      const high = low | 1 << axis;
      for (let t = 0; t < steps; t++) {
        const a = arcs[axis](t), b = arcs[axis](t + 1);
        patch(at(low, ...a), at(high, ...a), at(high, ...b), at(low, ...b));
      }
    }
  }
  const tips = [[steps, 0], [0, steps], [0, 0]];
  for (let axis = 0; axis < 3; axis++) {
    const u = 1 << (axis + 1) % 3, v = 1 << (axis + 2) % 3;
    for (const side of [0, 1 << axis]) {
      patch(...[side, side | u, side | u | v, side | v].map(corner => at(corner, ...tips[axis])));
    }
  }
  return { positions, indices };
}
