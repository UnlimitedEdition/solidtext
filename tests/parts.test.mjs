import assert from 'node:assert/strict';
import { test } from 'node:test';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { check, toCSV, toParts } from '../lib/index.mjs';
import { makeMesh, validateMesh } from '../reference/geometry/kernel.mjs';
import { pipeMeasures } from '../reference/geometry/pipe.mjs';

const near = (a, b, e) => assert.ok(Math.abs(a - b) <= e, a + ' vs ' + b);
const scene = body => 'solidtext 0.6; scene S {' + body + '}';
const pipework = readFileSync(new URL('../examples/pipework.solid', import.meta.url), 'utf8');

test('equal parts are counted once, different size, drilling or density are not', () => {
  const { rows, parts, mass, unweighed } = toParts(scene('repeat r(i, 6) { part plate = box(100mm, 10mm, 200mm) color #ffffff density(7850) at(0mm, i * 20mm, 0mm); } part plate = box(100mm, 10mm, 200mm) hole(5mm, 0mm, 0mm, 32) color #ffffff; part lid = box(100mm, 12mm, 200mm) color #ffffff density(7850);'));
  assert.deepEqual(rows.map(r => [r.name, r.quantity, r.description]), [['plate', 6, '100 x 10 x 200'], ['plate', 1, '100 x 10 x 200, holes: 1 x D10'], ['lid', 1, '100 x 12 x 200']]);
  near(rows[0].mass, 1.57, 1e-9); near(mass, 6 * 1.57 + 1.884, 1e-9); // 0.0002 m3 of steel is 1.57 kg
  assert.deepEqual([parts, unweighed], [8, 1]);
});

test('pipe: centre line, bends and mass against hand calculation', () => {
  const { rows: [r], pipe } = toParts(scene('part run = pipe(30mm, 27mm, 90mm, 128, 0mm,0mm,0mm, 1m,0mm,0mm, 1m,1m,0mm, 1m,1m,2m) color #ffffff density(7850);'));
  const length = 4000 - 4 * 90 + 2 * 90 * Math.PI / 2;
  near(r.length, length, 1e-9); near(pipe, length, 1e-9);
  assert.equal(r.description, 'D60 x 3, bends R90: 2 x 90 deg');
  near(r.mass, Math.PI * (0.03 ** 2 - 0.027 ** 2) * length / 1000 * 7850, 0.01);
  for (const path of [[0, 0, 0, 500, 0, 0, 500, 300, 100], [0, 0, 0, 400, 400, 0, 900, 100, 50, 900, 800, 0]]) {
    const section = 48 * Math.sin(Math.PI / 48) * 400;
    near(validateMesh(makeMesh('pipe', [20, 0, 60, 96, ...path])).volume / section / pipeMeasures([20, 0, 60, 96, ...path]).length, 1, 2e-4);
  }
});

test('the pipework list follows a parameter', () => {
  const count = params => Object.fromEntries(toParts(pipework, { params }).rows.map(r => [r.name, r.quantity]));
  assert.equal(count({}).head, 6 * 8); assert.equal(count({ bolts: '12' }).head, 6 * 12);
  assert.equal(toParts(pipework).rows.reduce((n, r) => n + r.quantity, 0), toParts(pipework).parts);
});

test('CSV: quoting, both number styles, and the command line', () => {
  const list = (scene('part p = box(1.5mm, 10mm, 200mm) hole(0.2mm, 0mm, 0mm, 32) color #ffffff density(1000);'));
  const [, plain] = toCSV(list).split('\r\n'), [, comma] = toCSV(list, { decimalComma: true }).split('\r\n');
  assert.ok(plain.startsWith('p,1,box,"1.5 x 10 x 200, holes: 1 x D0.4",,3.00,1000,0.003'), plain);
  assert.ok(comma.startsWith('p;1;box;1,5 x 10 x 200, holes: 1 x D0,4;;3,00;1000;0,003'), comma);
  const r = spawnSync(process.execPath, ['bin/solidtext.mjs', 'parts', 'examples/pipework.solid', '--set', 'bolts=10'], { cwd: new URL('..', import.meta.url), encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr); assert.match(r.stdout, /^Part,Quantity/); assert.match(r.stdout, /\nhead,60,cylinder/);
});

test('density is bounded and reserved only in 0.6', () => {
  for (const d of ['0', '-1', '30000']) assert.equal(check(scene(`part p = box(1mm,1mm,1mm) color #ffffff density(${d});`)).errors[0].code, 'RANGE');
  assert.ok(check('solidtext 0.5; scene S { part density = box(1mm,1mm,1mm) color #ffffff; }').ok);
});
