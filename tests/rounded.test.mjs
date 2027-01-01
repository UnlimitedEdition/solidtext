import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createValidatedMesh, makeMesh } from '../reference/geometry/kernel.mjs';
import { build } from '../reference/runtime/scene.mjs';

function near(actual, expected, relative = 1e-11) {
  const tolerance = relative * Math.max(1, Math.abs(expected));
  assert.ok(Math.abs(actual - expected) <= tolerance, actual + ' differs from ' + expected);
}

const box = (dims, size, steps) => createValidatedMesh('box', dims, null, [size, steps]);
const rod = (args, size, steps) => createValidatedMesh('cylinder', args, null, [size, steps]);
const polygon = n => n * Math.sin(2 * Math.PI / n) / 2;
const frustum = (n, a, b, h) => polygon(n) * h * (a * a + a * b + b * b) / 3;

// Chamfered box = w h d minus what is cut away. With p, q, r = w-2s, h-2s, d-2s:
// each of the 12 edges loses a triangular prism of section s²/2 over its middle
// length (4 each of p, q, r): 2 s² (p+q+r). Each of the 8 corner cubes of side s
// keeps only the tetrahedron s³/6 under the corner triangle: 8 (s³ - s³/6).
function chamferVolume(w, h, d, s) {
  return w * h * d - 2 * s * s * (w + h + d - 6 * s) - 8 * (s ** 3 - s ** 3 / 6);
}

// Steiner formula for the inner box p q r swept by a ball of radius s.
function steiner(w, h, d, s) {
  const [p, q, r] = [w, h, d].map(x => x - 2 * s);
  return p * q * r + 2 * s * (p * q + q * r + r * p) + Math.PI * s * s * (p + q + r) + 4 / 3 * Math.PI * s ** 3;
}

// Profile of a filleted cylinder as a stack of n-gon frusta.
function filletRodVolume(radius, height, n, s, steps) {
  let volume = frustum(n, radius, radius, height - 2 * s);
  for (let t = 0; t < steps; t++) {
    const a = t / steps * Math.PI / 2, b = (t + 1) / steps * Math.PI / 2;
    const inset = angle => radius - s + s * Math.cos(angle);
    volume += 2 * frustum(n, inset(a), inset(b), s * (Math.sin(b) - Math.sin(a)));
  }
  return volume;
}

function closedAt(result, half) {
  assert.equal(result.stats.chi, 2);
  assert.deepEqual(result.stats.bounds, [half.map(x => -x), half]);
}

test('chamfered box has the exact volume, counts and outer bounds', () => {
  const result = box([10, 20, 30], 2, 1);
  near(result.stats.volume, chamferVolume(10, 20, 30, 2));
  closedAt(result, [5, 10, 15]);
  assert.equal(result.mesh.positions.length, 24);
  assert.equal(result.mesh.indices.length / 3, 44);
});

test('fillet volume converges to the analytic rounded box', () => {
  const exact = steiner(40, 30, 20, 5);
  let error = Infinity;
  for (let steps = 1; steps <= 16; steps++) {
    const result = box([40, 30, 20], 5, steps);
    closedAt(result, [20, 15, 10]);
    assert.equal(result.mesh.positions.length, 4 * (steps + 1) * (steps + 2));
    const next = exact - result.stats.volume;
    assert.ok(next > 0 && next < error);
    error = next;
  }
  // The chord error is quadratic: doubling the steps quarters the difference.
  assert.ok(error / exact < 5e-4);
  const half = exact - box([40, 30, 20], 5, 8).stats.volume;
  assert.ok(half / error > 3.8 && half / error < 4.2);
});

test('every filleted box vertex is at distance size from the inner box', () => {
  for (const [x, y, z] of box([40, 30, 20], 5, 7).mesh.positions) {
    near(Math.hypot(...[x, y, z].map((v, i) => Math.max(0, Math.abs(v) - [15, 10, 5][i]))), 5);
  }
});

