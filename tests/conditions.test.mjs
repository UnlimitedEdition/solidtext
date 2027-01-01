import { createHash } from 'node:crypto';
import {test} from 'node:test';import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {compile} from '../reference/compiler/compiler.mjs';
import {patchParameters,affectedParts} from '../reference/interchange/parameter-editor.mjs';

const CUBE = 'part p = box(1mm,1mm,1mm) color #ffffff;';
const src = (body, version = '0.5') => `solidtext ${version}; scene S { ${body} }`;
const plan = (body, version) => compile(src(body, version));
const rejects = (body, code, version) => assert.throws(() => plan(body, version),
  e => { assert.equal(e.code, code, body + ' -> ' + e.message); assert.ok(e.line >= 1 && e.column >= 1); return true; });
// One part whose x translation, colour or presence exposes the value.
const x = (expr, pre = '') => plan(pre + `part p = box(1mm,1mm,1mm) color #ffffff at(${expr},0mm,0mm);`).parts[0].transforms[0].at[0];
const truth = (expr, pre = '') => x(`if(${expr},1mm,0mm)`, pre) === 1;
const bad = (expr, code, pre = '') => rejects(pre + `let q = ${expr}; ${CUBE}`, code);

test('bool literals, params and entries', () => {
  const text = src('param lid = true; param off=false; let also = lid; ' + CUBE);
  const [lid, off] = compile(text).params;
  const start = text.indexOf('true');
  assert.deepEqual(lid, {name:'lid',kind:'bool',value:true,raw:'true',start,end:start+4});
  assert.equal(off.value, false);
  rejects('param a = -true; ' + CUBE, 'SYNTAX');
  rejects('let true = 1; ' + CUBE, 'NAME');
  rejects('param lid = true; ' + CUBE, 'SYNTAX', '0.4');
});

test('comparisons on matching kinds', () => {
  for (const e of ['1<2','2<=2','3>2','3>=3','1cm==10mm','1mm!=2mm','90deg>1rad','true==true','true!=false','#ABCDEF==#abcdef','#000000!=#000001']) assert.ok(truth(e), e);
  for (const e of ['2<1','3<=2','1>2','1>=2','1!=1','#ffffff!=#FFFFFF']) assert.ok(!truth(e), e);
  for (const e of ['1<1mm','1mm==1deg','true==1','#000000<#000001','true<false','#000000==true']) bad(e, 'TYPE');
  for (const e of ['1<2<3','1==1==true','1<2!=true','1 ! 2']) bad(e, e.includes(' ! ') ? 'TOKEN' : 'SYNTAX');
  assert.ok(truth('(1<2)==true'));
  assert.ok(truth('1<2 and 2<3'));
  rejects('let q = 1<2; ' + CUBE, 'SYNTAX', '0.4');
});

test('not, and, or: precedence, types, short circuit', () => {
  assert.ok(truth('true or false and false'));
  assert.ok(!truth('not true and false'));
  assert.ok(truth('not 1 > 2'));
  assert.ok(truth('not not true'));
  assert.ok(truth('1+2*3 == 7'));
  assert.ok(truth('-1 < 0 and -(2) == -2'));
  assert.ok(!truth('false and 1/0 > 0'));
  assert.ok(truth('true or 1/0 > 0'));
  bad('true and 1/0 > 0', 'ZERO');
  for (const e of ['not 1','1 and true','true and 1','false or 1mm','#000000 or true']) bad(e, 'TYPE');
  for (const e of ['true == not false','-not true','1 + not true']) bad(e, 'SYNTAX');
});

test('bool and color never reach arithmetic', () => {
  for (const e of ['true+true','true-false','true*2','2*true','true/1','1/true','-true','sin(true)','abs(true)','min(true,false)',
    'abs(#000000)','min(#000000,#000000)','floor(true)','#000000+#000000']) bad(e, 'TYPE');
  rejects('repeat r(i,true) { ' + CUBE + ' }', 'TYPE');
  rejects('part p = box(true,1mm,1mm) color #ffffff;', 'TYPE');
  rejects('part p = box(1mm,1mm,1mm) color true;', 'TYPE');
});

