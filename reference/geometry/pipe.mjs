// A round section swept along a polyline. Corners are circular bends, or plain
// mitres when the bend radius is 0. Self-crossing paths are not detected.
import { checkBudget, geometryError } from './mesh.mjs';

const sub = (a, b) => a.map((v, i) => v - b[i]);
const add = (a, b, k = 1) => a.map((v, i) => v + k * b[i]);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = v => { const l = Math.hypot(...v); return v.map(x => x / l); };
const round = v => Math.floor(v * 100) / 100;

function fail(message, hint) {
  const error = Object.assign(new Error(message), { code: 'G_RANGE' });
  throw hint ? Object.assign(error, { hint }) : error;
}

// Turn vector a by the rotation that takes unit vector from to unit vector to.
function carry(a, from, to) {
  const axis = cross(from, to), c = dot(from, to);
  return unit(add(add(a.map(v => v * c), cross(axis, a)), axis, dot(axis, a) / (1 + c)));
}

export function pipeMesh(outer, inner, bend, sides, points) {
  const legs = [], directions = [];
  for (let i = 1; i < points.length; i++) {
    const leg = sub(points[i], points[i - 1]), length = Math.hypot(...leg);
    if (!(length > 0)) fail('Path points ' + (i - 1) + ' and ' + i + ' coincide.');
    legs.push(length); directions.push(leg.map(v => v / length));
  }
  if (bend > 0 && bend <= outer) fail('The bend radius must be larger than the pipe radius.', 'Use a bend radius above ' + outer + 'mm, or 0 for a mitred corner.');
  // Length that each corner takes from both neighbouring legs.
  const angles = [], taken = [0];
  for (let i = 1; i < directions.length; i++) {
    const a = directions[i - 1], b = directions[i], angle = Math.atan2(Math.hypot(...cross(a, b)), dot(a, b));
    if (angle > Math.PI * 170 / 180) fail('The path turns back on itself at point ' + i + '.');
    angles.push(angle);
    taken.push(angle < 1e-9 ? 0 : (bend || outer) * Math.tan(angle / 2));
  }
  taken.push(0);
  legs.forEach((length, i) => {
    const needed = taken[i] + taken[i + 1];
    if (needed < length) return;
    const fits = bend ? round(bend * length / needed - 0.005) : 0;
    fail('The leg from point ' + i + ' to point ' + (i + 1) + ' is too short for its corners.',
      fits > outer ? 'A bend radius of at most ' + fits + 'mm fits here, or make the leg longer.' : 'Make this leg longer than ' + Math.ceil(needed) + 'mm.');
  });

  // Each section: center, two axes of the cross-section, and an optional shear
  // that puts a mitred ring into the bisecting plane.
  const first = directions[0], axis = first.map(Math.abs).indexOf(Math.min(...first.map(Math.abs)));
  let u = unit(add([0, 1, 2].map(i => Number(i === axis)), first, -first[axis]));
  const sections = [];
  const put = (center, direction, plane = null) => sections.push({ center, direction, u, plane });
  put(points[0], first);
  for (let i = 1; i < directions.length; i++) {
    const a = directions[i - 1], b = directions[i], angle = angles[i - 1];
    if (angle < 1e-9) continue;
    if (!bend) { put(points[i], a, unit(add(a, b))); u = carry(u, a, b); continue; }
    const side = unit(add(b, a, -dot(a, b))), start = add(points[i], a, -taken[i]), pivot = add(start, side, bend), base = u;
    const steps = Math.max(2, Math.ceil(sides * angle / (2 * Math.PI)));
    for (let k = 0; k <= steps; k++) {
      const t = angle * k / steps, s = Math.sin(t), c = Math.cos(t), direction = k === steps ? b : unit(add(a.map(v => v * c), side, s));
      u = k ? carry(base, a, direction) : base;
      put(add(add(pivot, side, -bend * c), a, bend * s), direction);
    }
  }
  put(points.at(-1), directions.at(-1));

  const rings = sections.length * (inner ? 2 : 1), vertices = rings * sides + (inner ? 0 : 2);
  checkBudget(vertices, 2 * rings * sides);
  const positions = [], indices = [];
  const ring = ({ center, direction, u: x, plane }, radius) => {
    const y = cross(x, direction);
    for (let i = 0; i < sides; i++) {
      const t = 2 * Math.PI * i / sides;
      let offset = add(x.map(v => v * radius * Math.cos(t)), y, radius * Math.sin(t));
      if (plane) offset = add(offset, direction, -dot(offset, plane) / dot(direction, plane));
      positions.push(add(center, offset));
    }
  };
  const band = (a, b) => { for (let i = 0; i < sides; i++) { const j = (i + 1) % sides; indices.push(a + i, b + i, b + j, a + i, b + j, a + j); } };
  for (const s of sections) ring(s, outer);
  if (inner) for (const s of [...sections].reverse()) ring(s, inner);
  for (let i = 1; i < rings; i++) band((i - 1) * sides, i * sides);
  if (inner) band((rings - 1) * sides, 0);
  else {
    const last = (rings - 1) * sides, a = rings * sides;
    positions.push([...points[0]], [...points.at(-1)]);
    for (let i = 0; i < sides; i++) { const j = (i + 1) % sides; indices.push(a, i, j, a + 1, last + j, last + i); }
  }
  return { positions, indices };
}

export function pipeArguments(args) {
  const [outer, inner, bend, sides, ...rest] = args;
  if (rest.length < 6 || rest.length > 120 || rest.length % 3) geometryError('G_ARGUMENT', 'A pipe path needs 2 to 40 points.');
  return [outer, inner, bend, sides, Array.from({ length: rest.length / 3 }, (_, i) => rest.slice(3 * i, 3 * i + 3))];
}

// Centre-line length and corner angles in degrees, without building a mesh.
export function pipeMeasures(args) {
  const [, , bend, , points] = pipeArguments(args), bends = [];
  let length = 0, before = null;
  for (let i = 1; i < points.length; i++) {
    const leg = sub(points[i], points[i - 1]), direction = unit(leg);
    length += Math.hypot(...leg);
    if (before) {
      const angle = Math.atan2(Math.hypot(...cross(before, direction)), dot(before, direction));
      if (angle >= 1e-9) { bends.push(angle * 180 / Math.PI); length += bend * (angle - 2 * Math.tan(angle / 2)); }
    }
    before = direction;
  }
  return { length, bends };
}
