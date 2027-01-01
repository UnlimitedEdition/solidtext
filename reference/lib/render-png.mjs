// Software preview: orthographic camera, z-buffer, 2x supersampling, PNG output.
import { deflateSync } from 'node:zlib';
import { pose, transformPoint } from '../runtime/scene.mjs';
import { cornerNormals } from '../../renderer/normals.mjs';

export const VIEWS = Object.freeze(['iso', 'front', 'side', 'top']);
const BACKGROUND = [238, 241, 244];
const SCALE = 2;

const unit = v => { const l = Math.hypot(...v); return v.map(x => x / l); };
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const toLinear = x => x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
const toSRGB = x => x <= 0.0031308 ? x * 12.92 : 1.055 * x ** (1 / 2.4) - 0.055;

// [direction towards the camera, screen up]
const CAMERAS = {
  iso: [[1, 1, 1], [0, 1, 0]],
  front: [[0, 0, 1], [0, 1, 0]],
  side: [[1, 0, 0], [0, 1, 0]],
  top: [[0, 1, 0], [0, 0, -1]]
};

export function checkSize(width, height) {
  if (![width, height].every(n => Number.isInteger(n) && n >= 16 && n <= 4096) || width * height > 8e6) {
    throw Object.assign(new Error('Image size must be 16 to 4096 per side and at most 8 megapixels.'), { code: 'SIZE' });
  }
}

export function encodePNG(snapshot, { time = 0, width = 900, height = 600, view = 'iso' } = {}) {
  checkSize(width, height);
  if (!Object.hasOwn(CAMERAS, view)) throw Object.assign(new Error('View must be one of ' + VIEWS.join(', ') + '.'), { code: 'VIEW' });
  const back = unit(CAMERAS[view][0]);
  const right = unit(cross(CAMERAS[view][1], back));
  const up = cross(back, right);
  const camera = p => [dot(p, right), dot(p, up), dot(p, back)];
  // Lights are fixed to the camera: a key from the upper left and a weak fill.
  const light = (x, y, z) => unit([0, 1, 2].map(i => x * right[i] + y * up[i] + z * back[i]));
  const key = light(-0.35, 0.75, 0.55), fill = light(0.8, 0.1, 0.5);

  const low = [Infinity, Infinity], high = [-Infinity, -Infinity];
  const parts = snapshot.parts.map(part => {
    const model = pose(part, time);
    const points = part.mesh.positions.map(p => camera(transformPoint(model, p)));
    for (const p of points) for (let k = 0; k < 2; k++) {
      low[k] = Math.min(low[k], p[k]);
      high[k] = Math.max(high[k], p[k]);
    }
    return { part, model, points };
  });

  const w = width * SCALE, h = height * SCALE;
  const zoom = 0.92 * Math.min(w / (high[0] - low[0]), h / (high[1] - low[1]));
  const cx = (low[0] + high[0]) / 2, cy = (low[1] + high[1]) / 2;
  const depth = new Float64Array(w * h).fill(-Infinity);
  const pixels = new Uint8Array(w * h * 3);
  for (let i = 0; i < pixels.length; i++) pixels[i] = BACKGROUND[i % 3];
  const ramp = Uint8Array.from({ length: 4096 }, (_, i) => Math.round(toSRGB(i / 4095) * 255));

  // Opaque parts first, then see-through parts from back to front.
  const opacity = ({ part }) => part.material?.[2] ?? 1;
  const near = ({ points }) => points.reduce((sum, p) => sum + p[2], 0) / points.length;
  const ordered = [...parts.filter(p => opacity(p) === 1),
    ...parts.filter(p => opacity(p) < 1).map(p => [near(p), p]).sort((a, b) => a[0] - b[0]).map(p => p[1])];
  for (const entry of ordered) {
    const { part, model: m, points } = entry, alpha = opacity(entry), glow = part.glow ?? 0;
    const color = [1, 3, 5].map(i => toLinear(parseInt(part.color.slice(i, i + 2), 16) / 255));
    const screen = points.map(([x, y, z]) => [w / 2 + (x - cx) * zoom, h / 2 - (y - cy) * zoom, z]);
    const shades = cornerNormals(part.mesh).map(([x, y, z]) => {
      const n = [m[0] * x + m[4] * y + m[8] * z, m[1] * x + m[5] * y + m[9] * z, m[2] * x + m[6] * y + m[10] * z];
      return 0.24 + 0.68 * Math.max(0, dot(n, key)) + 0.18 * Math.max(0, dot(n, fill));
    });
    const { indices } = part.mesh;
    for (let i = 0; i < indices.length; i += 3) {
      const a = screen[indices[i]], b = screen[indices[i + 1]], c = screen[indices[i + 2]];
      const area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
      // Screen y points down, so faces turned to the camera have negative area.
      if (!(area < -1e-9)) continue;
      const x0 = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0]))), x1 = Math.min(w - 1, Math.ceil(Math.max(a[0], b[0], c[0])));
      const y0 = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1]))), y1 = Math.min(h - 1, Math.ceil(Math.max(a[1], b[1], c[1])));
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const px = x + 0.5, py = y + 0.5;
        const u = ((b[0] - px) * (c[1] - py) - (b[1] - py) * (c[0] - px)) / area;
        const v = ((c[0] - px) * (a[1] - py) - (c[1] - py) * (a[0] - px)) / area;
        const t = 1 - u - v;
        if (u < -1e-9 || v < -1e-9 || t < -1e-9) continue;
        const z = u * a[2] + v * b[2] + t * c[2], at = y * w + x;
        if (z <= depth[at]) continue;
        if (alpha === 1) depth[at] = z;
        const shade = glow + u * shades[i] + v * shades[i + 1] + t * shades[i + 2];
        for (let k = 0; k < 3; k++) {
          const value = ramp[Math.min(4095, Math.round(color[k] * shade * 4095))];
          pixels[at * 3 + k] = alpha === 1 ? value : Math.round(alpha * value + (1 - alpha) * pixels[at * 3 + k]);
        }
      }
    }
  }
  return png(downsample(pixels, width, height), width, height);
}

function downsample(pixels, width, height) {
  const out = new Uint8Array(width * height * 3), stride = width * SCALE * 3;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) for (let k = 0; k < 3; k++) {
    let sum = 0;
    for (let j = 0; j < SCALE; j++) for (let i = 0; i < SCALE; i++) sum += pixels[(y * SCALE + j) * stride + (x * SCALE + i) * 3 + k];
    out[(y * width + x) * 3 + k] = Math.round(sum / (SCALE * SCALE));
  }
  return out;
}

const CRC = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});

function chunk(type, data) {
  const out = Buffer.alloc(data.length + 12);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'latin1');
  out.set(data, 8);
  let crc = 0xffffffff;
  for (const byte of out.subarray(4, 8 + data.length)) crc = CRC[(crc ^ byte) & 255] ^ (crc >>> 8);
  out.writeUInt32BE((crc ^ 0xffffffff) >>> 0, 8 + data.length);
  return out;
}

function png(rgb, width, height) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; // bit depth
  header[9] = 2; // truecolour
  const rows = Buffer.alloc(height * (width * 3 + 1)); // filter byte 0 per row
  for (let y = 0; y < height; y++) rows.set(rgb.subarray(y * width * 3, (y + 1) * width * 3), y * (width * 3 + 1) + 1);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}
