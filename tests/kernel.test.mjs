import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createValidatedMesh, makeMesh, validateMesh } from '../reference/geometry/kernel.mjs';

function near(actual, expected) {
  const tolerance = 2e-12 * Math.max(1, Math.abs(expected));
  assert.ok(Math.abs(actual - expected) <= tolerance, actual + ' differs from ' + expected);
}

function rejected(op, args, code = 'G_RANGE') {
  assert.throws(() => makeMesh(op, args), { code });
}

function tetrahedron() {
  return {
    positions: [[0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1]],
    indices: [0, 2, 1, 0, 1, 3, 0, 3, 2, 1, 2, 3],
  };
}

test('K2 box has exact extents and counts, fresh arrays, and reproducible order', () => {
  const args = Object.freeze([2, 3, 4]);
  const { mesh, stats } = createValidatedMesh('box', args);
  assert.deepEqual(stats, { bounds: [[-1, -1.5, -2], [1, 1.5, 2]], volume: 24, edges: 18, chi: 2 });
  assert.equal(mesh.positions.length, 8);
  assert.equal(mesh.indices.length, 36);
  const again = makeMesh('box', args);
  assert.deepEqual(mesh, again);
  mesh.positions[0][0] = 999;
  assert.notEqual(again.positions[0][0], 999);
  assert.deepEqual(stats, validateMesh(again));
});

test('cylinder and tube use polygonal areas and the tube lumen stays open', () => {
  for (const n of [3, 4, 7, 16, 255, 256]) {
    const factor = n * Math.sin(2 * Math.PI / n) / 2;
    const solid = createValidatedMesh('cylinder', [2, 3, n]);
    const hollow = createValidatedMesh('tube', [2, 1, 3, n]);
    near(solid.stats.volume, factor * 4 * 3);
    near(hollow.stats.volume, factor * (4 - 1) * 3);
    assert.equal(solid.stats.chi, 2);
    assert.equal(hollow.stats.chi, 0);
    assert.equal(hollow.mesh.positions.length, 4 * n);
    assert.equal(hollow.mesh.indices.length, 24 * n);
    for (const [x, , z] of hollow.mesh.positions) assert.ok(Math.hypot(x, z) >= 1 - 1e-14);
  }
});

test('lathe is a sum of solid frusta at literal Y values including negative offsets', () => {
  const { mesh, stats } = createValidatedMesh('lathe', [4, 1, -9, 3, -6, 2, 2]);
  near(stats.volume, (2 / 3) * (3 * (1 + 3 + 9) + 8 * (9 + 6 + 4)));
  assert.deepEqual(stats.bounds, [[-3, -9, -3], [3, 2, 3]]);
  assert.equal(stats.chi, 2);
  assert.equal(mesh.positions.length, 14);
  assert.equal(mesh.indices.length / 3, 24);
  const longest = Array.from({ length: 64 }, (_, i) => [1, i]).flat();
  near(createValidatedMesh('lathe', [4, ...longest]).stats.volume, 2 * 63);
});

test('loft uses right-handed linearly interpolated rings and mirror-symmetric diagonals', () => {
  const plain = createValidatedMesh('loft', [4, 6, 4, 1, 0, 3]);
  near(plain.stats.volume, 2 * 6 * (16 + 4 + 1) / 3);
  const left = createValidatedMesh('loft', [4, 6, 4, 1, -90, 3]);
  const right = createValidatedMesh('loft', [4, 6, 4, 1, 90, 3]);
  near(left.stats.volume, right.stats.volume);
  assert.equal(right.stats.chi, 2);
  assert.deepEqual(right.mesh.positions[0], [4, -3, 0]);
  near(right.mesh.positions[4][0], 3 * Math.cos(Math.PI / 6));
  near(right.mesh.positions[4][1], -1);
  near(right.mesh.positions[4][2], -1.5);
  assert.deepEqual(right.mesh.positions[12], [0, 3, -1]);
  assert.deepEqual(left.mesh.positions[12], [0, 3, 1]);
  assert.equal(right.mesh.positions.length, 4 * 4 + 2);
  assert.equal(right.mesh.indices.length / 3, 4 * 4 * 2);
  assert.doesNotThrow(() => makeMesh('loft', [4, 1, 2, 2, 89.999, 2]));
  for (const twist of [-91, -90, 90, 91]) rejected('loft', [4, 1, 2, 2, twist, 2]);
});

