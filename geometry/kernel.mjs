import { checkBudget, coordinateLimit, geometryError, inspectMesh } from './mesh.mjs';
import { triangulateProfile } from './profile.mjs';
import { pipeArguments, pipeMesh } from './pipe.mjs';
import { holeLimits, perforatedPrism } from './perforated.mjs';
import { quarter, roundedBox } from './rounded.mjs';

function checkArguments(args, min, max = min) {
  if (!Array.isArray(args) || args.length < min || args.length > max || (args.length - min) % 2) {
    geometryError('G_ARGUMENT', 'Unexpected geometry argument count.');
  }
  for (let i = 0; i < args.length; i++) {
    if (!Number.isFinite(args[i])) geometryError('G_ARGUMENT', 'Geometry arguments must be finite numbers.');
  }
}

function count(n, min, max, label) {
  if (!Number.isInteger(n) || n < min || n > max) {
    geometryError('G_RANGE', label + ' must be an integer from ' + min + ' to ' + max + '.');
  }
}

function length(value, label, maximum = coordinateLimit * 2) {
  if (value <= 0 || value > maximum) {
    geometryError('G_RANGE', label + ' must be positive and at most ' + maximum + ' mm.');
  }
}

function quad(indices, a, b, c, d, alternate = false) {
  if (alternate) indices.push(a, b, d, b, c, d);
  else indices.push(a, b, c, a, c, d);
}

function extrusion(height, points) {
  const n = points.length;
  checkBudget(2 * n, 4 * n - 4);
  const { loop, triangles } = triangulateProfile(points);
  const positions = [];
  const indices = [];
  for (const y of [-height / 2, height / 2]) {
    for (const [x, z] of points) positions.push([x, y, z]);
  }
  // Counterclockwise in the X,Z plane points down the Y axis.
  for (const [a, b, c] of triangles) indices.push(a, b, c, c + n, b + n, a + n);
  for (let i = 0; i < n; i++) {
    const a = loop[i], b = loop[(i + 1) % n];
    quad(indices, a, a + n, b + n, b);
  }
  return { positions, indices };
}

function box(args) {
  checkArguments(args, 3);
  const [width, height, depth] = args;
  length(width, 'Width');
  length(height, 'Height');
  length(depth, 'Depth');
  const x = width / 2, z = depth / 2;
  return extrusion(height, [[-x, -z], [x, -z], [x, z], [-x, z]]);
}

function extrude(args) {
  checkArguments(args, 7, 257);
  length(args[0], 'Height');
  const points = [];
  for (let i = 1; i < args.length; i += 2) {
    if (Math.abs(args[i]) > coordinateLimit || Math.abs(args[i + 1]) > coordinateLimit) {
      geometryError('G_RANGE', 'The X,Z profile must be within ±100000 mm.');
    }
    points.push([args[i], args[i + 1]]);
  }
  return extrusion(args[0], points);
}

function ring(positions, sides, radius, y, rotation) {
  for (let i = 0; i < sides; i++) {
    // Rings advance in X,Z. Positive Y rotation takes +X toward -Z.
    const degrees = (360 * i / sides - rotation) % 360;
    switch (degrees) {
      case 0: positions.push([radius, y, 0]); break;
      case 90: case -270: positions.push([0, y, radius]); break;
      case 180: case -180: positions.push([-radius, y, 0]); break;
      case 270: case -90: positions.push([0, y, -radius]); break;
      default: {
        const angle = degrees * Math.PI / 180;
        positions.push([radius * Math.cos(angle), y, radius * Math.sin(angle)]);
      }
    }
  }
}

function band(indices, sides, start, end, alternate) {
  for (let i = 0; i < sides; i++) {
    const j = (i + 1) % sides;
    quad(indices, start + i, end + i, end + j, start + j, alternate);
  }
}

