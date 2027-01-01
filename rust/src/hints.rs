//! Repair suggestions. A hint never changes what is accepted; it only explains.
use crate::compiler::{Kind, Token};

pub fn usage(name: &str) -> Option<String> {
    let form = match name {
        "box" => "box(width, height, depth)",
        "cylinder" => "cylinder(radius, height, segments)",
        "tube" => "tube(outerRadius, innerRadius, height, segments)",
        "extrude" => "extrude(height, x1, z1, x2, z2, x3, z3, ...)",
        "lathe" => "lathe(segments, radius1, y1, radius2, y2, ...)",
        "loft" => "loft(segments, height, bottomRadius, topRadius, twist, layers)",
        "sphere" => "sphere(radius, segments)",
        "cone" => "cone(bottomRadius, topRadius, height, segments)",
        "pipe" => "pipe(outerRadius, innerRadius, bendRadius, segments, x1, y1, z1, x2, y2, z2, ...)",
        "hole" => "hole(radius, x, z, segments)",
        "holes" => "holes(i, count)(radius, x, z, segments)",
        "chamfer" => "chamfer(size)",
        "fillet" => "fillet(size, steps)",
        "material" => "material(metalness, roughness), or with opacity as a third value in 0.6",
        "glow" => "glow(strength)",
        "density" => "density(kilogramsPerCubicMetre)",
        "at" => "at(x, y, z)",
        "rotate" => "rotate(x, y, z)",
        "spin" => "spin(x, y, z)",
        _ => return None,
    };
    Some(format!("Write {form}."))
}

pub fn kind(expected: Kind, received: Kind) -> Option<&'static str> {
    Some(match (expected, received) {
        (Kind::Length, Kind::Scalar) => "Add a unit, for example 10mm.",
        (Kind::Angle, Kind::Scalar) => "Add a unit, for example 90deg.",
        (Kind::Scalar, Kind::Length) => "Remove the unit, or divide by 1mm.",
        (Kind::Scalar, Kind::Angle) => "Remove the unit, or divide by 1deg.",
        (Kind::Color, _) => "Write a color as #rrggbb.",
        (Kind::Bool, _) => "Compare two values, for example count > 2, or use true or false.",
        _ => return None,
    })
}

const CLAUSES: [&str; 11] = ["hole", "holes", "chamfer", "fillet", "color", "material", "glow", "density", "at", "rotate", "spin"];
const ORDER: &str = "Clauses come in this order: shape, holes or edge, color, material, glow, density, at, rotate, spin.";

pub fn syntax(expected: &str, next: &Token, previous: Option<&Token>) -> Option<String> {
    let clause = CLAUSES.contains(&&*next.raw);
    match expected {
        "color" => Some(if clause { ORDER } else { "Every part needs a color, for example: color #c9ced2" }.into()),
        ";" if clause => Some(ORDER.into()),
        ";" => Some(match previous {
            Some(p) if p.line < next.line => format!("End the statement with ';' on line {}.", p.line),
            _ => "End the statement with ';'.".into(),
        }),
        "scene" => Some("Start with: solidtext 0.6; scene Name { ... }".into()),
        _ => None,
    }
}

fn distance(a: &str, b: &str) -> usize {
    let b = b.as_bytes();
    let mut row: Vec<usize> = (0..=b.len()).collect();
    for (i, x) in a.bytes().enumerate() {
        let mut next = vec![i + 1];
        for (j, y) in b.iter().enumerate() {
            next.push((next[j] + 1).min(row[j + 1] + 1).min(row[j] + usize::from(x != *y)));
        }
        row = next;
    }
    row[b.len()]
}

/// Nearest known name, or nothing when no candidate is close enough.
pub fn nearest<'a>(name: &str, candidates: impl IntoIterator<Item = &'a str>) -> Option<String> {
    let limit = if name.len() < 4 { 1 } else { 2 };
    let lower = name.to_ascii_lowercase();
    let mut best: Option<(usize, &str)> = None;
    for candidate in candidates {
        let d = distance(&lower, &candidate.to_ascii_lowercase());
        if d <= limit && best.map_or(true, |(b, _)| d < b) {
            best = Some((d, candidate));
        }
    }
    best.map(|(_, c)| format!("Did you mean {c}?"))
}
