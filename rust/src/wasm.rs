//! The browser side: text in, one reply out, with no generated glue code.
//!
//! Call `reserve(n)`, write n bytes of a request there, then `call()`. It
//! returns the address of the reply, whose length is `reply_length()`. The
//! first reply byte is 0 for success; after a 1 comes an error as JSON.
//!
//! A request is a list of fields that end with a zero byte, and then the source:
//! operation, time, width, height, view, number of parameters, then their names and values.
#![allow(unsafe_code)] // Only to export the functions and hand out the buffer addresses.
use crate::boolean::Memory;
use crate::error::{Error, Result};
use crate::num::text;
use crate::{bom, glb, json, kernel, params, png, predicates, scene, stl};
use std::cell::RefCell;

thread_local! {
    static REQUEST: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
    static REPLY: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
    /// Solids of the last scene, for the next one: most changes leave most solids as they are.
    static MEMORY: RefCell<Memory> = RefCell::default();
}

#[no_mangle]
pub extern "C" fn reserve(length: usize) -> *mut u8 {
    REQUEST.with_borrow_mut(|r| {
        r.clear();
        r.resize(length, 0);
        r.as_mut_ptr()
    })
}

#[no_mangle]
pub extern "C" fn reply_length() -> usize {
    REPLY.with_borrow(Vec::len)
}

#[no_mangle]
pub extern "C" fn call() -> *const u8 {
    let request = REQUEST.take();
    let mut reply = vec![0];
    match answer(&request) {
        Ok(bytes) => reply.extend(bytes),
        Err(e) => {
            reply[0] = 1;
            reply.extend(json::error(&e).into_bytes());
        }
    }
    REPLY.with_borrow_mut(|r| {
        *r = reply;
        r.as_ptr()
    })
}

fn numbers(text: &str) -> Vec<f64> {
    text.split(',').filter(|t| !t.is_empty()).map(|t| t.parse().unwrap_or(f64::NAN)).collect()
}

fn answer(request: &[u8]) -> Result<Vec<u8>> {
    let body = std::str::from_utf8(request).map_err(|_| Error::new("SOURCE", "The request is not valid UTF-8."))?;
    let mut rest = body;
    let mut field = || {
        let (head, tail) = rest.split_once('\0').unwrap_or((rest, ""));
        rest = tail;
        head
    };
    let (op, time, width, height, view) = (field(), field(), field(), field(), field());
    let count: usize = field().parse().unwrap_or(0);
    let changes: Vec<(String, String)> = (0..count).map(|_| (field().to_string(), field().to_string())).collect();
    let source = rest;
    let time = if time.is_empty() { 0.0 } else { time.parse().unwrap_or(f64::NAN) };
    match op {
        "plan" => {
            let (source, plan) = params::patch(source, &changes)?;
            return Ok(json::plan(&plan, &source).into_bytes());
        }
        "patch" => return Ok(params::patch(source, &changes)?.0.into_bytes()),
        // One shape by its arguments: used by the tests of the geometry.
        "shape" => {
            let holes = numbers(view);
            let holes: Option<Vec<[f64; 4]>> =
                (!holes.is_empty()).then(|| holes.chunks(4).map(|h| std::array::from_fn(|i| h.get(i).copied().unwrap_or(f64::NAN))).collect());
            let edge = numbers(height);
            let edge = (!edge.is_empty()).then(|| [edge[0], edge.get(1).copied().unwrap_or(f64::NAN)]);
            let (mesh, stats) = kernel::make(width, &numbers(source), holes.as_deref(), edge)?;
            let rows: Vec<String> = mesh.positions.iter().map(|p| json::numbers(p)).collect();
            return Ok(format!(
                "{{\"mesh\":{{\"positions\":[{}],\"indices\":{:?}}},\"stats\":{{\"bounds\":[{},{}],\"volume\":{},\"edges\":{},\"chi\":{}}}}}",
                rows.join(","),
                mesh.indices,
                json::numbers(&stats.bounds[0]),
                json::numbers(&stats.bounds[1]),
                text(stats.volume),
                stats.edges,
                stats.chi
            )
            .into_bytes());
        }
        "orient" => {
            let v = numbers(source);
            return Ok(predicates::orient([v[0], v[1]], [v[2], v[3]], [v[4], v[5]]).to_string().into_bytes());
        }
        _ => {}
    }
    let (patched, plan) = params::patch(source, &changes)?;
    let scene = MEMORY.with_borrow_mut(|memory| scene::build_again(plan, memory))?;
    Ok(match op {
        "check" => json::stats(&scene).into_bytes(),
        "parts" => json::rows(&bom::parts(&scene)).into_bytes(),
        "csv" => bom::csv(&bom::parts(&scene), view == "comma").into_bytes(),
        "glb" => glb::encode(&scene, time)?,
        "stl" => stl::encode(&scene, time)?,
        "png" => png::encode(&scene, png::Options { time, width: width.parse().unwrap_or(0), height: height.parse().unwrap_or(0), view })?,
        "scene" => scene_data(&scene, &patched),
        _ => return Err(Error::new("REQUEST", format!("Unknown operation {op}."))),
    })
}

/// Everything a viewer needs: the length of a JSON text, the JSON, and then for
/// each distinct shape its positions (f64) and indices (u32), all little-endian
/// and aligned to 8 bytes.
fn scene_data(scene: &scene::Scene, source: &str) -> Vec<u8> {
    let pad = |v: &mut Vec<u8>, fill: u8| v.resize(v.len().div_ceil(8) * 8, fill);
    let shape = |s: &scene::Shape| {
        let [low, high] = &s.stats.bounds;
        format!(
            "{{\"vertices\":{},\"indices\":{},\"bounds\":[{},{}],\"volume\":{}}}",
            s.mesh.positions.len(),
            s.mesh.indices.len(),
            json::numbers(low),
            json::numbers(high),
            text(s.stats.volume)
        )
    };
    let shapes: Vec<String> = scene.shapes.iter().map(shape).collect();
    let mut head = format!(
        "{{\"stats\":{},\"shapes\":[{}],\"shapeOf\":{:?},\"plan\":{}}}",
        json::stats(scene),
        shapes.join(","),
        scene.shape_of,
        json::plan(&scene.plan, source)
    )
    .into_bytes();
    pad(&mut head, b' ');
    let mut out = (head.len() as u64).to_le_bytes().to_vec();
    out.extend(head);
    for s in &scene.shapes {
        s.mesh.positions.iter().flatten().for_each(|v| out.extend(v.to_le_bytes()));
        s.mesh.indices.iter().for_each(|i| out.extend(i.to_le_bytes()));
        pad(&mut out, 0);
    }
    out
}
