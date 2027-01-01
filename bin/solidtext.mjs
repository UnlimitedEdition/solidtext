#!/usr/bin/env node
import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { check, renderPNG, toCSV, toGLB, toSTL } from '../lib/index.mjs';

const VIEWS = ['iso', 'front', 'side', 'top'];

const HELP = `Solidtext: a small declarative 3D language.

Usage:
  solidtext check <file> [--set name=value]... [--json]
  solidtext build <file> -o <out.glb|out.stl> [--set name=value]... [--time seconds] [--force]
  solidtext render <file> -o <out.png> [--set name=value]... [--size 900x600] [--view iso|front|side|top] [--force]
  solidtext parts <file> [-o <out.csv>] [--set name=value]... [--comma] [--force]
  solidtext help
  solidtext --version

Use "-" as <file> to read the source from standard input.

check   parts, triangles, bounds (mm), total volume and parameters. The volume is
        the sum over parts, so overlapping material is counted more than once.
build   GLB (metres) or binary STL (millimetres, world space, one file for the
        whole scene, Y up). Separate parts are not merged; union does that.
render  software preview of the scene as a PNG; no GPU needed.
        front looks along -Z, side looks along -X, top looks down.

parts   parts list with quantities, dimensions, pipe lengths and mass. Mass needs
        density() in the source. --comma writes decimal commas and semicolons.

Existing output files are replaced only with --force.
Write negative times as --time=-1.
Exit codes: 0 success, 1 error in the source or files, 2 usage error.`;

const COMMANDS = {
  check: ['set', 'json'],
  build: ['output', 'set', 'time', 'force'],
  parts: ['output', 'set', 'comma', 'force'],
  render: ['output', 'set', 'size', 'view', 'force']
};

class Usage extends Error {}
class Failure extends Error {}

function arguments_(argv) {
  try {
    return parseArgs({
      args: argv, allowPositionals: true,
      options: {
        output: { type: 'string', short: 'o' }, set: { type: 'string', multiple: true }, time: { type: 'string' },
        size: { type: 'string' }, view: { type: 'string' }, force: { type: 'boolean' }, json: { type: 'boolean' }, comma: { type: 'boolean' },
        help: { type: 'boolean', short: 'h' }, version: { type: 'boolean', short: 'v' }
      }
    });
  } catch (error) {
    throw new Usage(error.message);
  }
}

function readSource(file) {
  let bytes;
  try {
    bytes = readFileSync(file === '-' ? 0 : file);
  } catch (error) {
    throw new Failure('Cannot read ' + file + ' (' + error.code + ').');
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw new Failure('Source is not valid UTF-8: ' + file);
  }
}

const label = file => file === '-' ? '<stdin>' : file;
const located = (file, { line = 1, column = 1, code = 'ERROR', message, hint }) => label(file) + ':' + line + ':' + column + ' ' + code + ' ' + message + (hint ? '\n  Hint: ' + hint : '');
const fixed = n => String(Number(n.toFixed(3)));

function report(file, { json, set }) {
  const result = check(readSource(file), { params: overrides(set) });
  if (json) console.log(JSON.stringify({ file: label(file), ...result }));
  if (!result.ok) {
    console.error(located(file, result.errors[0]));
    return 1;
  }
  if (json) return 0;
  const { scene, parts, triangles, bounds, volume, parameters } = result.stats;
  console.log([
    'Scene: ' + scene,
    'Parts: ' + parts,
    'Triangles: ' + triangles,
    'Bounds (mm): min ' + bounds[0].map(fixed).join(' ') + ', max ' + bounds[1].map(fixed).join(' '),
    'Size (mm): ' + bounds[0].map((x, i) => fixed(bounds[1][i] - x)).join(' x '),
    'Volume (mm3, sum of parts): ' + fixed(volume),
    'Parameters: ' + (parameters.length ? '' : 'none'),
    ...parameters.map(p => '  ' + p.name + ' = ' + p.raw + ' (' + p.kind + ')')
  ].join('\n'));
  return 0;
}