test('cylinder rims match stacked n-gon frusta and keep the outer size', () => {
  for (const n of [3, 4, 17, 256]) {
    for (const steps of [1, 2, 9, 16]) {
      const result = rod([10, 30, n], 3, steps);
      near(result.stats.volume, filletRodVolume(10, 30, n, 3, steps));
      assert.equal(result.stats.chi, 2);
      assert.equal(result.mesh.positions.length, 2 * (steps + 1) * n + 2);
      assert.equal(result.stats.bounds[0][1], -15);
      assert.equal(result.stats.bounds[1][1], 15);
      assert.equal(result.stats.bounds[1][0], 10);
    }
  }
});

test('cone and frustum have n-gon volumes and single apexes', () => {
  for (const n of [3, 4, 7, 64, 256]) {
    for (const [bottom, top] of [[5, 0], [0, 5], [5, 2], [2, 5], [4, 4]]) {
      const result = createValidatedMesh('cone', [bottom, top, 12, n]);
      near(result.stats.volume, frustum(n, bottom, top, 12));
      assert.equal(result.stats.chi, 2);
      assert.equal(result.mesh.positions.length, bottom && top ? 2 * n + 2 : n + 2);
      assert.equal(result.mesh.indices.length / 3, bottom && top ? 4 * n : 2 * n);
    }
  }
  const apex = createValidatedMesh('cone', [5, 0, 12, 4]).mesh.positions;
  assert.deepEqual(apex.filter(p => p[1] === 6), [[0, 6, 0]]);
  assert.deepEqual(apex.slice(0, 4), [[5, -6, 0], [0, -6, 5], [-5, -6, 0], [0, -6, -5]]);
});

test('sphere vertices are on the sphere and the volume converges from below', () => {
  const exact = 4 / 3 * Math.PI * 7 ** 3;
  let prior = 0;
  for (const n of [8, 10, 16, 32, 64, 128]) {
    const { mesh, stats } = createValidatedMesh('sphere', [7, n]);
    for (const p of mesh.positions) near(Math.hypot(...p), 7);
    assert.equal(mesh.positions.length, n * (n / 2 - 1) + 2);
    assert.equal(mesh.indices.length / 3, n * (n - 2));
    assert.equal(stats.chi, 2);
    assert.ok(stats.volume > prior && stats.volume < exact);
    assert.equal(stats.bounds[0][1], -7);
    assert.equal(stats.bounds[1][1], 7);
    if (n % 4 === 0) closedAt({ stats }, [7, 7, 7]);
    prior = stats.volume;
  }
  assert.ok(1 - prior / exact < 2e-3);
});

test('edge limits: just below half a dimension passes, half is rejected', () => {
  for (const dims of [[10, 20, 30], [20, 10, 30], [20, 30, 10]]) {
    for (const steps of [1, 16]) {
      closedAt(box(dims, 4.999, steps), dims.map(x => x / 2));
      assert.throws(() => box(dims, 5, steps), { code: 'G_RANGE' });
    }
  }
  assert.equal(rod([20, 10, 8], 4.999, 16).stats.chi, 2);
  assert.throws(() => rod([20, 10, 8], 5, 1), { code: 'G_RANGE' });
  assert.equal(rod([10, 40, 8], 9.999, 16).stats.chi, 2);
  assert.throws(() => rod([10, 40, 8], 10, 1), { code: 'G_RANGE' });
});