function sweptRings(sides, sections, hollow = false) {
  const vertices = sides * sections.length;
  checkBudget(vertices + (hollow ? 0 : 2), 2 * vertices);
  if (!hollow) {
    for (let i = 1; i < sections.length; i++) {
      if (Math.fround(sections[i][1]) <= Math.fround(sections[i - 1][1])) {
        geometryError('G_PRECISION', 'Ring heights must remain distinct at binary32 precision.');
      }
    }
  }
  const positions = [];
  const indices = [];
  let priorRotation = 0;
  for (const [radius, y, rotation] of sections) {
    const offset = positions.length;
    ring(positions, sides, radius, y, rotation);
    // Take the shorter angular diagonal on a twisted band.
    if (offset) band(indices, sides, offset - sides, offset, rotation < priorRotation);
    priorRotation = rotation;
  }
  const last = vertices - sides;
  if (hollow) {
    band(indices, sides, last, 0, false);
  } else {
    positions.push([0, sections[0][1], 0], [0, sections[sections.length - 1][1], 0]);
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides;
      indices.push(vertices, i, j, vertices + 1, last + j, last + i);
    }
  }
  return { positions, indices };
}

function cylinder(args) {
  checkArguments(args, 3);
  const [radius, height, sides] = args;
  count(sides, 3, 256, 'Segments');
  length(radius, 'Radius', coordinateLimit);
  length(height, 'Height');
  return sweptRings(sides, [[radius, -height / 2, 0], [radius, height / 2, 0]]);
}

function tube(args) {
  checkArguments(args, 4);
  const [outer, inner, height, sides] = args;
  count(sides, 3, 256, 'Segments');
  length(outer, 'Outer radius', coordinateLimit);
  length(inner, 'Inner radius', coordinateLimit);
  if (inner >= outer) geometryError('G_RANGE', 'Inner radius must be smaller than outer radius.');
  length(height, 'Height');
  const y = height / 2;
  return sweptRings(sides, [[outer, -y, 0], [outer, y, 0], [inner, y, 0], [inner, -y, 0]], true);
}

function lathe(args) {
  checkArguments(args, 5, 129);
  const sides = args[0];
  count(sides, 3, 256, 'Segments');
  const sections = [];
  for (let i = 1; i < args.length; i += 2) {
    const radius = args[i], y = args[i + 1];
    length(radius, 'Radius', coordinateLimit);
    if (Math.abs(y) > coordinateLimit || (i > 1 && y <= args[i - 1])) {
      geometryError('G_RANGE', 'Lathe Y positions must increase strictly within ±100000 mm.');
    }
    sections.push([radius, y, 0]);
  }
  return sweptRings(sides, sections);
}

function loft(args) {
  checkArguments(args, 6);
  const [sides, height, bottom, top, twist, layers] = args;
  count(sides, 3, 256, 'Sides');
  count(layers, 1, 128, 'Layers');
  length(height, 'Height');
  length(bottom, 'Bottom radius', coordinateLimit);
  length(top, 'Top radius', coordinateLimit);
  if (Math.abs(twist) / layers >= 180 / sides) {
    geometryError('G_RANGE', 'Loft requires |twist| / layers < 180 degrees / sides.');
  }
  const sections = [];
  for (let i = 0; i <= layers; i++) {
    const t = i / layers;
    // Anchor at the nearer endpoint, including when both radii are at the limit.
    const radius = t < 0.5 ? bottom + t * (top - bottom) : top + (1 - t) * (bottom - top);
    sections.push([radius, (t - 0.5) * height, t * twist]);
  }
  return sweptRings(sides, sections);
}

function sphere(args) {
  checkArguments(args, 2);
  const [radius, sides] = args;
  count(sides, 8, 128, 'Segments');
  if (sides % 2) geometryError('G_RANGE', 'Sphere segments must be even.');
  length(radius, 'Radius', coordinateLimit);
  const bands = sides / 2;
  const vertices = sides * (bands - 1) + 2;
  checkBudget(vertices, 2 * vertices - 4);
  const meridian = [];
  ring(meridian, sides, radius, 0, 0);
  const positions = [];
  const indices = [];
  for (let i = 1; i < bands; i++) {
    // Mirror the southern latitudes so both hemispheres match exactly.
    const [cos, , sin] = meridian[Math.min(i, bands - i)];
    const offset = positions.length;
    ring(positions, sides, sin, 2 * i === bands ? 0 : 2 * i < bands ? -cos : cos, 0);
    if (offset) band(indices, sides, offset - sides, offset);
  }
  const south = positions.length, north = south + 1, last = south - sides;
  positions.push([0, -radius, 0], [0, radius, 0]);
  for (let i = 0; i < sides; i++) {
    const j = (i + 1) % sides;
    indices.push(south, i, j, north, last + j, last + i);
  }
  return { positions, indices };
}

