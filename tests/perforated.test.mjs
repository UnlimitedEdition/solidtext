import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { compile } from '../reference/compiler/compiler.mjs';
import { createValidatedMesh } from '../reference/geometry/kernel.mjs';
import { orient } from '../reference/geometry/predicates.mjs';
import { build } from '../reference/runtime/scene.mjs';
import { exportGLB } from '../reference/interchange/glb.mjs';

const source = readFileSync(new URL('../examples/flange-s1.solid', import.meta.url), 'utf8');
const flange = (...change) => build(compile(change.length ? source.replace(...change) : source)).parts[0];
const near = (a, b, e) => assert.ok(Math.abs(a - b) <= e, a + ' vs ' + b);
const code = expected => error => error.code === expected;
const scene = (body, version = '0.4') => compile('solidtext ' + version + '; scene S {' + body + '}');

// G-06: V = 164000*pi*sin(2pi/n)/(2pi/n), written here without the kernel.
const reference = (t, n) => 8200 * t * (n / 2) * Math.sin(2 * Math.PI / n);

test('S1 / G-06 and G-07: volume, counts and genus 9 match the plan', () => {
  const { mesh, stats } = flange();
  assert.deepEqual([mesh.positions.length, stats.edges, mesh.indices.length / 3, stats.chi], [2560, 7728, 5152, -16]);
  near(stats.volume, reference(20, 128), 0.01);
  near(stats.volume, 515014.309741, 1e-5);
  near(flange('= 20mm', '= 25mm').stats.volume, 643767.887176, 1e-5);
  near(flange('= 128', '= 64').stats.volume, 514393.952450, 1e-5);
  assert.ok(Math.abs(stats.volume / (164000 * Math.PI) - 1) < 0.0005);
});

test('S1: a ray passes each of nine openings and hits the material between them', () => {
  const { mesh } = flange();
  const crossings = (x, z) => {
    let n = 0;
    for (let i = 0; i < mesh.indices.length; i += 3) {
      const [a, b, c] = [0, 1, 2].map(k => mesh.positions[mesh.indices[i + k]]);
      const s = [[a, b], [b, c], [c, a]].map(([p, q]) => Math.sign((q[0] - p[0]) * (z - p[2]) - (q[2] - p[2]) * (x - p[0])));
      if (s[0] && s[0] === s[1] && s[1] === s[2]) n++;
    }
    return n;
  };
  assert.equal(crossings(0.013, 0.017), 0);
  for (let j = 0; j < 8; j++) {
    const at = a => [75 * Math.cos(a) + 0.013, 75 * Math.sin(a) + 0.017];
    assert.equal(crossings(...at(j * Math.PI / 4)), 0);
    assert.equal(crossings(...at((j + 0.5) * Math.PI / 4)), 2);
  }
});

test('G-05: walls of +0.001 mm are accepted, zero and negative are rejected', () => {
  for (const d of ['90.002mm', '189.998mm']) assert.equal(flange('= 150mm', '= ' + d).stats.chi, -16);
  for (const d of ['89.998mm', '90mm', '190mm', '190.002mm', '192mm']) {
    assert.throws(() => flange('= 150mm', '= ' + d), code('G_PROFILE'), d);
  }
});

test('hole count changes genus; nested, crossing and outside holes are located', () => {
  for (const n of [1, 3, 12]) assert.equal(flange('bolts = 8', 'bolts = ' + n).stats.chi, 2 - 2 * (n + 1));
  const plate = h => () => build(scene('part p = box(100mm,10mm,100mm) ' + h + ' color #ffffff;'));
  assert.throws(plate('hole(20mm,0mm,0mm,32) hole(5mm,0mm,0mm,32)'), /inside hole/);
  assert.throws(plate('hole(20mm,0mm,0mm,32) hole(20mm,10mm,0mm,32)'), /cross or touch/);
  assert.throws(plate('hole(5mm,90mm,0mm,32)'), /outside/);
  assert.throws(plate('hole(60mm,0mm,0mm,32)'), e => e.code === 'G_PROFILE' && e.line === 1);
});

