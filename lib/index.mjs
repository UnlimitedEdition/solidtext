// Public API of Solidtext outside the browser. Lengths are millimetres, Y is up.
import { partsCSV, partsList } from './bom.mjs';
import { compile as compilePlan } from '../compiler/compiler.mjs';
import { build as buildPlan } from '../runtime/scene.mjs';
import { exportGLB } from '../interchange/glb.mjs';
import { patchParameters } from '../interchange/parameter-editor.mjs';
import { encodeSTL } from './stl.mjs';
import { encodePNG } from './render-png.mjs';

const UNITS = { length: /^[-+]?\d+(\.\d+)?(mm|cm|m)$/, angle: /^[-+]?\d+(\.\d+)?(deg|rad)$/, scalar: /^[-+]?\d+(\.\d+)?$/ };
const FORMS = { length: 'a number with mm, cm or m', angle: 'a number with deg or rad', scalar: 'a number without a unit' };

function paramError(message, at = { line: 1, column: 1 }) {
  return Object.assign(new Error(message), { code: 'PARAM', line: at.line, column: at.column });
}

// Values are literal strings such as "5.2m"; plain numbers are accepted for scalars.
export function compile(source, { params } = {}) {
  const plan = compilePlan(source);
  const entries = Object.entries(params ?? {});
  if (!entries.length) return plan;
  const declared = new Map(plan.params.map(p => [p.name, p]));
  const changes = entries.map(([name, given]) => {
    const param = declared.get(name);
    if (!param) throw paramError('Unknown parameter ' + name + '. Declared: ' + ([...declared.keys()].join(', ') || 'none') + '.');
    const value = typeof given === 'number' && param.kind === 'scalar' ? String(given) : given;
    const before = source.slice(0, param.start).split(/\r\n?|\n/);
    const at = { line: before.length, column: before.at(-1).length + 1 };
    if (typeof value !== 'string' || value.length > 80 || (UNITS[param.kind] && !UNITS[param.kind].test(value))) {
      throw paramError('Parameter ' + name + ' needs ' + (FORMS[param.kind] ?? 'a ' + param.kind + ' literal') + '.', at);
    }
    return [name, value, at];
  });
  try {
    return patchParameters(source, Object.fromEntries(changes)).plan;
  } catch (error) {
    // Compiler errors carry a position. The editor's own errors do not.
    if (error.line) throw error;
    throw paramError('Cannot override ' + changes.map(c => c[0]).join(', ') + '; edit the source instead.', changes[0][2]);
  }
}

export function build(source, options) {
  return buildPlan(compile(source, options));
}

export function toGLB(source, { time = 0, params } = {}) {
  return exportGLB(build(source, { params }), time, null, { normals: true });
}

// One binary STL for the whole scene. Overlapping parts are not merged.
export function toSTL(source, { time = 0, params } = {}) {
  return encodeSTL(build(source, { params }), time);
}

// options: time, params, width, height, view ("iso", "front", "side" or "top").
export function renderPNG(source, { params, ...options } = {}) {
  return encodePNG(build(source, { params }), options);
}

export function toParts(source, { params } = {}) {
  return partsList(build(source, { params }));
}

export { partsCSV };

export function statsOf(snapshot, params = []) {
  return {
    scene: snapshot.scene,
    parts: snapshot.parts.length,
    triangles: snapshot.triangles,
    bounds: snapshot.bounds.map(row => [...row]),
    // Sum over parts, so overlapping material is counted more than once.
    volume: snapshot.parts.reduce((sum, part) => sum + part.stats.volume, 0),
    parameters: params.map(({ name, kind, value, raw }) => ({ name, kind, value, raw }))
  };
}

export function check(source, { params } = {}) {
  try {
    const plan = compile(source, { params });
    return { ok: true, errors: [], stats: statsOf(buildPlan(plan), plan.params) };
  } catch (error) {
    const { code = 'ERROR', line = 1, column = 1, message, hint } = error;
    return { ok: false, errors: [{ code, line, column, message, ...(hint ? { hint } : {}) }], stats: null };
  }
}
