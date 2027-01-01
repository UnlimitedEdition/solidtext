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
        "revolve" => "revolve(segments, angle, radius1, y1, radius2, y2, radius3, y3, ...), a closed profile; fillet(radius) or chamfer(size) may follow a point",
        "thread" => "thread(radius, pitch, length, segments)",
        "spring" => "spring(radius, wireRadius, pitch, turns, segments)",
        "knurl" => "knurl(radius, height, pitch)",
        "sphere" => "sphere(radius, segments)",
        "cone" => "cone(bottomRadius, topRadius, height, segments)",
        "pipe" => "pipe(outerRadius, innerRadius, bendRadius, segments, x1, y1, z1, x2, y2, z2, ...)",
        "hole" => "hole(radius, x, z, segments)",
        "holes" => "holes(i, count)(radius, x, z, segments)",
        "holeX" => "holeX(radius, y, z, segments)",
        "holeZ" => "holeZ(radius, x, y, segments)",
        "holesX" => "holesX(i, count)(radius, y, z, segments)",
        "holesZ" => "holesZ(i, count)(radius, x, y, segments)",
        "cut" => "part NAME = cut { part body = ...; part tool = ...; } color #rrggbb; The first solid stays and the others are removed from it",
        "union" => "part NAME = union { part a = ...; part b = ...; } color #rrggbb; In 0.8 fillet(radius, steps) before color rounds the joints",
        "intersect" => "part NAME = intersect { part a = ...; part b = ...; } color #rrggbb;",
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

/// Shapes as other tools call them. Checked before spelling: `cube` is a box, not a mistyped tube.
pub fn foreign_shape<'a>(name: &str, mut known: impl Iterator<Item = &'a str>) -> Option<String> {
    let ours = match name {
        "cube" | "cuboid" | "block" | "rect" | "rectangle" => "box",
        "ball" => "sphere",
        "rod" | "disc" | "disk" | "circle" => "cylinder",
        "ring" => "tube",
        "polygon" | "prism" | "linear_extrude" => "extrude",
        "rotate_extrude" if known.any(|k| k == "revolve") => return usage("revolve"),
        "screw" | "bolt" | "helix" if known.any(|k| k == "thread") => return usage("thread"),
        "coil" => "spring",
        "revolve" | "rotate_extrude" => "lathe",
        _ => return None,
    };
    if known.any(|k| k == ours) {
        usage(ours)
    } else {
        None
    }
}

/// Words for cutting and joining, here and in other tools.
pub fn foreign_solid(name: &str, dialect: u8) -> Option<String> {
    let ours = match name {
        "difference" | "subtract" | "cut" => "cut",
        "union" | "fuse" => "union",
        "intersection" | "intersect" | "common" => "intersect",
        _ => return None,
    };
    if dialect >= 7 {
        return usage(ours);
    }
    Some(format!("Write solidtext 0.7; in the first line to use {ours}. For a round hole write hole(radius, x, z, segments) after the shape."))
}

pub fn foreign_unit(suffix: &str) -> Option<&'static str> {
    Some(match suffix {
        "in" | "inch" | "inches" => "Lengths are in mm, cm or m. One inch is 25.4mm.",
        "ft" | "feet" => "Lengths are in mm, cm or m. One foot is 304.8mm.",
        "px" | "pt" => "Lengths are in mm, cm or m.",
        "degrees" | "degree" => "Write degrees as deg, for example 90deg.",
        _ => return None,
    })
}

pub fn color_name(name: &str) -> Option<String> {
    let code = match name {
        "red" => "#ff0000",
        "green" => "#008000",
        "blue" => "#0000ff",
        "white" => "#ffffff",
        "black" => "#000000",
        "gray" | "grey" => "#808080",
        "yellow" => "#ffff00",
        "orange" => "#ffa500",
        "brown" => "#8b4513",
        "silver" => "#c0c0c0",
        _ => return None,
    };
    Some(format!("Colors have no names. Write {code} for {name}."))
}

fn foreign_clause(name: &str) -> Option<&'static str> {
    Some(match name {
        "translate" | "position" | "pos" | "move" => "Write at(x, y, z), after color.",
        "rotation" | "rot" => "Write rotate(x, y, z), after color and at.",
        "colour" => "Write color, for example: color #c9ced2",
        _ => return None,
    })
}

const CLAUSES: [&str; 15] =
    ["hole", "holes", "holeX", "holeZ", "holesX", "holesZ", "chamfer", "fillet", "color", "material", "glow", "density", "at", "rotate", "spin"];
const ORDER: &str = "Clauses come in this order: shape, holes or edge, color, material, glow, density, at, rotate, spin.";

pub fn syntax(expected: &str, next: &Token, previous: Option<&Token>) -> Option<String> {
    let clause = CLAUSES.contains(&&*next.raw);
    if let ("color" | ";", Some(hint)) = (expected, foreign_clause(&next.raw)) {
        return Some(hint.into());
    }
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