test('maximum geometry count and inclusive coordinate limit survive interpolation', () => {
  const { mesh, stats } = createValidatedMesh('loft', [256, 200000, 100000, 100000, 10, 128]);
  assert.equal(mesh.positions.length, 33026);
  assert.equal(mesh.indices.length / 3, 66048);
  assert.equal(stats.chi, 2);
  const bound = [100000, 100000, 100000];
  const atLimit = createValidatedMesh('loft', [16, 200000, 100000, 100000, 0, 99]);
  assert.deepEqual(atLimit.stats.bounds, [bound.map(x => -x), bound]);
  assert.deepEqual(createValidatedMesh('box', bound.map(x => x * 2)).stats.bounds, atLimit.stats.bounds);
});

test('extrusion closes either winding and preserves valid collinear points', () => {
  const profile = [[0, 0], [1, 0], [3, 0], [3, 1], [1, 1], [1, 3], [0, 3], [0, 1]];
  for (const points of [profile, profile.toReversed()]) {
    for (let shift = 0; shift < points.length; shift++) {
      const rotated = points.slice(shift).concat(points.slice(0, shift));
      const args = Object.freeze([4, ...rotated.flat()]);
      const { stats, mesh } = createValidatedMesh('extrude', args);
      assert.equal(stats.volume, 20);
      assert.deepEqual(stats.bounds, [[0, -2, 0], [3, 2, 3]]);
      assert.equal(mesh.positions.length, 2 * profile.length);
      assert.equal(mesh.indices.length / 3, 4 * profile.length - 4);
    }
  }
});

test('fractional concave profiles cover the full 3–128 vertex range', () => {
  for (const n of [3, 5, 16, 51, 64, 127, 128]) {
    const points = Array.from({ length: n }, (_, i) => {
      const angle = 2 * Math.PI * i / n;
      const radius = i % 2 ? 2.25 : 6.75;
      return [radius * Math.cos(angle), radius * Math.sin(angle)];
    });
    let area = 0;
    for (let i = 0; i < n; i++) {
      const [x, z] = points[i], [u, v] = points[(i + 1) % n];
      area += (x * v - z * u) / 2;
    }
    const { stats } = createValidatedMesh('extrude', [1.75, ...points.flat()]);
    near(stats.volume, area * 1.75);
    assert.equal(stats.chi, 2);
  }
});

test('loops reject crossings, touches, retracing, repeated endpoints and collinearity', () => {
  for (const profile of [
    [0, 0, 4, 4, 0, 4, 4, 0],
    [0, 0, 5, 0, 5, 5, 2, 0, 0, 5],
    [0, 0, 5, 0, 4, 0, 4, 4, 0, 4],
    [0, 0, 2, 0, 2, 2, 0, 0],
    [0.25, 0, 0.5, 0, 1.25, 0],
  ]) rejected('extrude', [1, ...profile], 'G_PROFILE');
  rejected('extrude', [1, 0, 1, 5, 1, 5, 5, 2, 1.00000001, 0, 5], 'G_PRECISION');
});

test('input domains reject invalid sizes, segment counts, heights and argument shapes', () => {
  for (const [op, args] of [
    ['box', [0, 1, 1]], ['box', [1, -1, 1]], ['box', [200001, 1, 1]],
    ['cylinder', [1, 2, 3.2]], ['cylinder', [1, 2, 257]], ['cylinder', [100001, 2, 4]],
    ['tube', [1, 2, 1, 4]], ['tube', [1, 1, 1, 4]], ['tube', [2, 0, 1, 4]],
    ['lathe', [4, 2, 0, 1, 0]], ['lathe', [4, 2, 0, 1, -1]], ['lathe', [4, 0, 0, 1, 2]],
    ['lathe', [4, 2, -100001, 1, 1]], ['loft', [2, 1, 1, 1, 0, 1]],
    ['loft', [4, 1, 1, 1, 0, 0]], ['loft', [4, 1, 1, 1, 0, 129]],
    ['extrude', [1, 100001, 0, 1, 0, 1, 1]],
  ]) rejected(op, args);
  for (const [op, args] of [
    ['asset', [0, 0]], ['toString', []], ['box', null], ['box', [1, 1]],
    ['box', [1, 1, '3']], ['box', [1, 1, NaN]], ['cylinder', [1, 2, Infinity]],
    ['lathe', [3, 1, 2, 1, 3, 1]], ['extrude', [1, 0, 0, 1, 0]],
    ['lathe', new Array(131)], ['extrude', new Array(259)],
  ]) rejected(op, args, 'G_ARGUMENT');
});

