import assert from 'node:assert/strict';
import { test, after } from 'node:test';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateSync } from 'node:zlib';
import { check, toGLB, toSTL, renderPNG } from '../lib/index.mjs';
import { decode } from './decode-glb.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const dir = mkdtempSync(join(tmpdir(), 'solidtext-cli-'));
after(() => rmSync(dir, { recursive: true, force: true }));
const out = name => join(dir, name);
const write = (name, text) => { writeFileSync(out(name), text); return out(name); };
// The same tests run on the native program: SOLIDTEXT_BIN=rust/target/release/solidtext npm test
const native = process.env.SOLIDTEXT_BIN;
const run = (args, input) => spawnSync(native ?? process.execPath, [...(native ? [] : [join(root, 'bin/solidtext.mjs')]), ...args], { input, encoding: 'utf8' });
const ok = (args, input) => { const r = run(args, input); assert.equal(r.status, 0, r.stderr); return r.stdout; };
const fails = (status, args, pattern, input) => {
  const r = run(args, input);
  assert.equal(r.status, status, r.stderr + r.stdout);
  assert.match(r.stderr, pattern);
  assert.doesNotMatch(r.stderr, /\n\s+at /);
};

const BOX = 'solidtext 0.3; scene Box {\n  param w = 10mm;\n  part a = box(w,20mm,30mm) color #cc3333 at(5mm,0mm,0mm);\n}\n';
const box = write('box.solid', BOX);
const bad = write('bad.solid', 'solidtext 0.3;\nscene Bad {\n  part a = box(w,1mm,1mm) color #ffffff;\n}\n');
const factory = join(root, 'examples/factory-visual.solid');