function cone(args) {
  checkArguments(args, 4);
  const [bottom, top, height, sides] = args;
  count(sides, 3, 256, 'Segments');
  for (const radius of [bottom, top]) {
    if (radius < 0 || radius > coordinateLimit) {
      geometryError('G_RANGE', 'Cone radii must be from 0 to ' + coordinateLimit + ' mm.');
    }
  }
  if (bottom === 0 && top === 0) geometryError('G_RANGE', 'At least one cone radius must be positive.');
  length(height, 'Height');
  const y = height / 2;
  if (bottom > 0 && top > 0) return sweptRings(sides, [[bottom, -y, 0], [top, y, 0]]);
  checkBudget(sides + 2, 2 * sides);
  const pointed = top === 0;
  const positions = [];
  const indices = [];
  ring(positions, sides, pointed ? bottom : top, pointed ? -y : y, 0);
  const center = sides, apex = sides + 1;
  positions.push([0, pointed ? -y : y, 0], [0, pointed ? y : -y, 0]);
  for (let i = 0; i < sides; i++) {
    const j = (i + 1) % sides;
    if (pointed) indices.push(center, i, j, i, apex, j);
    else indices.push(center, j, i, apex, i, j);
  }
  return { positions, indices };
}

function pipe(args) {
  if (!Array.isArray(args) || !args.every(Number.isFinite)) geometryError('G_ARGUMENT', 'Geometry arguments must be finite numbers.');
  const [outer, inner, bend, sides, points] = pipeArguments(args);
  count(sides, 3, 128, 'Segments');
  length(outer, 'Outer radius', coordinateLimit);
  if (inner < 0 || inner >= outer) geometryError('G_RANGE', 'Inner radius must be 0 for a solid bar, or smaller than the outer radius.');
  if (bend < 0 || bend > coordinateLimit) geometryError('G_RANGE', 'Bend radius must be 0 or positive.');
  return pipeMesh(outer, inner, bend, sides, points);
}

function construct(op, args) {
  switch (op) {
    case 'pipe': return pipe(args);
    case 'box': return box(args);
    case 'cylinder': return cylinder(args);
    case 'tube': return tube(args);
    case 'extrude': return extrude(args);
    case 'lathe': return lathe(args);
    case 'loft': return loft(args);
    case 'sphere': return sphere(args);
    case 'cone': return cone(args);
    default: geometryError('G_ARGUMENT', 'Unknown kernel operation.');
  }
}

export function validateMesh(mesh) {
  return inspectMesh(mesh);
}

function circle(sides, radius, x = 0, z = 0) {
  const points = [];
  ring(points, sides, radius, 0, 0);
  return points.map(([px, , pz]) => [x + px, z + pz]);
}

// Validate the solid by its own rules first, then take its outline in X,Z.
function outline(op, args) {
  switch (op) {
    case 'box': { box(args); const x = args[0] / 2, z = args[2] / 2; return [args[1], [[-x, -z], [x, -z], [x, z], [-x, z]]]; }
    case 'cylinder': cylinder(args); return [args[1], circle(args[2], args[0])];
    case 'extrude': extrude(args); return [args[0], Array.from({ length: (args.length - 1) / 2 }, (_, i) => [args[2 * i + 1], args[2 * i + 2]])];
    default: geometryError('G_ARGUMENT', 'This operation does not support holes.');
  }
}

function perforate(op, args, holes) {
  if (!Array.isArray(holes) || holes.length < 1 || holes.length > holeLimits.holes) {
    geometryError('G_ARGUMENT', 'Expected 1 to ' + holeLimits.holes + ' holes.');
  }
  let points = 0;
  for (const hole of holes) {
    checkArguments(hole, 4);
    const [radius, x, z, sides] = hole;
    length(radius, 'Hole radius', coordinateLimit);
    if (Math.abs(x) > coordinateLimit || Math.abs(z) > coordinateLimit) geometryError('G_RANGE', 'Hole centers must be within ±100000 mm.');
    count(sides, 3, 256, 'Hole segments');
    if ((points += sides) > holeLimits.points) geometryError('G_LIMIT', 'A perforated profile may contain at most ' + holeLimits.points + ' points.');
  }
  const [height, outer] = outline(op, args);
  try {
    return perforatedPrism(height, outer, holes.map(([radius, x, z, sides]) => circle(sides, radius, x, z)));
  } catch (error) {
    if (error.code === 'G_PROFILE') Object.assign(error, holeAdvice(outer, holes));
    throw error;
  }
}