test('sparse and oversized data are rejected before allocating topology', () => {
  const { positions, indices } = tetrahedron();
  for (const mesh of [
    null, {}, { positions, indices: new Uint32Array(indices) },
    { positions: new Array(4), indices }, { positions, indices: new Array(12) },
    { positions, indices: indices.concat(0) },
    { positions: [[0, 0], ...positions.slice(1)], indices },
  ]) assert.throws(() => validateMesh(mesh), { code: 'G_MESH' });
  assert.throws(() => validateMesh({ positions: new Array(40001), indices }), { code: 'G_LIMIT' });
  assert.throws(() => validateMesh({ positions, indices: new Array(210003) }), { code: 'G_LIMIT' });
  for (const x of [NaN, Infinity, -100001, undefined]) {
    assert.throws(() => validateMesh({ positions: [[x, 0, 0], ...positions.slice(1)], indices }), { code: 'G_RANGE' });
  }
  for (const i of [4, -1, 1.5, '0', NaN]) {
    assert.throws(() => validateMesh({ positions, indices: [i, ...indices.slice(1)] }), { code: 'G_MESH' });
  }
});

test('translated tetra stays positive, but full reversal and a planar shell fail', () => {
  const { positions, indices } = tetrahedron();
  const offset = positions.map(p => p.map(v => v + 99999));
  near(validateMesh({ positions: offset, indices }).volume, 1 / 6);
  assert.throws(() => validateMesh({ positions, indices: indices.toReversed() }), /signed volume/);
  const flat = [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0]];
  assert.throws(() => validateMesh({ positions: flat, indices }), /signed volume/);
});

test('invalid directed edges, duplicate or flat faces and unused vertices fail', () => {
  const { positions, indices } = tetrahedron();
  const box = makeMesh('box', [1, 2, 3]);
  assert.throws(() => validateMesh({ ...box, indices: box.indices.slice(3) }), /boundary/);
  assert.throws(() => validateMesh({ positions, indices: [0, 1, 2, ...indices.slice(3)] }), /winding/);
  assert.throws(() => validateMesh({ positions, indices: indices.concat(1, 2, 0) }), /Duplicate triangle/);
  assert.throws(() => validateMesh({ positions, indices: indices.concat(0, 0, 1) }), /repeats/);
  assert.throws(() => validateMesh({ positions: positions.concat([[2, 0, 0]]), indices }), /Unreferenced/);
  assert.throws(() => validateMesh({ positions: positions.concat([[1, 0, 0]]), indices }), /Duplicate vertex/);
  assert.throws(() => validateMesh({ positions: positions.concat([[1, 2, 3]]), indices: indices.concat(0, 1, 4) }), /more than two/);
  positions[2] = [2, 0, 0];
  assert.throws(() => validateMesh({ positions, indices }), /Degenerate/);
});

test('separate components and pinched vertex links fail despite paired opposite edges', () => {
  const { positions, indices } = tetrahedron();
  const separate = positions.map(p => p.map(v => v + 3));
  assert.throws(() => validateMesh({
    positions: positions.concat(separate), indices: indices.concat(indices.map(i => i + 4)),
  }), /Disconnected surface/);
  const inverted = positions.slice(1).map(p => p.map(v => -v));
  assert.throws(() => validateMesh({
    positions: positions.concat(inverted),
    indices: indices.concat(indices.toReversed().map(i => i === 0 ? 0 : i + 3)),
  }), /disconnected link/);
});

test('binary32 checks catch vertex collisions, collapse without collision and orientation reversal', () => {
  rejected('tube', [1.00000001, 1, 2, 4], 'G_PRECISION');
  rejected('lathe', [4, 1, 100, 2, 100.00000001, 3, 100.00000003, 4, 200], 'G_PRECISION');
  const { indices } = tetrahedron();
  const collapsed = [[0, 0, 0], [1, 1, 0], [2, 2 + 1e-8, 0], [0, 0, 1]];
  assert.throws(() => validateMesh({ positions: collapsed, indices }), { code: 'G_PRECISION', message: /Degenerate/ });
  const flipped = [[0, 0, 0], [1, 1 + 6.1e-8, 0], [1.5, 1.5 + 1.2e-7, 0], [0, 0, 1]];
  assert.throws(() => validateMesh({ positions: flipped, indices }), { code: 'G_PRECISION', message: /orientation/ });
});
