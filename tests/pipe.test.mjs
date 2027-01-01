import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { createValidatedMesh as make } from '../reference/geometry/kernel.mjs';
import { compile } from '../reference/compiler/compiler.mjs';
import { build, frameAt, pickFrame } from '../reference/runtime/scene.mjs';
import { cameraFor, rayAt } from '../renderer/view.mjs';
import { check } from '../lib/index.mjs';

const near = (a, b, e) => assert.ok(Math.abs(a - b) <= e, a + ' vs ' + b);
const area = (outer, inner, n) => n / 2 * Math.sin(2 * Math.PI / n) * (outer ** 2 - inner ** 2);
const pipe = (...args) => make('pipe', args).stats;

test('S2 / G-09: OD60, wall 3, three runs of 9 m in total; the moved branch keeps 9 m', () => {
  for (const x of [2000, 2250]) {
    const runs = [[0, 0, 0, 6000, 0, 0], [x, 0, 0, x, 0, 1500], [4000, 0, 0, 4000, 0, 1500]].map(p => pipe(30, 27, 90, 64, ...p));
    near(runs.reduce((sum, r) => sum + r.volume, 0), 9000 * area(30, 27, 64), 1e-3);
    near(runs[1].bounds[1][2], 1500, 0.01); near((runs[1].bounds[0][0] + runs[1].bounds[1][0]) / 2, x, 0.01);
    assert.deepEqual(runs.map(r => r.chi), [0, 0, 0]);
  }
});

test('mitred path: volume is section area times centre-line length', () => {
  const path = [0, 0, 0, 500, 0, 0, 500, 300, 0, 500, 300, 400, 100, 600, 400];
  let length = 0;
  for (let i = 3; i < path.length; i += 3) length += Math.hypot(path[i] - path[i - 3], path[i + 1] - path[i - 2], path[i + 2] - path[i - 1]);
  near(pipe(20, 15, 0, 32, ...path).volume, area(20, 15, 32) * length, 1e-4);
  const solid = pipe(20, 0, 0, 32, ...path);
  near(solid.volume, area(20, 0, 32) * length, 1e-4); assert.equal(solid.chi, 2);
});

test('bent path converges to straight legs plus arcs (Pappus) and leaves the legs straight', () => {
  const R = 90, ideal = 2 * (1000 - R) + R * Math.PI / 2;
  const errors = [16, 32, 64].map(n => Math.abs(pipe(30, 27, R, n, 0, 0, 0, 1000, 0, 0, 1000, 1000, 0).volume / (area(30, 27, n) * ideal) - 1));
  // Chords approximate the arc, so halving the step must quarter the error.
  for (const i of [0, 1]) near(errors[i] / errors[i + 1], 4, 0.1);
  assert.ok(errors[2] < 2e-4, errors.join());
  const { mesh } = make('pipe', [30, 0, R, 32, 0, 0, 0, 1000, 0, 0, 1000, 1000, 0]);
  for (const [x, y, z] of mesh.positions) if (x < 900) assert.ok(Math.hypot(y, z) < 30 + 1e-9);
});

test('random paths close, or are refused with a bend that really fits', () => {
  let seed = 7, closed = 0, repaired = 0;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  for (let run = 0; run < 400; run++) {
    const points = Array.from({ length: 2 + Math.floor(random() * 6) }, () => [0, 1, 2].map(() => Math.round(random() * 2000))).flat();
    const args = [10 + random() * 20, run % 2 ? 0 : 5, run % 3 ? 40 + random() * 300 : 0, 3 + Math.floor(random() * 30), ...points];
    try { assert.equal(pipe(...args).chi, args[1] ? 0 : 2); closed++; } catch (error) {
      assert.equal(error.code, 'G_RANGE', error.message);
      const fit = /at most ([\d.]+)mm/.exec(error.hint ?? '');
      if (!fit) continue;
      try { pipe(args[0], args[1], Number(fit[1]), ...args.slice(3)); repaired++; } catch (again) { assert.notEqual(again.message, error.message); }
    }
  }
  assert.ok(closed > 200 && repaired > 20, closed + ' ' + repaired);
});

test('limits and language', () => {
  for (const args of [[10, 10, 0, 8], [10, -1, 0, 8], [10, 0, 10, 8], [10, 0, -1, 8], [10, 0, 0, 2]]) assert.throws(() => pipe(...args, 0, 0, 0, 100, 0, 0, 100, 100, 0), e => e.code === 'G_RANGE');
  assert.throws(() => pipe(10, 0, 0, 8, 0, 0, 0, 0, 0, 0), /coincide/);
  assert.throws(() => pipe(10, 0, 0, 8, 0, 0, 0, 100, 0, 0, 0, 1, 0), /turns back/);
  assert.equal(pipe(10, 0, 50, 8, 0, 0, 0, 100, 0, 0, 200, 0, 0).chi, 2); // collinear point
  const text = (version, args) => `solidtext ${version}; scene S { part p = pipe(${args}) color #ffffff; }`;
  assert.ok(check(text('0.6', '10mm, 0mm, 0mm, 8, 0mm,0mm,0mm, 1m,0mm,0mm')).ok);
  assert.equal(check(text('0.5', '10mm, 0mm, 0mm, 8, 0mm,0mm,0mm, 1m,0mm,0mm')).errors[0].code, 'SHAPE');
  assert.match(check(text('0.6', '10mm, 0mm, 0mm, 8, 0mm,0mm,0mm')).errors[0].hint, /pipe\(outerRadius/);
});

test('perspective: a projected point and its ray agree, and the nearer part is picked', () => {
  const snapshot = build(compile(readFileSync(new URL('../examples/pipework.solid', import.meta.url), 'utf8')));
  const camera = cameraFor(snapshot.bounds, 1.6, 0.6, 0.5, 1.3, true), m = camera.m;
  for (const p of [snapshot.bounds[0], snapshot.bounds[1], [100, 900, 50]]) {
    const [x, y, z, w] = [0, 1, 2, 3].map(i => m[i] * p[0] + m[4 + i] * p[1] + m[8 + i] * p[2] + m[12 + i]);
    assert.ok(w > 0 && Math.abs(z / w) <= 1);
    const { origin, direction } = rayAt(camera, x / w, y / w), d = p.map((v, i) => v - origin[i]), k = Math.hypot(...d) / Math.hypot(...direction);
    d.forEach((v, i) => near(v, direction[i] * k, 1e-6));
  }
  const boxes = build(compile('solidtext 0.6; scene S { part far = box(40mm,40mm,1mm) color #ffffff at(0mm,0mm,-50mm); part close = box(10mm,10mm,1mm) color #ffffff at(0mm,0mm,50mm); }'));
  const front = cameraFor(boxes.bounds, 1, 0, 0, 1, true), ray = rayAt(front, 0, 0);
  assert.equal(pickFrame(frameAt(boxes), ray.origin, ray.direction), 'S/close');
});
