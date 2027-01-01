import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { compile } from '../reference/compiler/compiler.mjs';
import { makeMesh, validateMesh } from '../reference/geometry/kernel.mjs';
import { build, pick, pose } from '../reference/runtime/scene.mjs';

const novum = `solidtext 0.2;
// The compass 🧭 occupies two UTF-16 code units.
scene Novum {
  param count = 3;
  fn side(j) = (j + 1) * 2mm;
  repeat array(j, count) {
    part brick = box(side(j), 2mm, 3mm) color #115599 at(j * 10mm, 0mm, 0mm);
  }
}`;

const quartz = `solidtext 0.2;
scene Quartz {
  param n = 3;
  fn shift(i) = (i + 1) * 10mm;
  group pivot at(2mm, 0mm, 3mm) spin(0deg, 90deg, 0deg) {
    repeat step(i, n) {
      part shard = lathe(4, 1mm, 0mm, 2mm, 6mm) color #115599 at(shift(i), 0mm, 0mm);
    }
  }
}`;

const downward = [0, -1, 0];

function near(actual, expected, label) {
  const tolerance = 1e-9 * Math.max(1, Math.abs(expected));
  assert.ok(Math.abs(actual - expected) <= tolerance, `${label}: expected ${expected}, got ${actual}`);
}

function nearTuple(actual, expected, label) {
  assert.equal(actual.length, expected.length, label);
  expected.forEach((coordinate, axis) => near(actual[axis], coordinate, `${label}[${axis}]`));
}

function cross([ax, ay, az], [bx, by, bz]) {
  return [ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx];
}

function minus(a, b) {
  return a.map((coordinate, axis) => coordinate - b[axis]);
}

function dot(a, b) {
  return a.reduce((sum, coordinate, axis) => sum + coordinate * b[axis], 0);
}

function measureMesh({ positions, indices }) {
  assert.ok(Array.isArray(positions));
  assert.ok(Array.isArray(indices));
  assert.equal(indices.length % 3, 0);
  assert.ok(positions.length >= 4);
  const bounds = [[Infinity, Infinity, Infinity], [-Infinity, -Infinity, -Infinity]];
  const points = new Set();
  for (const position of positions) {
    assert.ok(Array.isArray(position));
    assert.equal(position.length, 3);
    position.forEach((coordinate, axis) => {
      assert.ok(Number.isFinite(coordinate));
      bounds[0][axis] = Math.min(bounds[0][axis], coordinate);
      bounds[1][axis] = Math.max(bounds[1][axis], coordinate);
    });
    points.add(position.join(','));
  }
  assert.equal(points.size, positions.length, 'geometric vertices are distinct');

  const edges = new Map();
  const faces = new Set();
  const referenced = new Set();
  let sixTimesVolume = 0;
  for (let offset = 0; offset < indices.length; offset += 3) {
    const triangle = indices.slice(offset, offset + 3);
    for (const index of triangle) {
      assert.ok(Number.isInteger(index) && index >= 0 && index < positions.length);
      referenced.add(index);
    }
    const faceKey = triangle.toSorted((a, b) => a - b).join(',');
    assert.ok(!faces.has(faceKey), 'each geometric face is indexed once');
    faces.add(faceKey);

    const [a, b, c] = triangle.map((index) => positions[index]);
    assert.ok(Math.hypot(...cross(minus(b, a), minus(c, a))) > 0, 'triangle has positive area');
    sixTimesVolume += dot(a, cross(b, c));
    for (let side = 0; side < 3; side += 1) {
      const from = triangle[side];
      const to = triangle[(side + 1) % 3];
      const edgeKey = `${Math.min(from, to)},${Math.max(from, to)}`;
      const incidence = edges.get(edgeKey) ?? [0, 0];
      incidence[Number(from > to)] += 1;
      edges.set(edgeKey, incidence);
    }
  }
  assert.equal(referenced.size, positions.length, 'every vertex is used');
  for (const incidence of edges.values()) assert.deepEqual(incidence, [1, 1]);
  return {
    bounds,
    volume: sixTimesVolume / 6,
    edges: edges.size,
    chi: positions.length - edges.size + faces.size,
  };
}

function expectSolid(mesh, volume, chi, reported) {
  const measured = measureMesh(mesh);
  near(measured.volume, volume, 'signed volume in mm³');
  assert.equal(measured.chi, chi);
  near(reported.volume, volume, 'reported volume in mm³');
  assert.equal(reported.edges, measured.edges);
  assert.equal(reported.chi, chi);
  nearTuple(reported.bounds[0], measured.bounds[0], 'reported lower bounds');
  nearTuple(reported.bounds[1], measured.bounds[1], 'reported upper bounds');
  return measured;
}