test('random plates: every valid layout closes with the independent volume', () => {
  let seed = 64;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  for (let run = 0; run < 400; run++) {
    const holes = [];
    for (let k = 0; k < 40 && holes.length < 14; k++) {
      const r = 1 + 14 * random() ** 2, x = (random() - 0.5) * (98 - 2 * r), z = (random() - 0.5) * (98 - 2 * r);
      if (holes.every(h => Math.hypot(h[1] - x, h[2] - z) > h[0] + r + 0.01)) holes.push([r, x, z, 3 + Math.floor(random() * 30)]);
    }
    const { stats } = createValidatedMesh('box', [100, 7, 100], holes);
    const removed = holes.reduce((sum, [r, , , n]) => sum + n / 2 * r * r * Math.sin(2 * Math.PI / n), 0);
    near(stats.volume, 7 * (10000 - removed), 1e-6);
    assert.equal(stats.chi, 2 - 2 * holes.length);
  }
});

test('aligned grids and concave outlines do not strand collinear vertices', () => {
  const grid = [];
  for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) grid.push([5, i * 12 - 42, j * 12 - 42, 4]);
  assert.equal(createValidatedMesh('box', [100, 5, 100], grid).stats.chi, 2 - 128);
  const u = [10, -50, -50, 50, -50, 50, 50, 20, 50, 20, -20, -20, -20, -20, 50, -50, 50];
  const holes = [[5, -35, 35, 16], [5, 35, 35, 16], [5, 0, -35, 16]];
  const area = 10000 - 40 * 70 - 3 * 8 * 25 * Math.sin(Math.PI / 8);
  near(createValidatedMesh('extrude', u, holes).stats.volume, 10 * area, 1e-6);
  const reversed = [10]; for (let i = u.length - 2; i > 0; i -= 2) reversed.push(u[i], u[i + 1]);
  near(createValidatedMesh('extrude', reversed, holes).stats.volume, 10 * area, 1e-6);
});

test('orientation sign is exact where plain binary64 is not', () => {
  const e = 2 ** -53;
  assert.equal(orient([0.5, 0.5], [12, 12], [24, 24]), 0);
  assert.equal(orient([0.5 + e, 0.5], [12, 12], [24, 24]), -orient([0.5, 0.5 + e], [12, 12], [24, 24]));
  assert.notEqual(orient([0.5 + e, 0.5], [12, 12], [24, 24]), 0);
  assert.equal(orient([0, 0], [1e-200, 0], [0, 1e-200]), 1);
});

test('dialect 0.4: old sources keep their words, new clauses are bounded', () => {
  const old = 'part hole = box(1mm,1mm,1mm) color #ffffff; part material = box(1mm,1mm,1mm) color #ffffff;';
  assert.equal(scene(old, '0.3').parts.length, 2);
  assert.ok(!('holes' in scene(old, '0.3').parts[0]) && !('material' in scene(old, '0.3').parts[0]));
  assert.throws(() => scene(old), code('NAME'));
  assert.throws(() => scene('part p = box(9mm,1mm,9mm) hole(1mm,0mm,0mm,8) color #ffffff;', '0.3'), code('SYNTAX'));
  const p = (shape, tail = '') => () => scene('part p = ' + shape + ' color #ffffff ' + tail + ';');
  assert.throws(p('tube(9mm,5mm,1mm,8) hole(1mm,0mm,0mm,8)'), code('SHAPE'));
  assert.throws(p('box(9mm,1mm,9mm) hole(1mm,0mm,8)'), code('ARITY'));
  assert.throws(p('box(9mm,1mm,9mm) hole(1,0mm,0mm,8)'), code('TYPE'));
  for (const n of ['0', '65', '1.5']) assert.throws(p('box(9mm,1mm,9mm) holes(i,' + n + ')(1mm,0mm,0mm,8)'), code('COUNT'));
  assert.throws(p('box(9mm,1mm,9mm) holes(i,40)(1mm,0mm,0mm,8) holes(k,40)(1mm,0mm,0mm,8)'), code('LIMIT'));
  for (const m of ['(2,0)', '(0,-1)']) assert.throws(p('box(1mm,1mm,1mm)', 'material' + m), code('RANGE'));
  assert.throws(p('box(1mm,1mm,1mm)', 'material(1)'), code('ARITY'));
});

