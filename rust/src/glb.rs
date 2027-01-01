//! GLB export of one pose: glTF 2.0 binary, metres, Y up, no external files.
use crate::error::{Error, Result};
use crate::mesh::{inspect_solid, Map, Mesh};
use crate::normals::corner_normals;
use crate::num::{round, single, text, V3};
use crate::scene::{check_time, pose, Scene};
use std::collections::HashMap;

const MAX: usize = 16 * 1024 * 1024;

fn align(n: usize) -> usize {
    n.div_ceil(4) * 4
}
fn fail<T>(message: &str) -> Result<T> {
    Err(Error::new("GLB", format!("GLB: {message}")))
}
/// A color channel from sRGB to linear light.
pub fn linear(x: f64) -> f64 {
    if x <= 0.04045 {
        x / 12.92
    } else {
        libm::pow((x + 0.055) / 1.055, 2.4)
    }
}
pub fn rgb(color: &str) -> V3 {
    std::array::from_fn(|i| linear(f64::from(u8::from_str_radix(&color[1 + 2 * i..3 + 2 * i], 16).unwrap_or(0)) / 255.0))
}
fn list(values: &[f64]) -> String {
    values.iter().map(|v| text(*v)).collect::<Vec<_>>().join(",")
}

#[derive(Default)]
struct Output {
    binary: Vec<u8>,
    views: Vec<String>,
    accessors: Vec<String>,
}

