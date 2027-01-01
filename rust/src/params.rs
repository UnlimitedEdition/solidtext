//! Change declared parameters in the source text, and nothing else.
use crate::compiler::{compile, Kind, Plan};
use crate::error::{Error, Result};

fn literal(text: &str, units: &[&str]) -> bool {
    let digits = text.strip_prefix(['-', '+']).unwrap_or(text);
    let end = digits.find(|c: char| !c.is_ascii_digit() && c != '.').unwrap_or(digits.len());
    let (number, unit) = digits.split_at(end);
    let mut pieces = number.split('.');
    let whole = |p: Option<&str>| p.is_some_and(|p| !p.is_empty());
    text.len() <= 80 && units.contains(&unit) && whole(pieces.next()) && pieces.next().map_or(true, |p| !p.is_empty()) && pieces.next().is_none()
}

/// The program with new values, such as `("width", "1600mm")`, and its plan.
pub fn patch(source: &str, changes: &[(String, String)]) -> Result<(String, Plan)> {
    let plan = compile(source)?;
    if changes.is_empty() {
        return Ok((source.into(), plan));
    }
    let mut edits = Vec::new();
    for (name, value) in changes {
        let Some(param) = plan.params.iter().find(|p| *p.name == **name) else {
            let known = plan.params.iter().map(|p| &*p.name).collect::<Vec<_>>().join(", ");
            return Err(Error::new("PARAM", format!("Unknown parameter {name}. Declared: {}.", if known.is_empty() { "none" } else { &known })));
        };
        if *value == param.raw {
            continue;
        }
        let before = &source[..param.start];
        let row = before.replace("\r\n", "\n").replace('\r', "\n");
        let column = row.rsplit('\n').next().unwrap_or_default().encode_utf16().count() as u32 + 1;
        let place = |message: String| Err(Error::new("PARAM", message).at(row.matches('\n').count() as u32 + 1, column));
        let (fits, form) = match param.value.kind {
            Kind::Length => (literal(value, &["mm", "cm", "m"]), "a number with mm, cm or m"),
            Kind::Angle => (literal(value, &["deg", "rad"]), "a number with deg or rad"),
            Kind::Bool => (value == "true" || value == "false", "true or false"),
            _ => (literal(value, &[""]), "a number without a unit"),
        };
        if !fits {
            return place(format!("Parameter {name} needs {form}."));
        }
        if param.raw.contains("//") || param.raw.contains(['\r', '\n']) {
            return place(format!("Cannot override {name}; its value has a comment or a line break. Edit the source instead."));
        }
        edits.retain(|(start, _, _)| *start != param.start);
        edits.push((param.start, param.end, value));
    }
    edits.sort_by_key(|e| std::cmp::Reverse(e.0));
    let mut text = source.to_string();
    for (start, end, value) in edits {
        text.replace_range(start..end, value);
    }
    let plan = compile(&text)?;
    Ok((text, plan))
}