test('GLB: metal, unit normals along the faces, and the same volume in the file', () => {
  const snapshot = build(compile(source)), bytes = exportGLB(snapshot, 0, null, { normals: true });
  const d = new DataView(bytes.buffer), size = d.getUint32(12, true);
  const g = JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + size))), bin = 28 + size;
  assert.deepEqual([g.materials[0].pbrMetallicRoughness.metallicFactor, g.materials[0].pbrMetallicRoughness.roughnessFactor], [1, 0.32]);
  const { attributes } = g.meshes[0].primitives[0];
  const read = id => { const a = g.accessors[id], at = bin + g.bufferViews[a.bufferView].byteOffset; return Array.from({ length: a.count }, (_, i) => [0, 1, 2].map(k => d.getFloat32(at + 12 * i + 4 * k, true))); };
  const positions = read(attributes.POSITION), normals = read(attributes.NORMAL);
  assert.equal(normals.length, 2 * 2560); // one for the cap, one for the wall
  normals.forEach((n, i) => {
    near(Math.hypot(...n), 1, 1e-6);
    const [x, , z] = positions[i], r = Math.hypot(x, z);
    if (Math.abs(n[1]) < 0.5 && Math.abs(r - 0.1) < 1e-6) near((n[0] * x + n[2] * z) / r, 1, 1e-5);
    if (Math.abs(n[1]) < 0.5 && Math.abs(r - 0.04) < 1e-6) near((n[0] * x + n[2] * z) / r, -1, 1e-5);
  });
  const ix = g.accessors[g.meshes[0].primitives[0].indices], at = bin + g.bufferViews[ix.bufferView].byteOffset;
  const indices = Array.from({ length: ix.count }, (_, i) => d.getUint16(at + 2 * i, true));
  near(volumeOf(positions, indices) * 1e9, snapshot.parts[0].stats.volume, 0.5);
});
function volumeOf(p, q) {
  let v = 0;
  for (let i = 0; i < q.length; i += 3) { const [a, b, c] = [p[q[i]], p[q[i + 1]], p[q[i + 2]]]; v += a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0]); }
  return v / 6;
}

test('tube sheets: regular rings and grids of holes triangulate at every usual size', () => {
  for (const segments of [6, 12, 24, 32]) for (const rings of [1, 2, 3, 4]) for (const scale of [0.1, 1, 7.3]) {
    const holes = [[10 * scale, 0, 0, segments]];
    for (let k = 1; k <= rings; k++) for (let j = 0; j < 6 * k; j++) {
      const a = j * Math.PI / 3 / k;
      holes.push([10 * scale, 40 * k * scale * Math.cos(a), 40 * k * scale * Math.sin(a), segments]);
    }
    const { stats } = createValidatedMesh('cylinder', [200 * scale, 30, 64], holes);
    assert.equal(stats.chi, 2 - 2 * holes.length);
    const area = (n, r) => n / 2 * r * r * Math.sin(2 * Math.PI / n);
    near(stats.volume / (30 * (area(64, 200 * scale) - holes.length * area(segments, 10 * scale))), 1, 1e-10);
  }
  for (const [nx, nz] of [[8, 8], [10, 6], [1, 30], [3, 20]]) for (const segments of [4, 16, 24]) {
    const holes = [];
    for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) holes.push([6, (i - (nx - 1) / 2) * 30, (j - (nz - 1) / 2) * 30, segments]);
    assert.equal(createValidatedMesh('box', [nx * 30 + 10, 5, nz * 30 + 10], holes).stats.chi, 2 - 2 * nx * nz);
  }
});
