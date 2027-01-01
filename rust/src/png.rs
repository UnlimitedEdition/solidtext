//! Software preview: orthographic camera, depth buffer, 2x supersampling, PNG.
use crate::error::{Error, Result};
use crate::glb::rgb;
use crate::normals::corner_normals;
use crate::num::{cross, dot, round, unit, V3};
use crate::scene::{apply, check_time, pose, Scene};

pub const VIEWS: [&str; 4] = ["iso", "front", "side", "top"];
const BACKGROUND: [u8; 3] = [238, 241, 244];
const SCALE: usize = 2;

#[derive(Debug, Clone, Copy)]
pub struct Options<'a> {
    pub time: f64,
    pub width: u32,
    pub height: u32,
    pub view: &'a str,
}
impl Default for Options<'_> {
    fn default() -> Self {
        Options { time: 0.0, width: 900, height: 600, view: "iso" }
    }
}

pub fn check_size(width: u32, height: u32) -> Result<()> {
    if [width, height].iter().any(|n| !(16..=4096).contains(n)) || u64::from(width) * u64::from(height) > 8_000_000 {
        return Err(Error::new("SIZE", "Image size must be 16 to 4096 per side and at most 8 megapixels."));
    }
    Ok(())
}

fn to_srgb(x: f64) -> f64 {
    if x <= 0.003_130_8 {
        x * 12.92
    } else {
        1.055 * libm::pow(x, 1.0 / 2.4) - 0.055
    }
}

pub fn encode(scene: &Scene, options: Options) -> Result<Vec<u8>> {
    let Options { time, width, height, view } = options;
    check_size(width, height)?;
    check_time(time)?;
    // Direction towards the camera, and which way is up in the picture.
    let (toward, above): (V3, V3) = match view {
        "iso" => ([1.0, 1.0, 1.0], [0.0, 1.0, 0.0]),
        "front" => ([0.0, 0.0, 1.0], [0.0, 1.0, 0.0]),
        "side" => ([1.0, 0.0, 0.0], [0.0, 1.0, 0.0]),
        "top" => ([0.0, 1.0, 0.0], [0.0, 0.0, -1.0]),
        _ => return Err(Error::new("VIEW", format!("View must be one of {}.", VIEWS.join(", ")))),
    };
    let back = unit(toward);
    let right = unit(cross(above, back));
    let up = cross(back, right);
    // Lights are fixed to the camera: a key from the upper left and a weak fill.
    let light = |x: f64, y: f64, z: f64| unit(std::array::from_fn(|i| x * right[i] + y * up[i] + z * back[i]));
    let (key, fill) = (light(-0.35, 0.75, 0.55), light(0.8, 0.1, 0.5));

    let (mut low, mut high) = ([f64::INFINITY; 2], [f64::NEG_INFINITY; 2]);
    let mut seen = Vec::with_capacity(scene.plan.parts.len());
    for (part, shape) in scene.parts() {
        let model = pose(part, time);
        let camera = |p: &V3| {
            let w = apply(&model, *p);
            [dot(w, right), dot(w, up), dot(w, back)]
        };
        let points: Vec<V3> = shape.mesh.positions.iter().map(camera).collect();
        for p in &points {
            for k in 0..2 {
                low[k] = low[k].min(p[k]);
                high[k] = high[k].max(p[k]);
            }
        }
        seen.push((model, points));
    }
    let (w, h) = (width as usize * SCALE, height as usize * SCALE);
    let zoom = 0.92 * (w as f64 / (high[0] - low[0])).min(h as f64 / (high[1] - low[1]));
    let (cx, cy) = ((low[0] + high[0]) / 2.0, (low[1] + high[1]) / 2.0);
    let mut depth = vec![f64::NEG_INFINITY; w * h];
    let mut pixels: Vec<u8> = BACKGROUND.iter().copied().cycle().take(w * h * 3).collect();
    let ramp: Vec<u8> = (0..4096).map(|i| round(to_srgb(f64::from(i) / 4095.0) * 255.0) as u8).collect();
    let normals: Vec<Vec<V3>> = scene.shapes.iter().map(|s| corner_normals(&s.mesh)).collect();

    // Opaque parts first, then see-through parts from back to front.
    let opacity = |i: usize| scene.plan.parts[i].material.as_ref().and_then(|m| m.get(2)).copied().unwrap_or(1.0);
    let mean = |i: usize| seen[i].1.iter().map(|p| p[2]).sum::<f64>() / seen[i].1.len() as f64;
    let (mut order, clear): (Vec<usize>, Vec<usize>) = (0..seen.len()).partition(|i| opacity(*i) == 1.0);
    let mut clear: Vec<(f64, usize)> = clear.into_iter().map(|i| (mean(i), i)).collect();
    clear.sort_by(|a, b| a.0.total_cmp(&b.0));
    order.extend(clear.iter().map(|c| c.1));
    for i in order {
        let part = &scene.plan.parts[i];
        let (m, points) = &seen[i];
        let (alpha, glow, color) = (opacity(i), part.glow.unwrap_or(0.0), rgb(&part.color));
        let screen: Vec<V3> = points.iter().map(|[x, y, z]| [w as f64 / 2.0 + (x - cx) * zoom, h as f64 / 2.0 - (y - cy) * zoom, *z]).collect();
        let shade = |[x, y, z]: &V3| {
            let n: V3 = std::array::from_fn(|k| m[k] * x + m[4 + k] * y + m[8 + k] * z);
            0.24 + 0.68 * dot(n, key).max(0.0) + 0.18 * dot(n, fill).max(0.0)
        };
        let shape = scene.shape_of[i];
        let shades: Vec<f64> = normals[shape].iter().map(shade).collect();
        for (t, s) in scene.shapes[shape].mesh.indices.chunks_exact(3).zip(shades.chunks_exact(3)) {
            let [a, b, c]: [V3; 3] = std::array::from_fn(|k| screen[t[k] as usize]);
            let area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
            // Screen y points down, so faces turned to the camera have negative area.
            if !(area < -1e-9) {
                continue;
            }
            let span = |k: usize, size: usize| {
                let from = a[k].min(b[k]).min(c[k]).floor().max(0.0) as usize;
                from..(a[k].max(b[k]).max(c[k]).ceil().max(-1.0) + 1.0).min(size as f64) as usize
            };
            for y in span(1, h) {
                for x in span(0, w) {
                    let (px, py) = (x as f64 + 0.5, y as f64 + 0.5);
                    let u = ((b[0] - px) * (c[1] - py) - (b[1] - py) * (c[0] - px)) / area;
                    let v = ((c[0] - px) * (a[1] - py) - (c[1] - py) * (a[0] - px)) / area;
                    let t = 1.0 - u - v;
                    if u < -1e-9 || v < -1e-9 || t < -1e-9 {
                        continue;
                    }
                    let (z, at) = (u * a[2] + v * b[2] + t * c[2], y * w + x);
                    if z <= depth[at] {
                        continue;
                    }
                    if alpha == 1.0 {
                        depth[at] = z;
                    }
                    let shade = glow + u * s[0] + v * s[1] + t * s[2];
                    for k in 0..3 {
                        let value = ramp[round(color[k] * shade * 4095.0).min(4095.0) as usize];
                        let pixel = &mut pixels[at * 3 + k];
                        *pixel = if alpha == 1.0 { value } else { round(alpha * f64::from(value) + (1.0 - alpha) * f64::from(*pixel)) as u8 };
                    }
                }
            }
        }
    }
    Ok(file(&pixels, width as usize, height as usize))
}