test('if expression is lazy, takes every kind', () => {
  assert.equal(x('if(true,2mm,3mm)'), 2);
  assert.equal(x('if(false,2mm,3mm)'), 3);
  assert.equal(x('1mm*if(n==0, 0, 1/n)', 'let n=0; '), 0);
  assert.equal(x('1mm*if(n==0, 0, 1/n)', 'let n=4; '), 0.25);
  assert.equal(plan('part p = box(1mm,1mm,1mm) color if(false,#000000,#123456);').parts[0].color, '#123456');
  assert.ok(truth('if(true,false,true)==false'));
  bad('if(1,2,3)', 'TYPE');
  bad('if(true,1)', 'ARITY');
});

test('new expressions work in function bodies and component arguments', () => {
  assert.equal(x('f(-3mm)', 'fn f(v) = if(v < 0mm or v > 5mm, abs(v), v); '), 3);
  const p = plan('component c(on) { if k(on) { ' + CUBE + ' } } instance a = c(true); instance b = c(not true); ' + CUBE);
  assert.deepEqual(p.parts.map(q => q.id), ['S/a/k/p', 'S/p']);
});

test('if statement: branches, paths, scopes', () => {
  const body = 'param lid = true; group g { if top(lid) { ' + CUBE + ' } else { part p = cylinder(1mm,1mm,8) color #000000; } }';
  const a = compile(src(body)), b = compile(src(body.replace('lid = true', 'lid = false')));
  assert.deepEqual([a.parts[0].id, a.parts[0].op, b.parts[0].id, b.parts[0].op], ['S/g/top/p','box','S/g/top/p','cylinder']);
  assert.equal(a.parts[0].transforms.length, 2);
  assert.deepEqual(plan('repeat r(i,4) { if odd(mod(i,2)==1) { ' + CUBE + ' } }').parts.map(p => p.id), ['S/r[1]/odd/p','S/r[3]/odd/p']);
  assert.deepEqual(plan('if a(false) { let z = 1/0; part q = box(1mm,1mm,1mm) color #ffffff; } ' + CUBE).parts.map(p => p.id), ['S/p']);
  rejects('if a(false) { ' + CUBE + ' }', 'EMPTY');
  rejects('if a(1) { ' + CUBE + ' }', 'TYPE');
  rejects('if (true) { ' + CUBE + ' }', 'SYNTAX');
  rejects('if a true { ' + CUBE + ' }', 'SYNTAX');
  rejects('if a(true) { } else if b(true) { } ' + CUBE, 'SYNTAX');
  rejects('else { } ' + CUBE, 'SYNTAX');
  rejects('if a(true) { param z=1; } ' + CUBE, 'SCOPE');
  rejects('if a(true) { fn f()=1; } ' + CUBE, 'SCOPE');
  rejects('if p(true) { } ' + CUBE, 'NAME');
  rejects('if a(true) { let z=1; } else { let y=z; } ' + CUBE, 'NAME');
  rejects('if a(true) { let z=1; } let y=z; ' + CUBE, 'NAME');
  rejects('if a(true) { ' + CUBE + ' }', 'SYNTAX', '0.4');
});

test('functions: values and kinds', () => {
  const v = e => x(`1mm*(${e})`);
  assert.deepEqual(['min(2,3)','max(2,3)','mod(7,3)','mod(-7,3)','mod(7,-3)','abs(-2)','floor(-1.5)','ceil(-1.5)','round(2.5)','round(-2.5)'].map(v),
    [2,3,1,2,-2,2,-2,-1,3,-2]);
  assert.ok(truth('min(1cm,3mm)==3mm and max(10deg,20deg)==20deg and abs(-1deg)==1deg and mod(370deg,360deg)==10deg'));
  assert.ok(Math.abs(v('tan(45deg)') - 1) < 1e-12);
  assert.ok(truth('atan2(1,1) > 44.999deg and atan2(1mm,1mm) < 45.001deg'));
  bad('mod(1,0)', 'ZERO');
  for (const e of ['min(1,1mm)','floor(1mm)','ceil(1deg)','round(1mm)','atan2(1,1mm)','atan2(1deg,1deg)','tan(1)']) bad(e, 'TYPE');
  for (const e of ['min(1)','abs(1,2)','atan2(1)']) bad(e, 'ARITY');
});

