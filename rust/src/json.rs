//! The few JSON texts this crate writes.
use crate::bom::Row;
use crate::compiler::{Kind, Param, Part, Plan};
use crate::error::Error;
use crate::num::text;
use crate::scene::Scene;

pub fn quote(s: &str) -> String {
    let mut out = String::from("\"");
    for c in s.chars() {
        match c {
            '"' => out += "\\\"",
            '\\' => out += "\\\\",
            '\n' => out += "\\n",
            '\r' => out += "\\r",
            '\t' => out += "\\t",
            c if (c as u32) < 0x20 => out += &format!("\\u{:04x}", c as u32),
            c => out.push(c),
        }
    }
    out + "\""
}
pub fn numbers(v: &[f64]) -> String {
    format!("[{}]", v.iter().map(|x| text(*x)).collect::<Vec<_>>().join(","))
}
fn list<T>(items: &[T], form: impl Fn(&T) -> String) -> String {
    format!("[{}]", items.iter().map(form).collect::<Vec<_>>().join(","))
}
fn option(v: Option<f64>) -> String {
    v.map_or("null".into(), text)
}

pub fn error(e: &Error) -> String {
    let hint = e.hint.as_ref().map_or(String::new(), |h| format!(",\"hint\":{}", quote(h)));
    let fit = e.fit.map_or(String::new(), |(hole, radius)| format!(",\"fit\":{{\"hole\":{hole},\"radius\":{}}}", text(radius)));
    let place = e.place.as_ref().filter(|p| !p.solids.is_empty());
    let place = place.map_or(String::new(), |p| format!(",\"near\":{},\"solids\":{}", numbers(&p.at), list(&p.solids, |s| quote(s))));
    format!("{{\"code\":\"{}\",\"line\":{},\"column\":{},\"message\":{}{hint}{fit}{place}}}", e.code, e.line, e.column, quote(&e.message))
}

fn param(p: &Param) -> String {
    let value = if p.value.kind == Kind::Bool { (p.value.number != 0.0).to_string() } else { text(p.value.number) };
    format!("{{\"name\":{},\"kind\":\"{}\",\"value\":{value},\"raw\":{}", quote(&p.name), p.value.kind.name(), quote(&p.raw))
}

pub fn stats(scene: &Scene) -> String {
    let [low, high] = &scene.bounds;
    // Separate pieces of material in parts made by cut, union or intersect.
    let made: Vec<usize> = scene.parts().filter(|(p, _)| p.solids.is_some() || p.cross_holes.is_some()).map(|(_, s)| s.stats.bodies).collect();
    let pieces =
        if made.is_empty() { String::new() } else { format!("\"pieces\":{},", made.iter().sum::<usize>() + scene.plan.parts.len() - made.len()) };
    format!(
        "{{\"scene\":{},\"parts\":{},{pieces}\"triangles\":{},\"bounds\":[{},{}],\"volume\":{},\"parameters\":{}}}",
        quote(&scene.plan.scene),
        scene.plan.parts.len(),
        scene.triangles,
        numbers(low),
        numbers(high),
        text(scene.volume()),
        list(&scene.plan.params, |p| param(p) + "}")
    )
}

fn part(p: &Part) -> String {
    let moves = list(&p.transforms, |t| format!("{{\"at\":{},\"rotate\":{},\"spin\":{}}}", numbers(&t.at), numbers(&t.rotate), numbers(&t.spin)));
    let mut s = format!(
        "{{\"id\":{},\"op\":{},\"args\":{},\"color\":{},\"transforms\":{moves},\"line\":{},\"column\":{}",
        quote(&p.id),
        quote(&p.op),
        numbers(&p.args),
        quote(&p.color),
        p.line,
        p.column
    );
    if let Some(solids) = &p.solids {
        s += &format!(",\"solids\":{}", list(solids, |group| list(group, part)));
    }
    if let Some(holes) = &p.holes {
        s += &format!(",\"holes\":{}", list(holes, |h| numbers(h)));
    }
    if let Some(holes) = &p.cross_holes {
        s += &format!(
            ",\"crossHoles\":{}",
            list(holes, |(axis, h)| format!("{{\"axis\":\"{}\",\"hole\":{}}}", if *axis == 0 { "x" } else { "z" }, numbers(h)))
        );
    }
    if let Some(edge) = &p.edge {
        s += &format!(",\"edge\":{}", numbers(edge));
    }
    if let Some(material) = &p.material {
        s += &format!(",\"material\":{}", numbers(material));
    }
    if let Some(glow) = p.glow {
        s += &format!(",\"glow\":{}", text(glow));
    }
    if let Some(density) = p.density {
        s += &format!(",\"density\":{}", text(density));
    }
    s + "}"
}

/// The flat plan. Positions of parameters count UTF-16 units, as editors in a browser do.
pub fn plan(plan: &Plan, source: &str) -> String {
    let place = |at: usize| source[..at].encode_utf16().count();
    let params = list(&plan.params, |p| format!("{},\"start\":{},\"end\":{}}}", param(p), place(p.start), place(p.end)));
    let parts = list(&plan.parts, part);
    let scale = if plan.large { ",\"scale\":\"large\"" } else { "" };
    format!("{{\"version\":2,\"scene\":{},\"params\":{params},\"parts\":{parts}{scale}}}", quote(&plan.scene))
}

pub fn rows(rows: &[Row]) -> String {
    list(rows, |r| {
        format!(
            "{{\"name\":{},\"shape\":{},\"description\":{},\"quantity\":{},\"color\":{},\"length\":{},\"volume\":{},\"density\":{},\"mass\":{},\"ids\":{}}}",
            quote(&r.name), quote(&r.shape), quote(&r.description), r.quantity, quote(&r.color), option(r.length), text(r.volume), option(r.density), option(r.mass),
            list(&r.ids, |i| quote(i))
        )
    })
}