impl Output {
    fn view(&mut self, bytes: &[u8], target: u32) -> Result<usize> {
        let offset = self.binary.len();
        if offset + align(bytes.len()) > MAX {
            return fail("Binary budget exceeded.");
        }
        self.views.push(format!(r#"{{"buffer":0,"byteOffset":{offset},"byteLength":{},"target":{target}}}"#, bytes.len()));
        self.binary.extend_from_slice(bytes);
        self.binary.resize(offset + align(bytes.len()), 0);
        Ok(self.views.len() - 1)
    }
    fn vectors(&mut self, rows: &[V3]) -> Result<usize> {
        let bytes: Vec<u8> = rows.iter().flatten().flat_map(|v| (*v as f32).to_le_bytes()).collect();
        self.view(&bytes, 34962)
    }
    fn accessor(&mut self, view: usize, component: u32, count: usize, kind: &str, more: &str) -> usize {
        self.accessors.push(format!(r#"{{"bufferView":{view},"componentType":{component},"count":{count},"type":"{kind}"{more}}}"#));
        self.accessors.len() - 1
    }
}

/// Accessors for positions, indices and normals of one shape. Corners that
/// share a vertex but not a normal become separate vertices.
fn geometry(out: &mut Output, mesh: &Mesh, rendered: &mut usize) -> Result<[usize; 3]> {
    let positions: Vec<V3> = mesh.positions.iter().map(|p| p.map(|v| single(v / 1000.0))).collect();
    // Check the exact values that are written, not just the input millimetres.
    inspect_solid(&Mesh { positions: positions.clone(), indices: mesh.indices.clone() })?;
    let (mut points, mut normals) = (Vec::new(), Vec::new());
    let mut slots: Map<[u64; 4], u32> = Map::default();
    let mut indices = Vec::with_capacity(mesh.indices.len());
    for (vertex, n) in mesh.indices.iter().zip(corner_normals(mesh)) {
        let n = n.map(single);
        let [x, y, z] = n.map(|v| round(v * 1e5) as i64 as u64);
        indices.push(*slots.entry([u64::from(*vertex), x, y, z]).or_insert_with(|| {
            points.push(positions[*vertex as usize]);
            normals.push(n);
            points.len() as u32 - 1
        }));
    }
    *rendered += points.len();
    if *rendered > 600_000 {
        return fail("Render vertex budget exceeded.");
    }
    let edge = |pick: fn(f64, f64) -> f64, from: f64| -> V3 { std::array::from_fn(|k| points.iter().fold(from, |v, p| pick(v, p[k]))) };
    let (min, max) = (edge(f64::min, f64::INFINITY), edge(f64::max, f64::NEG_INFINITY));
    let view = out.vectors(&points)?;
    let more = format!(r#","min":[{}],"max":[{}]"#, list(&min), list(&max));
    let position = out.accessor(view, 5126, points.len(), "VEC3", &more);
    let wide = points.len() > 65_535;
    let bytes: Vec<u8> =
        if wide { indices.iter().flat_map(|i| i.to_le_bytes()).collect() } else { indices.iter().flat_map(|i| (*i as u16).to_le_bytes()).collect() };
    let view = out.view(&bytes, 34963)?;
    let index = out.accessor(view, if wide { 5125 } else { 5123 }, indices.len(), "SCALAR", "");
    let view = out.vectors(&normals)?;
    let normal = out.accessor(view, 5126, normals.len(), "VEC3", "");
    Ok([position, index, normal])
}

fn material(part: &crate::compiler::Part) -> (String, String) {
    let (metal, rough, opacity) = match part.material.as_deref() {
        Some([m, r, o]) => (*m, *r, *o),
        Some([m, r, ..]) => (*m, *r, 1.0),
        _ => (0.0, 0.65, 1.0),
    };
    let glow = part.glow.unwrap_or(0.0);
    let mut name = part.color.to_ascii_lowercase();
    if part.material.is_some() {
        name += &format!(" metal {} rough {}", text(metal), text(rough));
    }
    if opacity < 1.0 {
        name += &format!(" opacity {}", text(opacity));
    }
    if glow > 0.0 {
        name += &format!(" glow {}", text(glow));
    }
    let [r, g, b] = rgb(&part.color);
    let mut json = format!(
        r#"{{"name":"{name}","pbrMetallicRoughness":{{"baseColorFactor":[{}],"metallicFactor":{},"roughnessFactor":{}}}"#,
        list(&[r, g, b, opacity]),
        text(metal),
        text(rough)
    );
    if opacity < 1.0 {
        json += r#","alphaMode":"BLEND""#;
    }
    if glow > 0.0 {
        json += &format!(r#","emissiveFactor":[{}]"#, list(&[r * glow, g * glow, b * glow]));
    }
    (name, json + "}")
}

pub fn encode(scene: &Scene, time: f64) -> Result<Vec<u8>> {
    check_time(time)?;
    if scene.shapes.iter().map(|s| s.mesh.positions.len()).sum::<usize>() > 160_000 {
        return fail("Vertex budget exceeded.");
    }
    let mut out = Output::default();
    let mut rendered = 0;
    let mut shapes: Vec<Option<[usize; 3]>> = vec![None; scene.shapes.len()];
    let (mut materials, mut meshes, mut nodes) = (Vec::new(), Vec::new(), Vec::new());
    let mut material_of: HashMap<String, usize> = HashMap::new();
    let mut mesh_of: HashMap<(usize, usize), usize> = HashMap::new();
    for (part, shape) in scene.plan.parts.iter().zip(&scene.shape_of) {
        let [position, index, normal] = match shapes[*shape] {
            Some(known) => known,
            None => *shapes[*shape].insert(geometry(&mut out, &scene.shapes[*shape].mesh, &mut rendered)?),
        };
        let (name, json) = material(part);
        let look = *material_of.entry(name).or_insert_with(|| {
            materials.push(json);
            materials.len() - 1
        });
        let mesh = *mesh_of.entry((*shape, look)).or_insert_with(|| {
            meshes.push(format!(
                r#"{{"primitives":[{{"attributes":{{"POSITION":{position},"NORMAL":{normal}}},"indices":{index},"material":{look},"mode":4}}]}}"#
            ));
            meshes.len() - 1
        });
        let mut matrix = pose(part, time);
        matrix[12..15].iter_mut().for_each(|v| *v /= 1000.0);
        // Part names contain only letters, digits and / [ ] _, so they need no escaping.
        nodes.push(format!(r#"{{"name":"{0}","mesh":{mesh},"matrix":[{1}],"extras":{{"solidtextPartId":"{0}"}}}}"#, part.id, list(&matrix)));
    }
    let order = (0..nodes.len()).map(|i| i.to_string()).collect::<Vec<_>>().join(",");
    let mut json = format!(
        concat!(
            r#"{{"asset":{{"version":"2.0","generator":"Solidtext"}},"scene":0,"scenes":[{{"name":"{}","nodes":[{}],"extras":{{"solidtextStaticTimeSeconds":{}}}}}],"#,
            r#""nodes":[{}],"meshes":[{}],"materials":[{}],"accessors":[{}],"bufferViews":[{}],"buffers":[{{"byteLength":{}}}]}}"#
        ),
        scene.plan.scene, order, text(time), nodes.join(","), meshes.join(","), materials.join(","), out.accessors.join(","), out.views.join(","), out.binary.len()
    )
    .into_bytes();
    json.resize(align(json.len()), b' ');
    let total = 12 + 8 + json.len() + 8 + out.binary.len();
    if total > MAX {
        return fail("GLB budget exceeded.");
    }
    let mut file = Vec::with_capacity(total);
    for word in [0x4654_6c67, 2, total as u32, json.len() as u32, 0x4e4f_534a] {
        file.extend(u32::to_le_bytes(word));
    }
    file.extend(json);
    file.extend((out.binary.len() as u32).to_le_bytes());
    file.extend(0x004e_4942u32.to_le_bytes());
    file.extend(out.binary);
    Ok(file)
}