fn file(pixels: &[u8], width: usize, height: usize) -> Vec<u8> {
    let stride = width * SCALE * 3;
    let mut rows = Vec::with_capacity(height * (width * 3 + 1));
    for y in 0..height {
        rows.push(0); // no filter
        for x in 0..width {
            for k in 0..3 {
                let sum: usize =
                    (0..SCALE * SCALE).map(|n| usize::from(pixels[(y * SCALE + n / SCALE) * stride + (x * SCALE + n % SCALE) * 3 + k])).sum();
                rows.push((sum as f64 / (SCALE * SCALE) as f64 + 0.5) as u8);
            }
        }
    }
    let mut header = [(width as u32).to_be_bytes(), (height as u32).to_be_bytes()].concat();
    header.extend([8, 2, 0, 0, 0]); // 8 bits, truecolour
    let mut out = vec![137, 80, 78, 71, 13, 10, 26, 10];
    chunk(&mut out, b"IHDR", &header);
    chunk(&mut out, b"IDAT", &miniz_oxide::deflate::compress_to_vec_zlib(&rows, 6));
    chunk(&mut out, b"IEND", &[]);
    out
}

fn chunk(out: &mut Vec<u8>, kind: &[u8; 4], data: &[u8]) {
    out.extend((data.len() as u32).to_be_bytes());
    let start = out.len();
    out.extend(kind);
    out.extend(data);
    let mut crc = u32::MAX;
    for byte in &out[start..] {
        crc ^= u32::from(*byte);
        for _ in 0..8 {
            crc = if crc & 1 == 1 { 0xedb8_8320 ^ (crc >> 1) } else { crc >> 1 };
        }
    }
    out.extend((!crc).to_be_bytes());
}
