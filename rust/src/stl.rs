//! Binary STL: the whole scene at one instant, millimetres, Y up.
use crate::error::Result;
use crate::num::{cross, hypot, single, sub, V3};
use crate::scene::{apply, check_time, pose, Scene};

pub fn encode(scene: &Scene, time: f64) -> Result<Vec<u8>> {
    check_time(time)?;
    let mut out = Vec::with_capacity(84 + scene.triangles * 50);
    out.extend_from_slice("Solidtext binary STL, millimetres".as_bytes());
    out.resize(80, 0);
    out.extend((scene.triangles as u32).to_le_bytes());
    for (part, shape) in scene.parts() {
        let model = pose(part, time);
        let world: Vec<V3> = shape.mesh.positions.iter().map(|p| apply(&model, *p).map(single)).collect();
        for t in shape.mesh.indices.chunks_exact(3) {
            let [a, b, c]: [V3; 3] = std::array::from_fn(|k| world[t[k] as usize]);
            let n = cross(sub(b, a), sub(c, a));
            let size = hypot(&n);
            let n = n.map(|v| v / if size > 0.0 { size } else { 1.0 });
            [n, a, b, c].iter().flatten().for_each(|v| out.extend((*v as f32).to_le_bytes()));
            out.extend([0, 0]); // attribute byte count
        }
    }
    Ok(out)
}