function checkedMesh(op, args, volume, chi) {
  const mesh = makeMesh(op, args);
  const measured = expectSolid(mesh, volume, chi, validateMesh(mesh));
  return { mesh, measured };
}

function expectSourceError(source) {
  assert.throws(() => compile(source), (error) => {
    assert.ok(error.message.length > 0);
    assert.ok('code' in error);
    assert.ok(Number.isInteger(error.line) && error.line > 0);
    assert.ok(Number.isInteger(error.column) && error.column > 0);
    return true;
  });
}

function worldPoint(matrix, [x, y, z]) {
  assert.equal(matrix.length, 16);
  return [0, 1, 2].map((axis) =>
    matrix[axis] * x + matrix[axis + 4] * y + matrix[axis + 8] * z + matrix[axis + 12],
  );
}

function squareFrustumVolume(bottomRadius, topRadius, height) {
  // A square inscribed in a circle of radius r has area 2r².
  const bottomArea = 2 * bottomRadius ** 2;
  const topArea = 2 * topRadius ** 2;
  return height * (bottomArea + Math.sqrt(bottomArea * topArea) + topArea) / 3;
}

describe('compiler', () => {
  it('expands Novum with canonical arguments, stable paths, and source parameter offsets', () => {
    const plan = compile(novum);
    assert.equal(plan.version, 2);
    assert.equal(plan.scene, 'Novum');
    const start = novum.indexOf('3;');
    assert.deepEqual(plan.params, [{ name: 'count', kind: 'scalar', value: 3, raw: '3', start, end: start + 1 }]);
    assert.deepEqual(plan.parts.map(({ id, op, args, color, transforms }) => ({
      id, op, args, color, transforms,
    })), [0, 1, 2].map((index) => ({
      id: `Novum/array[${index}]/brick`,
      op: 'box',
      args: [2 * (index + 1), 2, 3],
      color: '#115599',
      transforms: [{ at: [index * 10, 0, 0], rotate: [0, 0, 0], spin: [0, 0, 0] }],
    })));
  });

  it('converts signed parameters and evaluates mixed units and the pure math library', () => {
    const source = `solidtext 0.2;
scene Caliper {
  param offset = -0.025m;
  let gap = 1cm + 5mm;
  fn width(scale) = gap * scale;
  part measure = box(width(sqrt(4)), 3mm, 6mm / 2)
    color #abc123 at(offset, 0mm, sin(90deg) * 4mm) rotate(0deg, (pi / 2) * 1rad, 0deg);
}`;
    const plan = compile(source);
    const start = source.indexOf('-0.025m');
    assert.deepEqual(plan.params, [
      { name: 'offset', kind: 'length', value: -25, raw: '-0.025m', start, end: start + 7 },
    ]);
    nearTuple(plan.parts[0].args, [30, 3, 3], 'dimensions');
    nearTuple(plan.parts[0].transforms[0].at, [-25, 0, 4], 'translation');
    nearTuple(plan.parts[0].transforms[0].rotate, [0, 90, 0], 'rotation');
  });

  it('reports diagnostics for incompatible dimensions, missing bindings, and duplicate parts', () => {
    expectSourceError(novum.replace('2mm, 3mm', '2deg, 3mm'));
    expectSourceError(novum.replace('side(j), 2mm', 'absent(j), 2mm'));
    expectSourceError(novum.replace('  }', '    part brick = box(1mm, 1mm, 1mm) color #123456;\n  }'));
  });

  it('rejects zero repeats and charges nested loops with empty bodies', () => {
    expectSourceError(novum.replace('count = 3', 'count = 0'));
    expectSourceError(`solidtext 0.2;
scene EmptyWork {
  repeat first(i, 256) {
    repeat second(j, 256) {
      repeat third(k, 256) {}
    }
  }
  part block = box(1mm, 1mm, 1mm) color #abcdef;
}`);
  });
});

