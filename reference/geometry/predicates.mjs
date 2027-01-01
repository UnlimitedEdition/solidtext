// Exact sign of the 2D orientation determinant for finite binary64 input.
// The floating filter bound is (3 + 16u)u with u = 2^-53 (Shewchuk, 1997).
const BOUND = 3.3306690738754716e-16;
const view = new DataView(new ArrayBuffer(8));

function exactParts(value) {
  view.setFloat64(0, value);
  const bits = view.getBigUint64(0), exponent = Number((bits >> 52n) & 2047n);
  const mantissa = (bits & ((1n << 52n) - 1n)) + (exponent ? 1n << 52n : 0n);
  return [bits >> 63n ? -mantissa : mantissa, Math.max(1, exponent)];
}

function exact(a, b, c) {
  const parts = [...a, ...b, ...c].map(exactParts);
  const unit = Math.min(...parts.map(p => p[0] ? p[1] : 2047));
  const [ax, az, bx, bz, cx, cz] = parts.map(([m, e]) => m ? m << BigInt(e - unit) : 0n);
  const d = (bx - ax) * (cz - az) - (cx - ax) * (bz - az);
  return d > 0n ? 1 : d < 0n ? -1 : 0;
}

export function orient(a, b, c) {
  const left = (a[0] - c[0]) * (b[1] - c[1]), right = (a[1] - c[1]) * (b[0] - c[0]);
  const d = left - right, bound = BOUND * (Math.abs(left) + Math.abs(right));
  // The absolute guard sends possible product underflow to the exact path.
  if (d > bound && d > 1e-290) return 1;
  if (-d > bound && -d > 1e-290) return -1;
  return exact(a, b, c);
}