// Largest radius that keeps the first offending hole clear of the outline and
// of every other hole, measured on the ideal circles and rounded down.
function holeAdvice(outer, holes) {
  const toEdge = (x, z) => outer.reduce((least, [ax, az], i) => {
    const [bx, bz] = outer[(i + 1) % outer.length], ux = bx - ax, uz = bz - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * ux + (z - az) * uz) / (ux * ux + uz * uz)));
    return Math.min(least, Math.hypot(x - ax - t * ux, z - az - t * uz));
  }, Infinity);
  const inside = (x, z) => outer.reduce((odd, [ax, az], i) => {
    const [bx, bz] = outer[(i + 1) % outer.length];
    return (az > z) !== (bz > z) && x < ax + (z - az) * (bx - ax) / (bz - az) ? !odd : odd;
  }, false);
  for (let i = 0; i < holes.length; i++) {
    const [radius, x, z] = holes[i];
    if (!inside(x, z)) return { hint: 'Move the center of hole ' + i + ' inside the outline.', fit: { hole: i, radius: 0 } };
    const room = Math.min(toEdge(x, z), ...holes.filter((_, j) => j !== i).map(h => Math.hypot(h[1] - x, h[2] - z) - h[0]));
    if (radius < room) continue;
    const largest = Math.floor((room - 0.005) * 100) / 100;
    return largest > 0
      ? { hint: 'Hole ' + i + ' fits with a radius of at most ' + largest + 'mm, or move it away.', fit: { hole: i, radius: largest } }
      : { hint: 'Hole ' + i + ' has no room here. Move it away from the edge or the other hole.', fit: { hole: i, radius: 0 } };
  }
  return {};
}

function treatEdges(op, args, edge) {
  if (op !== 'box' && op !== 'cylinder') geometryError('G_ARGUMENT', 'This operation does not support edge treatment.');
  if (!Array.isArray(edge) || edge.length !== 2) geometryError('G_ARGUMENT', 'An edge needs a size and a step count.');
  checkArguments(edge, 2);
  // Validate the sharp solid by its own rules first.
  construct(op, args);
  const [size, steps] = edge;
  count(steps, 1, 16, 'Edge steps');
  if (size <= 0) geometryError('G_RANGE', 'Edge size must be positive.');
  if (op === 'box') {
    if (args.some(dimension => 2 * size >= dimension)) {
      geometryError('G_RANGE', 'Twice the edge size must be smaller than width, height and depth.');
    }
    return roundedBox(args, size, steps);
  }
  const [radius, height, sides] = args;
  if (2 * size >= height || size >= radius) {
    geometryError('G_RANGE', 'Edge size must be smaller than the radius and half the height.');
  }
  // Insets are measured from the outer surface, so the outer dimensions stay exact.
  const arc = quarter(steps), y = height / 2;
  const bottom = arc.map((sin, t) => [radius - size * (1 - sin), -y + size * (1 - arc[steps - t]), 0]);
  const top = arc.map((sin, t) => [radius - size * (1 - arc[steps - t]), y - size * (1 - sin), 0]);
  return sweptRings(sides, [...bottom, ...top]);
}

export function createValidatedMesh(op, args, holes = null, edge = null) {
  if (holes && edge) geometryError('G_ARGUMENT', 'Holes and an edge treatment cannot be combined.');
  const mesh = edge ? treatEdges(op, args, edge) : holes ? perforate(op, args, holes) : construct(op, args);
  return { mesh, stats: validateMesh(mesh) };
}

export function makeMesh(op, args, holes = null, edge = null) {
  return createValidatedMesh(op, args, holes, edge).mesh;
}
