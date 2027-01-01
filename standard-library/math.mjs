// Math library. All three functions return dimensionless scalars.
export const MATH_PI = Math.PI;
export const MATH_FUNCTIONS = Object.freeze({
  sin: Object.freeze({ input: "angle", apply: degrees => Math.sin(degrees * (Math.PI / 180)) }),
  cos: Object.freeze({ input: "angle", apply: degrees => Math.cos(degrees * (Math.PI / 180)) }),
  sqrt: Object.freeze({ input: "scalar", apply: Math.sqrt })
});

// Dialect 0.5 functions, kept apart so earlier dialects do not reserve the names.
// kinds: accepted operand kinds, all operands alike. output: defaults to that kind.
const MEASURES = Object.freeze(["scalar", "length", "angle"]);
const fn = (arity, apply, kinds = MEASURES, output) => Object.freeze({ arity, apply, kinds, output });
export const MATH_FUNCTIONS_05 = Object.freeze({
  min: fn(2, Math.min),
  max: fn(2, Math.max),
  // Floored: the result has the sign of b. The compiler rejects b = 0.
  mod: fn(2, (a, b) => { const r = a % b; return r !== 0 && (r < 0) !== (b < 0) ? r + b : r; }),
  abs: fn(1, Math.abs),
  floor: fn(1, Math.floor, ["scalar"]),
  ceil: fn(1, Math.ceil, ["scalar"]),
  round: fn(1, Math.round, ["scalar"]),
  atan2: fn(2, (y, x) => Math.atan2(y, x) * (180 / Math.PI), ["scalar", "length"], "angle"),
  tan: fn(1, degrees => Math.tan(degrees * (Math.PI / 180)), ["angle"], "scalar")
});