function overrides(list = []) {
  return Object.fromEntries(list.map(item => {
    const at = item.indexOf('=');
    if (at < 1) throw new Usage('--set expects name=value.');
    return [item.slice(0, at), item.slice(at + 1)];
  }));
}

function produce(command, file, options) {
  const { output, force } = options;
  if (!output && command !== 'parts') throw new Usage(command + ' needs -o <output>.');
  const extension = /\.([a-z]+)$/i.exec(output)?.[1].toLowerCase();
  let make;
  if (command === 'parts') {
    if (output && extension !== 'csv') throw new Usage('parts writes .csv files.');
    make = source => toCSV(source, { params: overrides(options.set), decimalComma: options.comma });
  } else if (command === 'build') {
    if (extension !== 'glb' && extension !== 'stl') throw new Usage('build writes .glb or .stl files.');
    const time = options.time === undefined ? 0 : Number(options.time);
    if (options.time?.trim() === '' || !Number.isFinite(time) || Math.abs(time) > 1e9) throw new Usage('--time expects a number of seconds.');
    const settings = { time, params: overrides(options.set) };
    make = source => (extension === 'glb' ? toGLB : toSTL)(source, settings);
  } else {
    if (extension !== 'png') throw new Usage('render writes .png files.');
    const size = /^(\d+)x(\d+)$/.exec(options.size ?? '900x600');
    if (!size) throw new Usage('--size expects WIDTHxHEIGHT, for example 900x600.');
    const width = Number(size[1]), height = Number(size[2]), view = options.view ?? 'iso';
    if ([width, height].some(n => n < 16 || n > 4096) || width * height > 8e6) throw new Usage('Image size must be 16 to 4096 per side and at most 8 megapixels.');
    if (!VIEWS.includes(view)) throw new Usage('--view expects ' + VIEWS.join(', ') + '.');
    make = source => renderPNG(source, { width, height, view, params: overrides(options.set) });
  }
  const source = readSource(file);
  let bytes;
  try {
    bytes = make(source);
  } catch (error) {
    console.error(located(file, error));
    return 1;
  }
  if (!output) { process.stdout.write(bytes.slice(1)); return 0; }
  try {
    writeFileSync(output, bytes, { flag: force ? 'w' : 'wx' });
  } catch (error) {
    if (error.code === 'EEXIST') throw new Failure(output + ' already exists. Use --force to overwrite.');
    throw new Failure('Cannot write ' + output + ' (' + error.code + ').');
  }
  console.log('Wrote ' + output + ' (' + Buffer.byteLength(bytes) + ' bytes)');
  return 0;
}

function main(argv) {
  const { values, positionals } = arguments_(argv);
  const [command, file, ...extra] = positionals;
  if (values.version) {
    console.log(JSON.parse(readFileSync(new URL('../package.json', import.meta.url))).version);
    return 0;
  }
  if (values.help || command === 'help') {
    console.log(HELP);
    return 0;
  }
  if (!command) throw new Usage('Missing command.');
  if (!Object.hasOwn(COMMANDS, command)) throw new Usage('Unknown command ' + command + '.');
  if (file === undefined || extra.length) throw new Usage(command + ' expects exactly one source file.');
  const unused = Object.keys(values).find(name => !COMMANDS[command].includes(name));
  if (unused) throw new Usage('--' + unused + ' does not apply to ' + command + '.');
  return command === 'check' ? report(file, values) : produce(command, file, values);
}

try {
  process.exitCode = main(process.argv.slice(2));
} catch (error) {
  if (error instanceof Usage) {
    console.error('solidtext: ' + error.message + '\nRun "solidtext help" for usage.');
    process.exitCode = 2;
  } else {
    console.error('solidtext: ' + error.message);
    process.exitCode = 1;
  }
}
