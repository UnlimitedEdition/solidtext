// Binary STL: world space at one instant, millimetres, Y up.
import { pose, transformPoint } from '../runtime/scene.mjs';

export function encodeSTL(snapshot, time = 0) {
  let count = 0;
  for (const part of snapshot.parts) count += part.mesh.indices.length / 3;
  const out = new Uint8Array(84 + count * 50);
  const view = new DataView(out.buffer);
  out.set(new TextEncoder().encode('Solidtext binary STL, millimetres'));
  view.setUint32(80, count, true);
  let offset = 84;
  for (const part of snapshot.parts) {
    const model = pose(part, time);
    const world = part.mesh.positions.map(p => transformPoint(model, p).map(Math.fround));
    const { indices } = part.mesh;
    for (let i = 0; i < indices.length; i += 3) {
      const a = world[indices[i]], b = world[indices[i + 1]], c = world[indices[i + 2]];
      const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      const length = Math.hypot(...n) || 1;
      for (const x of [...n.map(x => x / length), ...a, ...b, ...c]) {
        view.setFloat32(offset, x, true);
        offset += 4;
      }
      offset += 2; // attribute byte count, zero
    }
  }
  return out;
}
