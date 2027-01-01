// Repair suggestions. A hint never changes what is accepted; it only explains.
export const USAGE = Object.freeze({
  box: "box(width, height, depth)", cylinder: "cylinder(radius, height, segments)",
  tube: "tube(outerRadius, innerRadius, height, segments)",
  extrude: "extrude(height, x1, z1, x2, z2, x3, z3, ...)",
  lathe: "lathe(segments, radius1, y1, radius2, y2, ...)",
  loft: "loft(segments, height, bottomRadius, topRadius, twist, layers)",
  sphere: "sphere(radius, segments)", cone: "cone(bottomRadius, topRadius, height, segments)",
  pipe: "pipe(outerRadius, innerRadius, bendRadius, segments, x1, y1, z1, x2, y2, z2, ...)",
  hole: "hole(radius, x, z, segments)", holes: "holes(i, count)(radius, x, z, segments)",
  chamfer: "chamfer(size)", fillet: "fillet(size, steps)", material: "material(metalness, roughness), or with opacity as a third value in 0.6", glow: "glow(strength)", density: "density(kilogramsPerCubicMetre)",
  at: "at(x, y, z)", rotate: "rotate(x, y, z)", spin: "spin(x, y, z)"
});

export const usage = name => Object.hasOwn(USAGE, name) ? "Write " + USAGE[name] + "." : undefined;

export function kindHint(expected, received) {
  if (expected === "length" && received === "scalar") return "Add a unit, for example 10mm.";
  if (expected === "angle" && received === "scalar") return "Add a unit, for example 90deg.";
  if (expected === "scalar" && received === "length") return "Remove the unit, or divide by 1mm.";
  if (expected === "scalar" && received === "angle") return "Remove the unit, or divide by 1deg.";
  if (expected === "color") return "Write a color as #rrggbb.";
  if (expected === "bool") return "Compare two values, for example count > 2, or use true or false.";
}

const CLAUSES = ["hole", "holes", "chamfer", "fillet", "color", "material", "glow", "density", "at", "rotate", "spin"];
const ORDER = "Clauses come in this order: shape, holes or edge, color, material, glow, density, at, rotate, spin.";

export function syntaxHint(expected, next, previous) {
  if (expected === "color") return CLAUSES.includes(next.raw) ? ORDER : "Every part needs a color, for example: color #c9ced2";
  if (expected === ";") {
    if (CLAUSES.includes(next.raw)) return ORDER;
    return "End the statement with ';'" + (previous && previous.line < next.line ? " on line " + previous.line + "." : ".");
  }
  if (expected === "scene") return "Start with: solidtext 0.5; scene Name { ... }";
}

function distance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    row = next;
  }
  return row[b.length];
}

// Nearest known name, or nothing when no candidate is close enough.
export function nearest(name, candidates) {
  const limit = name.length < 4 ? 1 : 2, lower = name.toLowerCase();
  let best;
  for (const candidate of candidates) {
    const d = distance(lower, candidate.toLowerCase());
    if (d <= limit && (!best || d < best.d)) best = { d, candidate };
  }
  return best && "Did you mean " + best.candidate + "?";
}
