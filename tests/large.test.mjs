import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { compile } from '../reference/compiler/compiler.mjs';
import { build, frameAt, pickFrame } from '../reference/runtime/scene.mjs';
import { exportGLB } from '../reference/interchange/glb.mjs';
import { renderPNG } from '../lib/index.mjs';

const arena = readFileSync(new URL('../examples/arena-5000.solid', import.meta.url), 'utf8');
const scene = (body, version = '0.6') => compile('solidtext ' + version + '; scene S {' + body + '}');
const code = expected => error => error.code === expected;
const grid = (n, m) => `repeat a(i, ${n}) { repeat b(j, ${m}) { part p = box(1mm,1mm,1mm) color #ffffff at(i * 2mm, 0mm, j * 2mm); } }`;

test('S3: 5000 unique seats at independently computed positions', () => {
  const plan = compile(arena), seats = plan.parts.filter(p => p.id.endsWith('/chair/base'));
  assert.equal(seats.length, 5000);
  assert.equal(new Set(plan.parts.map(p => p.id)).size, plan.parts.length);
  const byId = new Map(seats.map(p => [p.id, p]));
  for (const [s, r, p] of [[0, 0, 0], [2, 6, 11], [9, 19, 24]]) {
    const t = byId.get(`Arena/sector[${s}]/row[${r}]/place[${p}]/chair/base`).transforms[0];
    const angle = (s * 36 + 2 + 32 * (p + 0.5) / 25) * Math.PI / 180, radius = 30000 + 900 * r;
    for (const [value, expected] of [[t.at[0], radius * Math.cos(angle)], [t.at[1], 350 * r], [t.at[2], radius * Math.sin(angle)]])
      assert.ok(Math.abs(value - expected) < 1e-6);
  }
});

test('S3: seats share two meshes; a ray from above picks one exact seat', () => {
  const snapshot = build(compile(arena.replace('roof = true', 'roof = false')));
  assert.equal(new Set(snapshot.parts.filter(p => p.id.includes('/chair/')).map(p => p.mesh)).size, 2);
  const frame = frameAt(snapshot), angle = (2 * 36 + 2 + 32 * 11.5 / 25) * Math.PI / 180, radius = 30000 + 900 * 6;
  assert.equal(pickFrame(frame, [radius * Math.cos(angle), 50000, radius * Math.sin(angle)], [0, -1, 0]), 'Arena/sector[2]/row[6]/place[11]/chair/base');
});

test('limits: 0.5 keeps 512 parts and points to 0.6; 0.6 stops at 20000', () => {
  assert.throws(() => scene(grid(27, 19), '0.5'), e => e.code === 'LIMIT' && /0\.6/.test(e.hint));
  assert.equal(scene(grid(27, 19)).parts.length, 513);
  assert.equal(build(scene(grid(200, 100))).parts.length, 20000);
  assert.throws(() => scene(grid(201, 100)), code('LIMIT'));
  // A large run must not loosen the next ordinary one.
  assert.throws(() => scene(grid(27, 19), '0.5'), code('LIMIT'));
});

test('work is bounded: nested repeats stop quickly', () => {
  const start = performance.now();
  assert.throws(() => scene('repeat a(i,256) { repeat b(j,256) { repeat c(k,256) { part p = box(1mm,1mm,1mm) color #ffffff; } } }'), code('LIMIT'));
  assert.ok(performance.now() - start < 1500);
});

test('opacity and glow: plan, GLB and preview', () => {
  const body = 'part back = box(40mm,40mm,2mm) color #ff0000 at(0mm,0mm,-20mm); part pane = box(40mm,40mm,2mm) color #00ff00 material(0, 0.1, 0.25) at(0mm,0mm,20mm); part lamp = box(4mm,4mm,4mm) color #ffcc00 glow(0.5) at(0mm,60mm,0mm);';
  const plan = scene(body), pane = plan.parts[1], lamp = plan.parts[2];
  assert.deepEqual([pane.material, lamp.glow, 'glow' in pane], [[0, 0.1, 0.25], 0.5, false]);
  const bytes = exportGLB(build(plan)), size = new DataView(bytes.buffer).getUint32(12, true);
  const { materials } = JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + size)));
  assert.deepEqual([materials[1].alphaMode, materials[1].pbrMetallicRoughness.baseColorFactor[3], materials[0].alphaMode], ['BLEND', 0.25, undefined]);
  assert.ok(Math.abs(materials[2].emissiveFactor[0] - 0.5) < 1e-9);
  assert.notDeepEqual(renderPNG('solidtext 0.6; scene S {' + body + '}', { width: 64, height: 64, view: 'front' }), renderPNG('solidtext 0.6; scene S {' + body.replace(', 0.25)', ', 1)') + '}', { width: 64, height: 64, view: 'front' }));
  const p = tail => () => scene('part p = box(1mm,1mm,1mm) color #ffffff ' + tail + ';');
  assert.throws(p('material(0,0,1.1)'), code('RANGE')); assert.throws(p('glow(2)'), code('RANGE')); assert.throws(p('glow(1,1)'), code('ARITY'));
  assert.throws(() => scene('part p = box(1mm,1mm,1mm) color #ffffff material(0,0,0.5);', '0.5'), code('ARITY'));
  assert.equal(scene('part glow = box(1mm,1mm,1mm) color #ffffff;', '0.5').parts.length, 1);
});