function readSTL(bytes) {
  const count = bytes.readUInt32LE(80);
  assert.equal(bytes.length, 84 + 50 * count);
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  let volume = 0;
  for (let i = 0; i < count; i++) {
    const [a, b, c] = [0, 1, 2].map(v => [0, 1, 2].map(k => bytes.readFloatLE(84 + 50 * i + 12 + 12 * v + 4 * k)));
    for (const p of [a, b, c]) p.forEach((x, k) => { min[k] = Math.min(min[k], x); max[k] = Math.max(max[k], x); });
    volume += (a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6;
  }
  return { count, min, max, volume };
}

// Signed volume of every placed GLB mesh, converted from m3 to mm3.
function glbVolume(bytes) {
  const { g, access } = decodeAny(bytes);
  let total = 0;
  for (const node of g.nodes) {
    const prim = g.meshes[node.mesh].primitives[0], points = access(prim.attributes.POSITION), ix = access(prim.indices), m = node.matrix;
    const world = points.map(([x, y, z]) => [0, 1, 2].map(k => m[k] * x + m[k + 4] * y + m[k + 8] * z + m[k + 12]));
    for (let i = 0; i < ix.length; i += 3) {
      const [a, b, c] = [world[ix[i]], world[ix[i + 1]], world[ix[i + 2]]];
      total += (a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6;
    }
  }
  return total * 1e9;
}
// The CLI writes normals, which add a third accessor per mesh; the shared decoder accepts them.
const decodeAny = bytes => decode(new Uint8Array(bytes));

function readPNG(bytes) {
  assert.deepEqual([...bytes.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  const data = [];
  let width, height;
  for (let i = 8; i < bytes.length;) {
    const size = bytes.readUInt32BE(i), type = bytes.toString('latin1', i + 4, i + 8), body = bytes.subarray(i + 8, i + 8 + size);
    if (type === 'IHDR') { width = body.readUInt32BE(0); height = body.readUInt32BE(4); assert.deepEqual([...body.subarray(8, 10)], [8, 2]); }
    if (type === 'IDAT') data.push(body);
    i += size + 12;
  }
  const raw = inflateSync(Buffer.concat(data));
  assert.equal(raw.length, height * (width * 3 + 1));
  const pixel = (x, y) => [...raw.subarray(y * (width * 3 + 1) + 1 + x * 3, y * (width * 3 + 1) + 4 + x * 3)];
  return { width, height, pixel };
}

test('check reports exact bounds, volume and parameters', () => {
  const result = JSON.parse(ok(['check', box, '--json']));
  assert.equal(result.ok, true);
  assert.deepEqual(result.stats.bounds, [[0, -10, -15], [10, 10, 15]]);
  assert.ok(Math.abs(result.stats.volume - 6000) < 1e-9);
  assert.equal(result.stats.parts, 1);
  assert.equal(result.stats.triangles, 12);
  assert.deepEqual(result.stats.parameters, [{ name: 'w', kind: 'length', value: 10, raw: '10mm' }]);
  const text = ok(['check', box]);
  assert.match(text, /min 0 -10 -15, max 10 10 15/);
  assert.match(text, /Volume \(mm3, sum of parts\): 6000/);
  assert.match(ok(['check', '-'], BOX), /Parts: 1/);
});

test('check failures give position, code and exit 1', () => {
  fails(1, ['check', bad], /bad\.solid:3:16 NAME Unknown or forward reference w\./);
  fails(1, ['check', '-'], /^<stdin>:1:1 SYNTAX /, 'nonsense');
  fails(1, ['check', out('missing.solid')], /Cannot read .*missing\.solid/);
  const r = run(['check', bad, '--json']);
  assert.equal(r.status, 1);
  assert.equal(JSON.parse(r.stdout).errors[0].code, 'NAME');
});

test('build writes STL and GLB of equal volume', () => {
  ok(['build', box, '-o', out('box.stl')]);
  const stl = readSTL(readFileSync(out('box.stl')));
  assert.equal(stl.count, 12);
  assert.deepEqual([stl.min, stl.max], [[0, -10, -15], [10, 10, 15]]);
  assert.ok(Math.abs(stl.volume - 6000) < 1e-6);
  ok(['build', factory, '-o', out('factory.stl')]);
  ok(['build', factory, '-o', out('factory.glb')]);
  const a = readSTL(readFileSync(out('factory.stl'))).volume, b = glbVolume(readFileSync(out('factory.glb')));
  assert.ok(Math.abs(a - b) / b < 1e-5, a + ' ' + b);
});

test('--set and --time change the result', () => {
  ok(['build', box, '-o', out('wide.stl'), '--set', 'w=2cm']);
  assert.ok(Math.abs(readSTL(readFileSync(out('wide.stl'))).volume - 12000) < 1e-6);
  const spin = write('spin.solid', 'solidtext 0.3; scene S { part a = box(10mm,2mm,2mm) color #ffffff at(20mm,0mm,0mm) spin(0deg,0deg,0deg); group g spin(0deg,90deg,0deg) { part b = box(1mm,1mm,1mm) color #ffffff at(50mm,0mm,0mm); } }');
  ok(['build', spin, '-o', out('t0.stl')]);
  ok(['build', spin, '-o', out('t1.stl'), '--time', '1']);
  assert.notDeepEqual(readFileSync(out('t0.stl')), readFileSync(out('t1.stl')));
});

test('build failures', () => {
  fails(1, ['build', box, '-o', out('x.stl'), '--set', 'nope=1'], /box\.solid:1:1 PARAM Unknown parameter nope/);
  fails(1, ['build', box, '-o', out('x.stl'), '--set', 'w=5'], /box\.solid:2:13 PARAM Parameter w needs a number with mm, cm or m/);
  fails(1, ['build', box, '-o', out('x.stl'), '--set', 'w=0mm'], /:\d+:\d+ \w+ /);
  fails(1, ['build', bad, '-o', out('x.glb')], /:3:16 NAME /);
  fails(1, ['build', box, '-o', out('no/such/x.glb')], /Cannot write/);
  fails(2, ['build', box], /needs -o/);
  fails(2, ['build', box, '-o', out('x.obj')], /\.glb or \.stl/);
  fails(2, ['build', box, '-o', out('x.stl'), '--time', 'soon'], /--time/);
  fails(2, ['build', box, '-o', out('x.stl'), '--set', 'w'], /name=value/);
  assert.equal(existsSync(out('x.stl')), false);
});

test('existing output is kept unless --force', () => {
  for (const [command, name] of [['build', 'keep.glb'], ['build', 'keep.stl'], ['render', 'keep.png']]) {
    write(name, 'keep me');
    fails(1, [command, box, '-o', out(name)], /already exists/);
    assert.equal(readFileSync(out(name), 'utf8'), 'keep me');
    ok([command, box, '-o', out(name), '--force']);
    assert.notEqual(readFileSync(out(name)).toString(), 'keep me');
  }
});

test('render draws every view with a non-background centre', () => {
  for (const view of ['iso', 'front', 'side', 'top']) {
    ok(['render', box, '-o', out(view + '.png'), '--size', '120x80', '--view', view]);
    const image = readPNG(readFileSync(out(view + '.png')));
    assert.deepEqual([image.width, image.height], [120, 80]);
    assert.notDeepEqual(image.pixel(60, 40), image.pixel(0, 0), view);
    const [r, g, b] = image.pixel(60, 40);
    assert.ok(r > g && r > b, 'part colour in ' + view);
  }
  ok(['render', '-', '-o', out('stdin.png')], BOX);
  assert.deepEqual([readPNG(readFileSync(out('stdin.png'))).width], [900]);
});

test('render keeps the nearer part in front', () => {
  const two = 'solidtext 0.3; scene T { part near = box(10mm,10mm,2mm) color #00ff00 at(0mm,0mm,20mm); part far = box(30mm,30mm,2mm) color #0000ff; }';
  const image = readPNG(renderPNG(two, { width: 90, height: 90, view: 'front' }));
  const [, g, b] = image.pixel(45, 45);
  assert.ok(g > b);
});

test('render failures', () => {
  fails(1, ['render', bad, '-o', out('y.png')], /:3:16 NAME /);
  fails(2, ['render', box, '-o', out('y.png'), '--size', '9'], /WIDTHxHEIGHT/);
  fails(2, ['render', box, '-o', out('y.png'), '--size', '9000x9000'], /Image size/);
  fails(2, ['render', box, '-o', out('y.png'), '--view', 'back'], /--view/);
  fails(2, ['render', box, '-o', out('y.jpg')], /\.png/);
});

test('help, version and usage errors', () => {
  assert.match(ok(['help']), /Separate parts are not merged; union does that/);
  assert.match(ok(['--help']), /Usage:/);
  assert.equal(ok(['--version']).trim(), '0.6.0-alpha.2');
  fails(2, [], /Missing command/);
  fails(2, ['explode', box], /Unknown command/);
  fails(2, ['check'], /exactly one source/);
  fails(2, ['check', box, '--nope'], /nope/);
  fails(2, ['check', box, '--force'], /does not apply/);
});

test('library API', () => {
  assert.equal(check(BOX).ok, true);
  assert.equal(check('nonsense').errors[0].code, 'SYNTAX');
  assert.ok(Math.abs(check(BOX, { params: { w: '20mm' } }).stats.volume - 12000) < 1e-9);
  assert.equal(toSTL(BOX).length, 684);
  assert.equal(decodeAny(toGLB(BOX, { params: { w: '2cm' } })).triangles, 12);
});

test('package contains only the intended files', () => {
  const r = spawnSync('npm', ['pack', '--dry-run', '--json', '--offline'], { cwd: root, encoding: 'utf8', shell: process.platform === 'win32', env: { ...process.env, npm_config_cache: out('npm') } });
  assert.equal(r.status, 0, r.stderr);
  const files = JSON.parse(r.stdout)[0].files.map(f => f.path);
  const allowed = /^(package\.json|README\.md|LICENSE|AGENTS\.md|llms\.txt|bin\/solidtext\.mjs|lib\/(index|core)\.mjs|lib\/solidtext\.wasm|docs\/(language|guide|uputstvo|cli|api|errors|examples|architecture)\.md|docs\/learn\/[\w-]+\.md|docs\/images\/[\w-]+\.png|(docs\/)?examples\/[\w-]+\.solid)$/;
  assert.deepEqual(files.filter(f => !allowed.test(f)), []);
  for (const needed of ['bin/solidtext.mjs', 'lib/index.mjs', 'lib/core.mjs', 'lib/solidtext.wasm', 'docs/language.md']) {
    assert.ok(files.includes(needed), needed);
  }
});
