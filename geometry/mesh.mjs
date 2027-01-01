// K2 local coordinates use millimetres. All storage sizes are checked before allocation.
export const coordinateLimit = 100_000;

export function geometryError(code, message) {
  throw Object.assign(new Error(message), { code });
}

export function checkBudget(vertices, triangles) {
  if (vertices > 40_000 || triangles > 70_000) {
    geometryError('G_LIMIT', 'A mesh may contain at most 40000 vertices and 70000 triangles.');
  }
}

function readPositions(positions) {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  const rounded = new Array(positions.length);
  const exactKeys = new Set();
  const previewKeys = new Set();
  for (let i = 0; i < positions.length; i++) {
    const p = positions[i];
    if (!Array.isArray(p) || p.length !== 3) {
      geometryError('G_MESH', 'Each vertex needs exactly three coordinates.');
    }
    const q = new Array(3);
    for (let axis = 0; axis < 3; axis++) {
      const value = p[axis];
      if (!Number.isFinite(value) || Math.abs(value) > coordinateLimit) {
        geometryError('G_RANGE', 'Vertex coordinates must be finite and within ±100000 mm.');
      }
      min[axis] = Math.min(min[axis], value);
      max[axis] = Math.max(max[axis], value);
      q[axis] = Math.fround(value);
    }
    const key = p.join(',');
    const previewKey = q.join(',');
    if (exactKeys.has(key)) geometryError('G_MESH', 'Duplicate vertex position.');
    if (previewKeys.has(previewKey)) geometryError('G_PRECISION', 'Vertices coincide at binary32 precision.');
    exactKeys.add(key);
    previewKeys.add(previewKey);
    rounded[i] = q;
  }
  return { bounds: [min, max], rounded };
}

// Compute six times signed volume around a local origin, with compensated
// summation. Absolute product magnitudes bound the scale of cancellation.
function accumulator(origin) {
  return { origin, sum: 0, correction: 0, scale: 0 };
}

function measureFace(a, b, c, total, code) {
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
  const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
  const nx = uy * vz - uz * vy;
  const ny = uz * vx - ux * vz;
  const nz = ux * vy - uy * vx;
  const ex = Math.abs(uy * vz) + Math.abs(uz * vy);
  const ey = Math.abs(uz * vx) + Math.abs(ux * vz);
  const ez = Math.abs(ux * vy) + Math.abs(uy * vx);
  if (Math.abs(nx) + Math.abs(ny) + Math.abs(nz) <= 16 * Number.EPSILON * (ex + ey + ez)) {
    geometryError(code, 'Degenerate or numerically unresolved triangle.');
  }
  const x = a[0] - total.origin[0], y = a[1] - total.origin[1], z = a[2] - total.origin[2];
  const term = x * nx + y * ny + z * nz - total.correction;
  const next = total.sum + term;
  total.correction = (next - total.sum) - term;
  total.sum = next;
  total.scale += Math.abs(x) * ex + Math.abs(y) * ey + Math.abs(z) * ez;
  return [nx, ny, nz];
}

function requireOutward(total, code) {
  if (!(total.sum > 64 * Number.EPSILON * total.scale)) {
    geometryError(code, 'Expected positive, numerically resolved signed volume and outward winding.');
  }
}

function nextCorner(edge) {
  return edge % 3 === 2 ? edge - 2 : edge + 1;
}

// Every outgoing half-edge must belong to exactly one fan at its vertex.
// Paired edges alone would also allow two distinct fans pinched at a vertex.
function checkVertexLinks(first, degree, twin) {
  for (let i = 0; i < first.length; i++) {
    const start = first[i];
    if (start === -1) geometryError('G_MESH', 'Unreferenced vertex.');
    let visited = 0;
    let edge = start;
    do {
      edge = nextCorner(twin[edge]);
      visited++;
    } while (edge !== start && visited < degree[i]);
    if (edge !== start || visited !== degree[i]) {
      geometryError('G_MESH', 'Non-manifold vertex with a disconnected link.');
    }
  }
}

function checkConnected(twin) {
  const count = twin.length / 3;
  const queue = new Int32Array(count);
  const seen = new Uint8Array(count);
  seen[0] = 1;
  let size = 1;
  for (let head = 0; head < size; head++) {
    const base = 3 * queue[head];
    for (let i = base; i < base + 3; i++) {
      const neighbor = Math.floor(twin[i] / 3);
      if (seen[neighbor]) continue;
      seen[neighbor] = 1;
      queue[size++] = neighbor;
    }
  }
  if (size !== count) geometryError('G_MESH', 'Disconnected surface components.');
}

export function inspectMesh(mesh) {
  const positions = mesh?.positions;
  const indices = mesh?.indices;
  if (!Array.isArray(positions) || !Array.isArray(indices)) {
    geometryError('G_MESH', 'A mesh requires position and index arrays.');
  }
  const n = positions.length;
  const faces = indices.length / 3;
  checkBudget(n, faces);
  if (n < 4 || faces < 4 || !Number.isInteger(faces)) {
    geometryError('G_MESH', 'Expected a closed surface with complete triangles.');
  }
  const { bounds, rounded } = readPositions(positions);
  const source = accumulator(positions[0]);
  const preview = accumulator(rounded[0]);
  const first = new Int32Array(n).fill(-1);
  const degree = new Uint32Array(n);
  const twin = new Int32Array(indices.length).fill(-1);
  const edges = new Map();
  const uniqueFaces = new Set();
  for (let base = 0; base < indices.length; base += 3) {
    for (let e = base; e < base + 3; e++) {
      const vertex = indices[e];
      if (!Number.isInteger(vertex) || vertex < 0 || vertex >= n) {
        geometryError('G_MESH', 'Triangle index outside the vertex array.');
      }
    }
    const a = indices[base], b = indices[base + 1], c = indices[base + 2];
    const low = Math.min(a, b, c), high = Math.max(a, b, c);
    const mid = a + b + c - low - high;
    if (mid === low || mid === high) geometryError('G_MESH', 'Triangle repeats a vertex.');
    // Packed unordered keys are exact integers because 40000³ < 2⁵³.
    const face = (low * n + mid) * n + high;
    if (uniqueFaces.has(face)) geometryError('G_MESH', 'Duplicate triangle.');
    uniqueFaces.add(face);
    const normal = measureFace(positions[a], positions[b], positions[c], source, 'G_MESH');
    const narrow = measureFace(rounded[a], rounded[b], rounded[c], preview, 'G_PRECISION');
    if (!(normal[0] * narrow[0] + normal[1] * narrow[1] + normal[2] * narrow[2] > 0)) {
      geometryError('G_PRECISION', 'A face changes orientation at binary32 precision.');
    }
    for (let e = base; e < base + 3; e++) {
      const u = indices[e], v = indices[nextCorner(e)];
      first[u] = e;
      degree[u]++;
      const key = Math.min(u, v) * n + Math.max(u, v);
      const other = edges.get(key);
      if (other === undefined) {
        edges.set(key, e);
      } else {
        if (twin[other] !== -1) geometryError('G_MESH', 'Edge has more than two incident faces.');
        if (indices[other] === u) geometryError('G_MESH', 'Adjacent faces have inconsistent winding.');
        twin[e] = other;
        twin[other] = e;
      }
    }
  }
  if (edges.size * 2 !== indices.length) geometryError('G_MESH', 'Open boundary edge.');
  checkVertexLinks(first, degree, twin);
  checkConnected(twin);
  requireOutward(source, 'G_MESH');
  requireOutward(preview, 'G_PRECISION');
  return { bounds, volume: source.sum / 6, edges: edges.size, chi: n - edges.size + faces };
}