test('sphere and cone plans', () => {
  const p = plan('part a = sphere(5mm,16) color #ffffff; part b = cone(5mm,0mm,1cm,12) color #ffffff;').parts;
  assert.deepEqual([p[0].op, p[0].args, p[1].op, p[1].args], ['sphere',[5,16],'cone',[5,0,10,12]]);
  rejects('part a = sphere(5mm) color #ffffff;', 'ARITY');
  rejects('part a = cone(5mm,1mm,1mm) color #ffffff;', 'ARITY');
  rejects('part a = sphere(5,16) color #ffffff;', 'TYPE');
  rejects('part a = sphere(5mm,16) color #ffffff;', 'SHAPE', '0.4');
});

test('edge clause', () => {
  const box = edge => plan(`part p = box(9mm,9mm,9mm) ${edge} color #ffffff material(0,1);`).parts[0];
  assert.deepEqual(box('chamfer(1mm)').edge, [1,1]);
  assert.deepEqual(box('fillet(1cm,4)').edge, [10,4]);
  assert.ok(!('edge' in box('')));
  assert.deepEqual(plan('part p = cylinder(9mm,9mm,8) fillet(1mm,2) color #ffffff;').parts[0].edge, [1,2]);
  const r = (shape, code, version) => rejects(`part p = ${shape} color #ffffff;`, code, version);
  r('tube(2mm,1mm,1mm,8) chamfer(1mm)', 'SHAPE');
  r('box(9mm,9mm,9mm) hole(1mm,0mm,0mm,8) chamfer(1mm)', 'SHAPE');
  r('box(9mm,9mm,9mm) chamfer(1mm) hole(1mm,0mm,0mm,8)', 'SHAPE');
  r('box(9mm,9mm,9mm) chamfer(1mm) fillet(1mm,2)', 'SYNTAX');
  r('box(9mm,9mm,9mm) chamfer(1mm,2)', 'ARITY');
  r('box(9mm,9mm,9mm) fillet(1mm)', 'ARITY');
  r('box(9mm,9mm,9mm) chamfer(1)', 'TYPE');
  r('box(9mm,9mm,9mm) fillet(1mm,2mm)', 'TYPE');
  r('box(9mm,9mm,9mm) chamfer(1mm)', 'SYNTAX', '0.4');
});

test('new words stay identifiers before 0.5', () => {
  const words = ['true','false','if','else','not','and','or','min','max','mod','abs','floor','ceil','round','atan2','tan','sphere','cone','chamfer','fillet'];
  for (const version of ['0.2','0.3','0.4']) {
    const p = plan(words.map(w => `let ${w} = 1;`).join('') + 'fn f(v)=v; ' + CUBE, version);
    assert.equal(p.parts.length, 1);
  }
  for (const w of words) rejects(`let ${w} = 1; ${CUBE}`, 'NAME');
});

test('work and depth budgets', () => {
  const nest = n => Array.from({length:n}, (_, i) => `if a${i}(true) { `).join('') + CUBE + ' }'.repeat(n);
  assert.equal(plan(nest(32)).parts.length, 1);
  rejects(nest(33), 'LIMIT');
  bad('not '.repeat(80) + 'true', 'LIMIT');
  bad('true' + ' and true'.repeat(80), 'LIMIT');
  bad('if(true,'.repeat(80) + '1' + ',1)'.repeat(80), 'LIMIT');
  // Doubling chains are charged through both if branches and both logic operands.
  const chain = step => 'fn f0(v)=v; ' + Array.from({length:20}, (_, i) => `fn f${i+1}(v)=${step(`f${i}(v)`)}; `).join('') + CUBE;
  rejects(chain(c => `if(v,${c},${c})`), 'LIMIT');
  rejects(chain(c => `${c} or ${c}`), 'LIMIT');
  // Only the chosen block is charged, and it is checked before expansion.
  const heavy = 'repeat r(i,256) { repeat s(j,256) { let z = i+j; } }';
  assert.equal(plan(`if a(false) { repeat r(i,256) { ${CUBE} } } if b(false) { repeat r(i,256) { ${CUBE} } } ${CUBE}`).parts.length, 1);
  rejects(`repeat o(k,256) { if a(true) { ${heavy.replace(/256/g, '64')} } } ${CUBE}`, 'LIMIT');
  rejects(`repeat r(i,256) { if a(true) { ${CUBE} } else { } } repeat t(i,256) { ${CUBE} } ${CUBE}`, 'LIMIT');
});

