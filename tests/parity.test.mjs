// The Rust core against the older JavaScript version in reference/, which was
// written separately: same plans, same errors, same files.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import * as rust from '../lib/index.mjs';
import { compile } from '../reference/compiler/compiler.mjs';
import * as js from '../reference/lib/index.mjs';

const read = name => readFileSync(new URL('../' + name, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const list = (folder, end) => readdirSync(new URL('../' + folder, import.meta.url)).filter(f => f.endsWith(end)).map(f => folder + f);
const programs = [
  ...['examples/', 'docs/examples/', 'bench/reference/', 'bench/wrong/', 'bench/hard/reference/', 'bench/hard/answers/'].flatMap(f => list(f, '.solid')).map(read),
  ...['docs/learn/', 'docs/'].flatMap(f => list(f, '.md')).flatMap(f => [...read(f).matchAll(/```solidtext\n([\s\S]*?)```/g)].map(m => m[1])),
  ...list('tests/', '.mjs').flatMap(f => [...read(f).matchAll(/['"`]((?:solidtext|geo64) 0\.\d;[^'`"]*)['"`]/g)].map(m => m[1]))
].filter(source => !/^\s*(?:\/\/.*\s*)*(?:solidtext|geo64) 0\.[78];/.test(source)); // 0.7 and later exist only in the Rust core
// The list of dialects grew, and with 0.7 there is a better answer to "union".
const today = answer => JSON.parse(JSON.stringify(answer).replaceAll('0.4, 0.5 or 0.6.', '0.4, 0.5, 0.6, 0.7 or 0.8.'));
const attempt = f => { try { return { value: f() }; } catch ({ code, line, column, message, hint, fit }) { return { error: JSON.stringify([code, line, column, message, hint, fit]) }; } };

// Equal structure and text; numbers may differ in the last digits, where two
// math libraries round differently.
function same(a, b, path = '') {
  if (typeof a === 'number' && typeof b === 'number') { assert.ok(Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a)), `${path}: ${a} and ${b}`); return; }
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    assert.deepEqual(Object.keys(a), Object.keys(b), path);
    for (const k of Object.keys(a)) same(a[k], b[k], path + '/' + k);
    return;
  }
  assert.equal(a ?? null, b ?? null, path);
}
const header = glb => JSON.parse(new TextDecoder().decode(glb.subarray(20, 20 + new DataView(glb.buffer, glb.byteOffset).getUint32(12, true))));

test('every program gives the same plan, report, parts list and files', () => {
  assert.ok(programs.length > 130, String(programs.length));
  for (const source of programs) {
    const a = attempt(() => compile(source)), b = attempt(() => rust.compile(source));
    assert.equal(b.error, a.error && today(a.error), source);
    if (a.error) continue;
    same(a.value, b.value);
    const report = js.check(source);
    same(today(report), rust.check(source));
    if (!report.ok) continue;
    same(header(js.toGLB(source)), header(rust.toGLB(source)));
    assert.equal(js.toSTL(source).length, rust.toSTL(source).length);
    assert.equal(js.partsCSV(js.toParts(source)), rust.toCSV(source));
    same(js.toParts(source), rust.toParts(source));
  }
});

test('damaged programs give the same answer', () => {
  let seed = Number(process.env.SEED ?? 5);
  const random = n => { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; return (seed >> 8) % n; };
  const words = '0 1 -1 1.5 9 256 257 1e5 0mm 2mm 999999m 90deg ( ) , ; { } = == < ! + - * / color at rotate spin hole holes repeat if else true not and or param let fn part group box sphere pipe tube component instance material glow density pi i mod floor sin #ffffff #fff 0.2 0.4 0.6 ž'.split(' ');
  const short = programs.filter(s => s.length < 5000);
  let valid = 0;
  for (let n = 0; n < Number(process.env.ROUNDS ?? 4000); n++) {
    const tokens = short[random(short.length)].match(/\s+|\/\/[^\n]*|\w+(?:\.\d+\w*)?|[<>=!]=|[^\s\w]/g);
    for (let left = 1 + random(2); left--;) {
      const i = random(tokens.length), j = random(tokens.length), kind = random(6);
      if (kind === 0) tokens.splice(i, 1);
      else if (kind === 1) tokens[i] = ' ' + words[random(words.length)] + ' ';
      else if (kind === 2) [tokens[i], tokens[j]] = [tokens[j], tokens[i]];
      else { // change a number: this reaches the geometry
        const at = tokens.findIndex((t, k) => k >= i && /^\d/.test(t));
        if (at > 2) tokens[at] = tokens[at].replace(/\d+/, () => String(random(400)));
      }
    }
    const source = tokens.join(''), a = today(js.check(source)), b = rust.check(source);
    if (a.ok) valid++;
    assert.deepEqual(b.errors, a.errors, source);
    same(a, b);
  }
  assert.ok(valid > 500, String(valid));
});