describe('K2 geometry', () => {
  it('constructs the centered box, polygonal cylinder, and hollow tube with outward winding', () => {
    const box = checkedMesh('box', [2, 3, 4], 2 * 3 * 4, 2);
    assert.equal(box.mesh.positions.length, 8);
    assert.equal(box.mesh.indices.length / 3, 12);
    assert.equal(box.measured.edges, 18);
    assert.deepEqual(box.measured.bounds, [[-1, -1.5, -2], [1, 1.5, 2]]);

    const cylinder = checkedMesh('cylinder', [2, 3, 4], 2 * 2 ** 2 * 3, 2);
    nearTuple(cylinder.measured.bounds.map((bound) => bound[1]), [-1.5, 1.5], 'cylinder Y range');
    const tube = checkedMesh('tube', [2, 1, 3, 4], 2 * (2 ** 2 - 1 ** 2) * 3, 0);
    nearTuple(tube.measured.bounds.map((bound) => bound[1]), [-1.5, 1.5], 'tube Y range');
  });

  it('extrudes a concave L profile in either input winding and rejects a crossing profile', () => {
    const outline = [[0, 0], [3, 0], [3, 1], [1, 1], [1, 3], [0, 3]];
    for (const winding of [outline, outline.toReversed()]) {
      const { measured } = checkedMesh('extrude', [4, ...winding.flat()], (3 + 3 - 1) * 4, 2);
      assert.deepEqual(measured.bounds, [[0, -2, 0], [3, 2, 3]]);
    }
    assert.throws(() => makeMesh('extrude', [4, 0, 0, 4, 4, 0, 4, 3, 0]));
  });

  it('caps a centered square loft and rejects a twist step at the folding limit', () => {
    const result = checkedMesh('loft', [4, 6, 1, 2, 0, 3], squareFrustumVolume(1, 2, 6), 2);
    nearTuple(result.measured.bounds.map((bound) => bound[1]), [-3, 3], 'loft Y range');
    assert.throws(() => makeMesh('loft', [4, 6, 1, 2, 90, 2]));
  });

  it('rejects a missing, reversed, or flat face in a known closed box', () => {
    const box = makeMesh('box', [2, 3, 4]);
    const open = { ...box, indices: box.indices.slice(3) };
    assert.throws(() => validateMesh(open));

    const reversed = { ...box, indices: [...box.indices] };
    [reversed.indices[0], reversed.indices[1]] = [reversed.indices[1], reversed.indices[0]];
    assert.throws(() => validateMesh(reversed));

    const flat = structuredClone(box);
    const [a, b, c] = flat.indices;
    flat.positions[c] = flat.positions[a].map((coordinate, axis) => (coordinate + flat.positions[b][axis]) / 2);
    assert.throws(() => validateMesh(flat));
  });
});

describe('K3 scene runtime', () => {
  it('adds only the fourth Novum brick when count changes and picks the generated bricks', () => {
    const initial = build(compile(novum));
    const expanded = build(compile(novum.replace('count = 3', 'count = 4')));
    const initialIds = Array.from({ length: 3 }, (_, index) => `Novum/array[${index}]/brick`);
    assert.deepEqual(initial.parts.map((part) => part.id), initialIds);
    assert.deepEqual(expanded.parts.map((part) => part.id), [...initialIds, 'Novum/array[3]/brick']);

    for (const snapshot of [initial, expanded]) {
      snapshot.parts.forEach((part, index) => {
        expectSolid(part.mesh, 12 * (index + 1), 2, part.stats);
        nearTuple(worldPoint(pose(part, 0), [0, 0, 0]), [index * 10, 0, 0], 'brick center');
        assert.equal(pick(snapshot, 0, [index * 10 + 0.25, 10, 0.25], downward), part.id);
      });
    }
    assert.equal(pick(initial, 0, [30.25, 10, 0.25], downward), null);
  });

  it('preserves literal lathe heights and composes animated parent motion for Quartz', () => {
    const initial = build(compile(quartz));
    const widened = build(compile(quartz.replace('2mm, 6mm', '3mm, 6mm')));
    const ids = Array.from({ length: 3 }, (_, index) => `Quartz/pivot/step[${index}]/shard`);
    for (const [snapshot, radius] of [[initial, 2], [widened, 3]]) {
      assert.deepEqual(snapshot.parts.map((part) => part.id), ids);
      snapshot.parts.forEach((part) => {
        const measured = expectSolid(part.mesh, squareFrustumVolume(1, radius, 6), 2, part.stats);
        nearTuple(measured.bounds.map((bound) => bound[1]), [0, 6], 'lathe Y range');
      });

      const middle = snapshot.parts[1];
      nearTuple(worldPoint(pose(middle, 0), [0, 0, 0]), [22, 0, 3], 'lower axis at 0 s');
      nearTuple(worldPoint(pose(middle, 1), [0, 0, 0]), [2, 0, -17], 'lower axis at 1 s');
      nearTuple(worldPoint(pose(middle, 1), [1, 0, 0]), [2, 0, -18], 'local +X at 1 s');
      assert.equal(pick(snapshot, 0, [22.25, 10, 3.25], downward), middle.id);
      assert.equal(pick(snapshot, 1, [2.25, 10, -16.75], downward), middle.id);
      assert.equal(pick(snapshot, 1, [22.25, 10, 3.25], downward), null);
    }
  });

  it('misses the bore and hits the annulus of a tube', () => {
    const snapshot = build(compile(`solidtext 0.2;
scene Bore { part sleeve = tube(2mm, 1mm, 3mm, 4) color #345678; }`));
    assert.equal(pick(snapshot, 0, [0, 10, 0], downward), null);
    assert.equal(pick(snapshot, 0, [1.25, 10, 0.125], downward), 'Bore/sleeve');
  });
});