test('bad input is rejected with located codes', () => {
  for (const [op, args] of [['sphere', [1, 7]], ['sphere', [1, 6]], ['sphere', [1, 9]], ['sphere', [1, 130]],
    ['sphere', [0, 8]], ['sphere', [-1, 8]], ['sphere', [100001, 8]], ['cone', [0, 0, 1, 8]],
    ['cone', [-1, 1, 1, 8]], ['cone', [1, 100001, 1, 8]], ['cone', [1, 1, 0, 8]], ['cone', [1, 1, 1, 2]],
    ['cone', [1, 1, 1, 257]]]) {
    assert.throws(() => makeMesh(op, args), { code: 'G_RANGE' }, op + ' ' + args);
  }
  assert.throws(() => makeMesh('sphere', [NaN, 8]), { code: 'G_ARGUMENT' });
  assert.throws(() => makeMesh('cone', [1, Infinity, 1, 8]), { code: 'G_ARGUMENT' });
  for (const edge of [[0, 1], [-1, 1], [1, 0], [1, 17], [1, 1.5]]) {
    assert.throws(() => makeMesh('box', [10, 10, 10], null, edge), { code: 'G_RANGE' }, String(edge));
  }
  for (const edge of [[NaN, 1], [1, Infinity], [1], [1, 2, 3], 1]) {
    assert.throws(() => makeMesh('box', [10, 10, 10], null, edge), { code: 'G_ARGUMENT' }, String(edge));
  }
  assert.throws(() => makeMesh('box', [10, -10, 10], null, [1, 1]), { code: 'G_RANGE' });
  assert.throws(() => makeMesh('box', [10, 10, 10], [[1, 0, 0, 8]], [1, 1]), { code: 'G_ARGUMENT' });
  assert.throws(() => makeMesh('sphere', [5, 8], null, [1, 1]), { code: 'G_ARGUMENT' });
});

const part = (name, extra) => ({ id: 'Scene/' + name, op: 'box', args: [10, 10, 10], color: '#808080',
  transforms: [{ at: [0, 0, 0], rotate: [0, 0, 0], spin: [0, 0, 0] }], line: 7, column: 3, ...extra });
const plan = parts => ({ version: 2, scene: 'Scene', parts });

test('build keys the mesh cache on the edge', () => {
  const snapshot = build(plan([part('a', { edge: [1, 2] }), part('b', { edge: [1, 2] }),
    part('c', { edge: [2, 2] }), part('d', { edge: [1, 3] }), part('e')]));
  const [a, b, c, d, e] = snapshot.parts.map(p => p.mesh);
  assert.equal(a, b);
  assert.equal(new Set([a, c, d, e]).size, 4);
  assert.equal(snapshot.meshCount, 4);
  const next = build(plan([part('a', { edge: [2, 2] })]), null, null, null, snapshot);
  assert.equal(next.parts[0].mesh, c);
});

test('build rejects bad edges at the part location', () => {
  const holes = [[1, 0, 0, 8]];
  for (const extra of [{ edge: [1] }, { edge: [1, NaN] }, { edge: null }, { edge: [1, 1], holes },
    { edge: [1, 1], op: 'sphere', args: [5, 8] }]) {
    assert.throws(() => build(plan([part('a', extra)])), { code: 'K3_PLAN', line: 7, column: 3 });
  }
  assert.throws(() => build(plan([part('a', { edge: [5, 1] })])), { code: 'G_RANGE', line: 7, column: 3 });
});

function random(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test('100 seeded boxes and 100 seeded cylinders stay valid', () => {
  const next = random(2027);
  const between = (low, high) => low + next() * (high - low);
  const steps = () => 1 + Math.floor(next() * 16);
  for (let i = 0; i < 100; i++) {
    const dims = [between(0.5, 5000), between(0.5, 5000), between(0.5, 5000)];
    const s = Math.min(...dims) * between(0.01, 0.499), k = steps();
    const result = box(dims, s, k);
    closedAt(result, dims.map(x => x / 2));
    const [low, high] = [chamferVolume(...dims, s), steiner(...dims, s)];
    if (k === 1) near(result.stats.volume, low, 1e-10);
    else assert.ok(result.stats.volume > low && result.stats.volume < high);

    const radius = between(0.5, 5000), height = between(0.5, 5000), n = 3 + Math.floor(next() * 254);
    const size = Math.min(radius, height / 2) * between(0.01, 0.99), t = steps();
    const solid = rod([radius, height, n], size, t);
    near(solid.stats.volume, filletRodVolume(radius, height, n, size, t), 1e-10);
    assert.equal(solid.stats.chi, 2);
  }
});
