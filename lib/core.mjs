// Talks to the Rust core, which is compiled to WebAssembly in solidtext.wasm.
// Works in Node and in browsers. Lengths are millimetres, Y is up.
let program = null, core = null;

// Accepts the bytes of solidtext.wasm or a compiled module.
export function load(wasm) {
  program = wasm instanceof WebAssembly.Module ? wasm : new WebAssembly.Module(wasm);
  core = new WebAssembly.Instance(program).exports;
}

function call(operation, source, { params, time = 0, width = '', height = '', view = '' } = {}) {
  if (typeof source !== 'string' || !source.isWellFormed()) throw Object.assign(new SyntaxError('Expected a source string.'), { code: 'SOURCE', line: 1, column: 1 });
  if (!Number.isFinite(time)) throw Object.assign(new Error('Time outside the supported range.'), { code: 'K3_PLAN', line: 1, column: 1 });
  const changes = Object.entries(params ?? {}), fields = [operation, time, width, height, view, changes.length, ...changes.flat()].map(String);
  if (fields.some(f => f.includes('\0'))) throw Object.assign(new Error('Unexpected zero character.'), { code: 'PARAM', line: 1, column: 1 });
  const request = new TextEncoder().encode(fields.join('\0') + '\0' + source);
  let reply;
  try {
    // Reserving can move the memory, so its buffer is read afterwards.
    const to = core.reserve(request.length);
    new Uint8Array(core.memory.buffer, to, request.length).set(request);
    const from = core.call();
    reply = new Uint8Array(core.memory.buffer, from, core.reply_length()).slice();
  } catch (error) {
    core = new WebAssembly.Instance(program).exports; // start clean after a failure inside the core
    throw Object.assign(new Error('Internal error: ' + error.message), { code: 'INTERNAL', line: 1, column: 1 });
  }
  const body = reply.subarray(1);
  if (reply[0] === 0) return body;
  const { message, ...place } = JSON.parse(new TextDecoder().decode(body));
  throw Object.assign(new SyntaxError(message), place);
}
const text = (...args) => new TextDecoder('utf-8', { ignoreBOM: true }).decode(call(...args));

// The checked plan, before geometry.
export const compile = (source, { params } = {}) => JSON.parse(text('plan', source, { params }));
// The source with new parameter values, changed nowhere else.
export const patch = (source, params) => text('patch', source, { params });
// Scene, part and triangle counts, bounds, volume and parameters.
export const stats = (source, { params } = {}) => JSON.parse(text('check', source, { params }));
export const toGLB = (source, { params, time } = {}) => call('glb', source, { params, time });
export const toSTL = (source, { params, time } = {}) => call('stl', source, { params, time });
export const toPNG = (source, { params, time, width = 900, height = 600, view = 'iso' } = {}) => call('png', source, { params, time, width, height, view });
export const toCSV = (source, { params, decimalComma = false } = {}) => text('csv', source, { params, view: decimalComma ? 'comma' : '' });

export function toParts(source, { params } = {}) {
  const rows = JSON.parse(text('parts', source, { params })), sum = f => rows.reduce((n, r) => n + f(r), 0);
  return {
    rows, parts: sum(r => r.quantity), mass: sum(r => (r.mass ?? 0) * r.quantity),
    unweighed: sum(r => r.mass === null ? r.quantity : 0), pipe: sum(r => (r.length ?? 0) * r.quantity)
  };
}

export function check(source, { params } = {}) {
  try {
    return { ok: true, errors: [], stats: stats(source, { params }) };
  } catch ({ code = 'ERROR', line = 1, column = 1, message, hint }) {
    return { ok: false, errors: [{ code, line, column, message, ...(hint ? { hint } : {}) }], stats: null };
  }
}

// The plan with a mesh for every part. Equal shapes share one frozen mesh, also
// with the previous scene, so a viewer can keep what is already on the graphics card.
const shapes = new WeakMap();
export function build(source, { params, previous } = {}) {
  const data = call('scene', source, { params }).slice(), length = Number(new DataView(data.buffer).getBigUint64(0, true));
  const head = JSON.parse(new TextDecoder().decode(data.subarray(8, 8 + length))), old = shapes.get(previous), known = new Map();
  let at = 8 + length;
  const made = head.shapes.map((shape, i) => {
    const { op, args, holes, crossHoles, solids, edge } = head.plan.parts[head.shapeOf.indexOf(i)], key = JSON.stringify([op, args, holes, crossHoles, solids, edge]);
    const points = new Float64Array(data.buffer, at, shape.vertices * 3), indices = new Uint32Array(data.buffer, at + points.byteLength, shape.indices);
    at += Math.ceil((points.byteLength + indices.byteLength) / 8) * 8;
    const value = old?.get(key) ?? {
      mesh: Object.freeze({ positions: Array.from({ length: shape.vertices }, (_, k) => [points[3 * k], points[3 * k + 1], points[3 * k + 2]]), indices: Array.from(indices) }),
      stats: { bounds: shape.bounds, volume: shape.volume }
    };
    known.set(key, value); return value;
  });
  const { triangles, bounds } = head.stats, { params: declared, ...plan } = head.plan;
  const scene = { ...plan, params: declared, triangles, bounds, parts: plan.parts.map((part, i) => ({ ...part, ...made[head.shapeOf[i]] })) };
  scene.animated = scene.parts.some(p => p.transforms.some(t => t.spin.some(v => v !== 0)));
  shapes.set(scene, known);
  return scene;
}
