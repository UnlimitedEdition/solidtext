import assert from 'node:assert/strict';
import { test } from 'node:test';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { check } from '../lib/index.mjs';
import { USAGE } from '../reference/compiler/hints.mjs';

const read = name => readFileSync(new URL('../' + name, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const programs = text => [...text.matchAll(/```solidtext\n([\s\S]*?)```/g)].map(m => m[1]);

test('every complete program in the documentation compiles', () => {
  for (const [name, count] of [['README.md', 1], ['docs/guide.md', 6], ['docs/uputstvo.md', 6], ['docs/language.md', 1]]) {
    const list = programs(read(name));
    assert.equal(list.length, count, name);
    for (const source of list) { const r = check(source); assert.ok(r.ok, name + ': ' + JSON.stringify(r.errors)); }
  }
  assert.deepEqual(programs(read('docs/guide.md')), programs(read('docs/uputstvo.md')));
});

test('language page: every Wrong line fails, every Fix and sample works, every clause is covered', () => {
  const text = read('docs/language.md');
  const wrap = s => `solidtext 0.8; scene Z { ${s} ${/part|instance/.test(s) ? '' : 'part zz = box(1mm,1mm,1mm) color #ffffff;'} }`;
  const pairs = [...text.matchAll(/Wrong: `([^`]+)`.*?Fix: `([^`]+)`/g)];
  assert.equal(pairs.length, 10);
  for (const [, wrong, fix] of pairs) { assert.equal(check(wrap(wrong)).ok, false, wrong); assert.ok(check(wrap(fix)).ok, fix); }
  const samples = [...text.replace(/Wrong: `[^`]+`/g, '').matchAll(/`((?:part|group) \w+ [^`]*;[^`]*)`/g)].map(m => m[1]).filter(s => !s.includes('NAME'));
  assert.ok(samples.length >= 5, String(samples.length)); // guards against a broken pattern
  for (const s of samples) { const r = check(wrap(s)); assert.ok(r.ok, s + JSON.stringify(r.errors)); }
  for (const name of Object.keys(USAGE)) assert.ok(text.includes(name), name);
});

test('documentation links point to existing files and llms.txt stays short', () => {
  const pages = ['README.md', 'AGENTS.md', 'CONTRIBUTING.md', 'docs/guide.md', 'docs/uputstvo.md', 'docs/language.md', 'docs/cli.md', 'docs/api.md', 'docs/errors.md', 'docs/examples.md', 'docs/architecture.md', 'docs/agent-review.md', 'bench/README.md', ...readdirSync(new URL('../docs/learn/', import.meta.url)).map(f => 'docs/learn/' + f)];
  for (const page of pages) for (const [, link] of read(page).matchAll(/\]\(([^)#]+)[^)]*\)/g)) {
    if (!/^https?:/.test(link)) assert.ok(existsSync(new URL(link, new URL('../' + page, import.meta.url))), page + ': ' + link);
  }
  const index = read('llms.txt'), raw = 'https://raw.githubusercontent.com/UnlimitedEdition/solidtext/main/';
  const links = [...index.matchAll(/\]\(([^)]+)\)/g)].map(m => m[1]);
  assert.ok(links.length > 8 && index.split('\n').length < 80);
  for (const link of links) { assert.ok(link.startsWith(raw), link); assert.ok(read(link.slice(raw.length)).length > 0); }
});

test('every error code is explained, and every example is a valid program', () => {
  const text = read('docs/errors.md');
  const used = ['compiler', 'scene', 'params', 'perforated', 'solid'].flatMap(f => [...read(`rust/src/${f}.rs`).matchAll(/"([A-Z]{4,9})"/g)].map(m => m[1]));
  assert.ok(used.length > 50);
  for (const code of new Set(used)) assert.ok(text.includes('`' + code + '`'), code);
  for (const folder of ['docs/examples/', 'examples/']) for (const name of readdirSync(new URL('../' + folder, import.meta.url))) {
    const r = check(read(folder + name)); assert.ok(r.ok, name + JSON.stringify(r.errors));
  }
});

test('programs with the former name of the language still work', () => {
  const body = ' 0.6; scene S { part p = box(1mm,1mm,1mm) color #ffffff; }';
  assert.deepEqual(check('geo64' + body), check('solidtext' + body));
  assert.equal(check('Solidtext' + body).ok, false);
});

test('every program in the lessons works', () => {
  const files = readdirSync(new URL('../docs/learn/', import.meta.url));
  assert.equal(files.length, 10);
  for (const file of files) {
    const list = programs(read('docs/learn/' + file)); assert.ok(list.length > 0, file);
    for (const source of list) { const r = check(source); assert.ok(r.ok, file + ': ' + JSON.stringify(r.errors)); }
  }
});