test('parameter editor: bool params and hole/material/edge changes', () => {
  const s = src('param lid = true; param n = 1; ' + CUBE + ' if a(lid) { part q = box(1mm,1mm,1mm) color #ffffff; }');
  for (const off of ['false', false]) {
    const r = patchParameters(s, {lid: off});
    assert.equal(r.source, s.replace('true', 'false'));
    assert.equal(affectedParts(compile(s), r.plan).removed, 1);
  }
  assert.equal(patchParameters(s, {lid: true}).source, s);
  assert.throws(() => patchParameters(s, {lid: '1'}), /true or false/);
  assert.throws(() => patchParameters(s, {n: 'true'}));
  assert.throws(() => patchParameters(s, {n: true}));
  for (const [clause, from, to] of [
    ['box(9mm,9mm,9mm) hole(r,0mm,0mm,8) color #ffffff', '1mm', '2mm'],
    ['box(9mm,9mm,9mm) chamfer(r) color #ffffff', '1mm', '2mm'],
    ['box(9mm,9mm,9mm) color #ffffff material(r/10mm,0)', '1mm', '2mm']]) {
    const text = src(`param r = ${from}; part p = ${clause};`);
    assert.equal(affectedParts(compile(text), patchParameters(text, {r: to}).plan).changed, 1, clause);
  }
});

// SHA-256 prefixes of the plans produced before dialect 0.5 existed.
const FROZEN = {
  "bloom.solid": "742bd2d28ac10d03",
  "factory-visual.solid": "730fd6326cb405ad",
  "flange-s1.solid": "af69f5c6136402b6",
  "locomotive-pro.solid": "6b7af2fc889c005e",
  "modular-kitchen.solid": "11887ce0c9f87d4b",
  "parking-100.solid": "fad3203e47e30332",
  "rotor.solid": "e6f9237dccfb3dc1",
  "titanic.solid": "cb96f29999cf936c"
};
test('example plans equal the frozen reference plans', async () => {
  const plan = text => createHash('sha256').update(JSON.stringify(compile(text))).digest('hex').slice(0, 16);
  for (const [name, expected] of Object.entries(FROZEN)) {
    const text = readFileSync(new URL('../examples/' + name, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
    // The hashes include source positions, so they are taken with the former header word.
    assert.equal(plan(text.replace(/^solidtext/, 'geo64')), expected, name);
  }
});

test('labels may reuse 0.5 function names; values and functions may not', () => {
  const text = 'solidtext 0.5; scene S { part floor = box(floor(2.5) * 1mm, 1mm, 1mm) color #ffffff; group round { part min = box(min(3mm, 4mm), 1mm, 1mm) color #ffffff; } }';
  assert.deepEqual(compile(text).parts.map(p => [p.id, p.args[0]]), [['S/floor', 2], ['S/round/min', 3]]);
  for (const bad of ['let floor = 1;', 'param min = 1;', 'fn round(x) = x;', 'repeat r(mod, 2) { part p = box(1mm,1mm,1mm) color #ffffff; }', 'part sphere = box(1mm,1mm,1mm) color #ffffff;'])
    assert.throws(() => compile('solidtext 0.5; scene S {' + bad + ' part q = box(1mm,1mm,1mm) color #ffffff; }'), {code: 'NAME'}, bad);
});
