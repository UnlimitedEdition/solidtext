// Parts list: identical parts are counted together. Mass needs density() in
// the source. Overlapping parts are counted in full, as they are made.
import { pipeMeasures } from '../geometry/pipe.mjs';

const text = v => String(Number(v.toFixed(2)));
const SHAPES = {
  box: a => `${text(a[0])} x ${text(a[1])} x ${text(a[2])}`,
  cylinder: a => `D${text(2 * a[0])} x ${text(a[1])}`,
  tube: a => `D${text(2 * a[0])}/${text(2 * a[1])} x ${text(a[2])}`,
  sphere: a => `D${text(2 * a[0])}`,
  cone: a => `D${text(2 * a[0])} to D${text(2 * a[1])} x ${text(a[2])}`,
  extrude: a => `profile with ${(a.length - 1) / 2} points x ${text(a[0])}`,
  lathe: a => `turned, D${text(2 * Math.max(...a.filter((_, i) => i % 2)))} x ${text(a.at(-1) - a[2])}`,
  loft: a => `${a[0]}-sided, D${text(2 * a[2])} to D${text(2 * a[3])} x ${text(a[1])}`
};

function describe(part) {
  const { op, args, holes, edge } = part;
  if (op === 'pipe') {
    const { bends } = pipeMeasures(args), groups = new Map();
    for (const angle of bends) { const key = text(angle); groups.set(key, (groups.get(key) ?? 0) + 1); }
    const corners = [...groups].map(([angle, n]) => `${n} x ${angle} deg`).join(', ');
    return (args[1] ? `D${text(2 * args[0])} x ${text(args[0] - args[1])}` : `bar D${text(2 * args[0])}`) +
      (corners ? `, ${args[2] ? 'bends R' + text(args[2]) : 'mitres'}: ${corners}` : '');
  }
  const base = SHAPES[op]?.(args) ?? 'imported mesh', drilled = new Map();
  for (const [r] of holes ?? []) drilled.set(r, (drilled.get(r) ?? 0) + 1);
  return base + (drilled.size ? ', holes: ' + [...drilled].map(([r, n]) => `${n} x D${text(2 * r)}`).join(', ') : '') +
    (edge ? `, ${edge[1] === 1 ? 'chamfer ' : 'fillet '}${text(edge[0])}` : '');
}

export function partsList(snapshot) {
  const rows = new Map();
  for (const part of snapshot.parts) {
    const name = part.id.slice(part.id.lastIndexOf('/') + 1);
    const key = JSON.stringify([name, part.op, part.args, part.holes, part.edge, part.density, part.color, part.material]);
    const row = rows.get(key);
    if (row) { row.quantity++; row.ids.push(part.id); continue; }
    const volume = part.stats.volume;
    rows.set(key, {
      name, shape: part.op, description: describe(part), quantity: 1, color: part.color,
      length: part.op === 'pipe' ? pipeMeasures(part.args).length : null, // centre line, mm
      volume, density: part.density ?? null, mass: part.density === undefined ? null : volume * part.density / 1e9, ids: [part.id]
    });
  }
  const list = [...rows.values()];
  return {
    rows: list, parts: snapshot.parts.length,
    mass: list.reduce((sum, r) => sum + (r.mass ?? 0) * r.quantity, 0), unweighed: list.reduce((n, r) => n + (r.mass === null ? r.quantity : 0), 0),
    pipe: list.reduce((sum, r) => sum + (r.length ?? 0) * r.quantity, 0)
  };
}

// Spreadsheets in many countries expect a decimal comma and semicolons.
export function partsCSV({ rows }, { decimalComma = false } = {}) {
  const separator = decimalComma ? ';' : ',';
  const number = (v, digits) => v === null ? '' : decimalComma ? v.toFixed(digits).replace('.', ',') : v.toFixed(digits);
  const cell = v => (v.includes(separator) || /["\n]/.test(v)) ? '"' + v.replaceAll('"', '""') + '"' : v;
  const lines = [['Part', 'Quantity', 'Shape', 'Dimensions (mm)', 'Pipe length each (mm)', 'Volume each (cm3)', 'Density (kg/m3)', 'Mass each (kg)', 'Mass total (kg)'],
    ...rows.map(r => [r.name, String(r.quantity), r.shape, decimalComma ? r.description.replace(/(\d)\.(\d)/g, '$1,$2') : r.description, number(r.length, 1), number(r.volume / 1000, 2), number(r.density, 0), number(r.mass, 3), number(r.mass === null ? null : r.mass * r.quantity, 3)])];
  return '\ufeff' + lines.map(line => line.map(cell).join(separator)).join('\r\n') + '\r\n';
}
