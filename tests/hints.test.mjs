import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compile } from '../reference/compiler/compiler.mjs';
import { build } from '../reference/runtime/scene.mjs';
import { check } from '../lib/index.mjs';

const hint = body => { const r = check('solidtext 0.5; scene S {' + body + '}'); assert.equal(r.ok, false, body); return r.errors[0].hint; };
const part = (shape, tail = 'color #ffffff') => 'part p = ' + shape + ' ' + tail + ';';

test('language mistakes come with the repair', () => {
  assert.match(hint(part('box(10, 1mm, 1mm)')), /10mm/);
  assert.match(hint(part('box(1mm,1mm,1mm)', 'color #ffffff rotate(0,0,90)')), /90deg/);
  assert.match(hint(part('box(1mm,1mm,1mm)', '')), /needs a color/);
  assert.match(hint(part('box(1mm,1mm,1mm)', 'color #ffffff rotate(0deg,0deg,0deg) at(0mm,0mm,0mm)')), /order/);
  assert.match(hint(part('box(1mm,1mm)')), /box\(width, height, depth\)/);
  assert.match(hint(part('cilinder(1mm,1mm,8)')), /cylinder/);
  assert.match(hint('param width = 9mm;' + part('box(widht,1mm,1mm)')), /width/);
  assert.match(hint('let a = 1mm\n' + part('box(a,1mm,1mm)')), /line 1/);
  assert.equal(hint('let a = zzzzqq;' + part('box(1mm,1mm,1mm)')), undefined);
});

test('words from other tools lead to the right word here', () => {
  assert.match(hint(part('cube(1mm,1mm,1mm)')), /^Write box\(/);
  assert.match(hint(part('ball(1mm,8)')), /^Write sphere\(/);
  assert.equal(check('solidtext 0.4; scene S {' + part('ball(1mm,8)') + '}').errors[0].hint, undefined); // no sphere there
  assert.match(hint(part('difference(1mm)')), /0\.7.*cut.*hole\(radius/);
  assert.match(hint(part('box(1in,1mm,1mm)')), /25\.4mm/);
  assert.match(hint(part('box(1mm,1mm,1mm)', 'color red')), /#ff0000/);
  assert.match(hint(part('box(1mm,1mm,1mm)', 'color #ffffff position(1mm,1mm,1mm)')), /at\(x, y, z\)/);
  assert.match(hint(part('box(1mm,1mm,1mm)', 'translate(1mm,1mm,1mm) color #ffffff')), /at\(x, y, z\)/);
  // A name the program declares is still its own.
  assert.ok(check('solidtext 0.5; scene S { let red = #ff0000; let cube = 1mm;' + part('box(cube,1mm,1mm)', 'color red') + '}').ok);
});

test('the radius in a hole hint really fits, and a clearly larger one does not', () => {
  const at = (r, x, z, more = '') => part('box(100mm,10mm,60mm) hole(' + r + 'mm,' + x + 'mm,' + z + 'mm,64)' + more);
  for (const [x, z, more] of [[44, 0, ''], [0, 25, ''], [-38.5, 21.25, ''], [0, 0, ' hole(5mm,14mm,0mm,64)']]) {
    const error = (() => { try { build(compile('solidtext 0.5; scene S {' + at(40, x, z, more) + '}')); } catch (e) { return e; } })();
    assert.equal(error.code, 'G_PROFILE');
    const { radius } = error.fit;
    assert.match(error.hint, new RegExp(String(radius).replace('.', '\\.') + 'mm'));
    assert.ok(check('solidtext 0.5; scene S {' + at(radius, x, z, more) + '}').ok, x + ' ' + radius);
    assert.equal(check('solidtext 0.5; scene S {' + at(radius + 0.1, x, z, more) + '}').ok, false);
  }
  assert.match(hint(at(5, 70, 0)), /inside the outline/);
});

test('hints never appear on success and do not change codes', () => {
  assert.deepEqual(check('solidtext 0.5; scene S {' + part('box(1mm,1mm,1mm)') + '}').errors, []);
  assert.equal(check('solidtext 0.5; scene S {' + part('box(1,1mm,1mm)') + '}').errors[0].code, 'TYPE');
});
