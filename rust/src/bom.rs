//! Parts list: identical parts are counted together. Mass needs density() in
//! the source. Overlapping parts are counted in full, as they are made.
use crate::compiler::Part;
use crate::num::{fixed, trimmed, V3};
use crate::pipe::Pipe;
use crate::scene::Scene;
use std::collections::HashMap;

#[derive(Debug, Clone, PartialEq)]
pub struct Row {
    pub name: String,
    pub shape: String,
    pub description: String,
    pub quantity: usize,
    pub color: String,
    /// Centre line of a pipe, mm.
    pub length: Option<f64>,
    /// One part: mm3, kg/m3 and kg.
    pub volume: f64,
    pub density: Option<f64>,
    pub mass: Option<f64>,
    pub ids: Vec<String>,
}

fn n(v: f64) -> String {
    trimmed(v, 2)
}

/// Equal values counted together, in order of first appearance.
fn tally(values: impl Iterator<Item = String>) -> Vec<(String, usize)> {
    let mut list: Vec<(String, usize)> = Vec::new();
    for v in values {
        match list.iter_mut().find(|(known, _)| *known == v) {
            Some((_, count)) => *count += 1,
            None => list.push((v, 1)),
        }
    }
    list
}

fn describe(part: &Part, size: V3, pipe: Option<&(f64, Vec<f64>)>) -> String {
    let a = &part.args;
    let join = |list: Vec<(String, usize)>, form: fn(&str, usize) -> String| list.iter().map(|(v, n)| form(v, *n)).collect::<Vec<_>>().join(", ");
    let d = |r: f64| format!("D{}", n(2.0 * r));
    if let Some((_, bends)) = pipe {
        let mut text = if a[1] > 0.0 { format!("{} x {}", d(a[0]), n(a[0] - a[1])) } else { format!("bar {}", d(a[0])) };
        if !bends.is_empty() {
            let kind = if a[2] > 0.0 { format!("bends R{}", n(a[2])) } else { "mitres".into() };
            text += &format!(", {kind}: {}", join(tally(bends.iter().map(|b| n(*b))), |v, n| format!("{n} x {v} deg")));
        }
        return text;
    }
    let mut text = match &*part.op {
        "box" => format!("{} x {} x {}", n(a[0]), n(a[1]), n(a[2])),
        "cylinder" => format!("{} x {}", d(a[0]), n(a[1])),
        "tube" => format!("{}/{} x {}", d(a[0]), n(2.0 * a[1]), n(a[2])),
        "sphere" => d(a[0]),
        "cone" => format!("{} to {} x {}", d(a[0]), d(a[1]), n(a[2])),
        "extrude" => format!("profile with {} points x {}", (a.len() - 1) / 2, n(a[0])),
        "lathe" => format!("turned, {} x {}", d(a[1..].iter().step_by(2).fold(0.0_f64, |m, r| m.max(*r))), n(a[a.len() - 1] - a[2])),
        "loft" => format!("{}-sided, {} to {} x {}", n(a[0]), d(a[2]), d(a[3]), n(a[1])),
        "revolve" => {
            let radius = a[2..].iter().step_by(2).fold(0.0_f64, |m, r| m.max(*r));
            let slice = if a[1] < 360.0 { format!(", {} deg", n(a[1])) } else { String::new() };
            format!("turned, {} x {}{slice}", d(radius), n(size[1]))
        }
        "thread" => format!("thread {} x {}, {} long", d(a[0]), n(a[1]), n(a[2])),
        "spring" => format!("spring {}, wire {}, {} turns x {}", d(a[0] + a[1]), d(a[1]), n(a[3]), n(a[2])),
        "knurl" => format!("{} x {}, knurl {}", d(a[0]), n(a[1]), n(a[2])),
        "cut" | "union" | "intersect" => {
            let count = part.solids.iter().flatten().flatten().count();
            format!("{} x {} x {} overall, {} of {count} solids", n(size[0]), n(size[1]), n(size[2]), part.op)
        }
        _ => "imported mesh".into(),
    };
    if let Some(holes) = &part.holes {
        text += &format!(", holes: {}", join(tally(holes.iter().map(|h| d(h[0]))), |v, n| format!("{n} x {v}")));
    }
    if let Some(holes) = &part.cross_holes {
        let list = holes.iter().map(|(axis, h)| format!("{} along {}", d(h[0]), if *axis == 0 { "X" } else { "Z" }));
        text += &format!(", holes: {}", join(tally(list), |v, n| format!("{n} x {v}")));
    }
    if let Some([size, steps]) = part.edge {
        text += &format!(", {} {}", if steps == 1.0 { "chamfer" } else { "fillet" }, n(size));
    }
    text
}

pub fn parts(scene: &Scene) -> Vec<Row> {
    let mut rows: Vec<Row> = Vec::new();
    let mut known: HashMap<String, usize> = HashMap::new();
    for ((part, shape), index) in scene.parts().zip(&scene.shape_of) {
        let name = part.id.rsplit('/').next().unwrap_or_default();
        let key = format!("{name} {index} {} {:?} {:?}", part.color, part.density, part.material);
        if let Some(i) = known.get(&key) {
            rows[*i].quantity += 1;
            rows[*i].ids.push(part.id.clone());
            continue;
        }
        known.insert(key, rows.len());
        let pipe = (&*part.op == "pipe").then(|| Pipe::read(&part.args).ok()).flatten().map(|p| p.measure());
        rows.push(Row {
            name: name.into(),
            shape: part.op.to_string(),
            description: describe(part, crate::num::sub(shape.stats.bounds[1], shape.stats.bounds[0]), pipe.as_ref()),
            quantity: 1,
            color: part.color.to_string(),
            length: pipe.map(|p| p.0),
            volume: shape.stats.volume,
            density: part.density,
            mass: part.density.map(|d| shape.stats.volume * d / 1e9),
            ids: vec![part.id.clone()],
        });
    }
    rows
}

/// Spreadsheets in many countries expect a decimal comma and semicolons.
pub fn csv(rows: &[Row], decimal_comma: bool) -> String {
    let separator = if decimal_comma { ';' } else { ',' };
    let local = |s: String| if decimal_comma { s.replace('.', ",") } else { s };
    let number = |v: Option<f64>, digits: usize| v.map_or(String::new(), |v| local(fixed(v, digits)));
    let cell = |v: &String| if v.contains([separator, '"', '\n']) { format!("\"{}\"", v.replace('"', "\"\"")) } else { v.clone() };
    let mut lines = vec![[
        "Part",
        "Quantity",
        "Shape",
        "Dimensions (mm)",
        "Pipe length each (mm)",
        "Volume each (cm3)",
        "Density (kg/m3)",
        "Mass each (kg)",
        "Mass total (kg)",
    ]
    .map(String::from)];
    lines.extend(rows.iter().map(|r| {
        [
            r.name.clone(),
            r.quantity.to_string(),
            r.shape.clone(),
            local(r.description.clone()),
            number(r.length, 1),
            number(Some(r.volume / 1000.0), 2),
            number(r.density, 0),
            number(r.mass, 3),
            number(r.mass.map(|m| m * r.quantity as f64), 3),
        ]
    }));
    let line = |cells: &[String; 9]| cells.iter().map(cell).collect::<Vec<_>>().join(&separator.to_string());
    format!("\u{feff}{}\r\n", lines.iter().map(line).collect::<Vec<_>>().join("\r\n"))
}
