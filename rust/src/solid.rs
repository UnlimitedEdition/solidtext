//! Parts that are made from other solids: cut, union, intersect, and holes
//! along X and Z. Solids are combined in the coordinates of the group they
//! share, so that a turned group does not disturb faces that should lie in one plane.
use crate::blend::{fillers, DEPTHS};
use crate::boolean::{body, bounds, combine, combine_along, overlap, Body, Bounds, Op, Tree, Work};
use crate::compiler::{Part, Transform};
use crate::error::{Error, Result};
use crate::faces::{beside_each_other, moved, tolerance, touching};
use crate::kernel;
use crate::mesh::{fail, inspect_solid, Mesh, Stats};
use crate::num::{add, cross, dot, sub, V3};
use crate::predicates::{orient, P2};
use crate::scene::{apply, rigid, signature};
use std::collections::HashSet;

/// A hole along X (axis 0) or Z (axis 2): radius, two centre coordinates, segments.
pub type CrossHole = (usize, [f64; 4]);

fn mesh_of(body: &Body) -> Mesh {
    Mesh { positions: body.points.clone(), indices: body.faces.iter().flatten().copied().collect() }
}

/// Distance between two segments, squared (after Ericson, "Real-Time Collision Detection").
fn gap([a, b]: [V3; 2], [c, d]: [V3; 2]) -> f64 {
    let (u, v, w) = (sub(b, a), sub(d, c), sub(a, c));
    let (uu, vv, uv, uw, vw) = (dot(u, u), dot(v, v), dot(u, v), dot(u, w), dot(v, w));
    let den = uu * vv - uv * uv;
    let mut s = if den > 1e-12 * uu * vv { ((uv * vw - uw * vv) / den).clamp(0.0, 1.0) } else { 0.0 };
    let mut t = (uv * s + vw) / vv;
    if !(0.0..=1.0).contains(&t) {
        t = t.clamp(0.0, 1.0);
        s = ((uv * t - uw) / uu).clamp(0.0, 1.0);
    }
    let d = sub(add(a, u, s), add(c, v, t));
    dot(d, d)
}

/// A surface can be closed and still meet itself: two edges on one line, or a
/// corner on a face. Parts of one flat face are checked when it is filled.
fn touches_itself(body: &Body, work: &mut Work) -> Result<bool> {
    let near = 0.5 * tolerance(&body.points);
    let wide = |[low, high]: Bounds| [low.map(|v| v - near), high.map(|v| v + near)];
    let at = |v: u32| body.points[v as usize];
    // The surface is closed, so every edge comes twice.
    let mut sides: Vec<([u32; 2], u32)> = Vec::with_capacity(3 * body.faces.len());
    for (t, plane) in body.faces.iter().zip(&body.plane) {
        sides.extend([(t[0], t[1]), (t[1], t[2]), (t[2], t[0])].map(|(a, b)| ([a.min(b), a.max(b)], *plane)));
    }
    sides.sort_unstable();
    let apart = |a: &[u32], b: &[u32]| !a.iter().any(|p| b.contains(p));
    let edges: Vec<([u32; 2], [u32; 2])> = sides.chunks_exact(2).filter(|p| p[0].1 != p[1].1).map(|p| (p[0].0, [p[0].1, p[1].1])).collect();
    // A corner lies on the same flat faces as its edges between them.
    let mut around: Vec<Vec<u32>> = vec![Vec::new(); body.points.len()];
    edges.iter().for_each(|(e, planes)| e.iter().for_each(|v| around[*v as usize].extend(planes)));
    let tree = Tree::new(edges.iter().map(|(e, _)| bounds(e.map(at))).collect());
    let mut found = Vec::new();
    for (i, (e, planes)) in edges.iter().enumerate() {
        found.clear();
        tree.query(&wide(bounds(e.map(at))), |j| found.push(j));
        work.pay(found.len())?;
        for (f, others) in found.iter().filter(|j| **j > i).map(|j| &edges[*j]) {
            if !e.iter().any(|v| f.contains(v)) && apart(planes, others) && gap(e.map(at), f.map(at)) < near * near {
                return Ok(true);
            }
        }
    }
    // A corner inside a face.
    let tree = Tree::new(body.faces.iter().map(|t| bounds(t.map(at))).collect());
    for (v, p) in body.points.iter().enumerate() {
        found.clear();
        tree.query(&wide([*p, *p]), |f| found.push(f));
        work.pay(found.len())?;
        for f in &found {
            let (plane, [a, b, c]) = (&body.planes[body.plane[*f] as usize], body.faces[*f].map(at));
            let over = |a: V3, b: V3| dot(cross(sub(b, a), sub(*p, a)), plane.n) > 0.0;
            if (dot(*p, plane.n) - plane.d).abs() < near
                && !body.faces[*f].contains(&(v as u32))
                && apart(&around[v], &[body.plane[*f]])
                && over(a, b)
                && over(b, c)
                && over(c, a)
            {
                return Ok(true);
            }
        }
    }
    Ok(false)
}

/// The closed surface is proven again after every step, and the amount of
/// material must be possible.
fn prove(op: Op, result: Body, volumes: [f64; 2], work: &mut Work) -> Result<Body> {
    let volume = inspect_solid(&mesh_of(&result)).map_err(|e| {
        if e.code == "G_LIMIT" {
            return e;
        }
        Error::new("G_SOLID", "The result is not one clean solid: it touches itself, or has a detail too thin to keep.")
            .hint(Some("Let the solids overlap a little more, or leave a gap between them."))
    })?;
    let ([a, b], v) = (volumes, volume.volume);
    let (low, high) = match op {
        Op::Union => (a.max(b), a + b),
        Op::Cut => (a - b, a),
        Op::Intersect => (0.0, a.min(b)),
    };
    let slack = 1e-4 * (a + b) + 1e-3;
    if v < low - slack || v > high + slack {
        return fail("G_SOLID", "These solids could not be combined.");
    }
    if touches_itself(&result, work)? {
        return Err(touching());
    }
    Ok(result)
}

fn volume(body: &Body) -> f64 {
    let at = |v: u32| sub(body.points[v as usize], body.points[0]);
    body.faces.iter().map(|t| dot(at(t[0]), cross(at(t[1]), at(t[2])))).sum::<f64>() / 6.0
}

fn step(op: Op, a: &Body, b: &Body, work: &mut Work) -> Result<Body> {
    let result = combine(op, a, b, work)?;
    if result.faces.is_empty() {
        return fail("G_SOLID", "Nothing is left of this part.");
    }
    prove(op, result, [volume(a), volume(b)], work)
}

fn around(b: &Body) -> Bounds {
    bounds(b.points.iter().copied())
}

/// Join neighbours in the list, then their results, until one is left.
fn halve(mut group: Vec<Body>, work: &mut Work) -> Result<Body> {
    while group.len() > 1 {
        let mut half = Vec::with_capacity(group.len().div_ceil(2));
        let mut list = group.into_iter();
        while let Some(a) = list.next() {
            half.push(match list.next() {
                Some(b) => step(Op::Union, &a, &b, work)?,
                None => a,
            });
        }
        group = half;
    }
    Ok(group.remove(0))
}

/// Two solids may touch along a line that a third one fills. Look for an order
/// in which every step is a clean solid.
fn any_order(mut group: Vec<Body>, work: &mut Work) -> Result<Body> {
    let mut problem = None;
    'next: while group.len() > 1 {
        for i in 0..group.len() {
            for j in i + 1..group.len() {
                if !overlap(&around(&group[i]), &around(&group[j])) {
                    continue;
                }
                match step(Op::Union, &group[i], &group[j], work) {
                    Ok(joined) => {
                        group.remove(j);
                        group[i] = joined;
                        continue 'next;
                    }
                    Err(e) if e.code == "G_LIMIT" => return Err(e),
                    Err(e) => problem = Some(e),
                }
            }
        }
        return Err(problem.unwrap_or_else(missed));
    }
    Ok(group.remove(0))
}

/// Join many solids. Those that are clearly apart are only listed together.
fn unite(bodies: Vec<Body>, work: &mut Work) -> Result<Body> {
    let boxes: Vec<Bounds> = bodies.iter().map(around).collect();
    work.pay(boxes.len() * boxes.len())?;
    // Number the clusters of boxes that overlap.
    let mut cluster: Vec<usize> = (0..boxes.len()).collect();
    for i in 0..boxes.len() {
        for j in 0..i {
            if cluster[i] != cluster[j] && overlap(&boxes[i], &boxes[j]) {
                let (from, to) = (cluster[i].max(cluster[j]), cluster[i].min(cluster[j]));
                cluster.iter_mut().filter(|c| **c == from).for_each(|c| *c = to);
            }
        }
    }
    let mut groups: Vec<Vec<Body>> = vec![Vec::new(); boxes.len()];
    bodies.into_iter().zip(cluster).for_each(|(b, c)| groups[c].push(b));
    let mut result: Option<Body> = None;
    for group in groups.into_iter().filter(|g| !g.is_empty()) {
        let one = match halve(group.clone(), work) {
            Err(e) if group.len() > 2 && e.code != "G_LIMIT" => any_order(group, work)?,
            other => other?,
        };
        result = Some(match result {
            Some(all) => beside_each_other(all, one),
            None => one,
        });
    }
    result.ok_or_else(|| Error::new("G_SOLID", "Nothing is left of this part."))
}

/// Close what a filler left open below itself. It covers the joint from the ball
/// down, so a closed hollow that was not there before can only be such a place.
fn fill_hollows(mut body: Body, before: &Body) -> Body {
    let mut above: Vec<u32> = (0..body.points.len() as u32).collect();
    fn top(above: &mut [u32], mut v: u32) -> u32 {
        while above[v as usize] != v {
            above[v as usize] = above[above[v as usize] as usize];
            v = above[v as usize];
        }
        v
    }
    for t in &body.faces {
        let a = top(&mut above, t[0]);
        for v in [t[1], t[2]] {
            let b = top(&mut above, v);
            above[b as usize] = a;
        }
    }
    let bits = |p: &V3| p.map(|v| (v + 0.0).to_bits());
    let old: HashSet<[u64; 3]> = before.points.iter().map(bits).collect();
    // Volume of each surface, and whether all its points were there before.
    let mut surfaces = vec![(0.0, true); body.points.len()];
    for t in &body.faces {
        let s = &mut surfaces[top(&mut above, t[0]) as usize];
        let [b, c] = [t[1], t[2]].map(|v| sub(body.points[v as usize], body.points[t[0] as usize]));
        let from = sub(body.points[t[0] as usize], body.points[0]);
        s.0 += dot(from, cross(b, c));
        s.1 &= t.iter().all(|v| old.contains(&bits(&body.points[*v as usize])));
    }
    let gone: Vec<bool> = body.faces.iter().map(|t| surfaces[top(&mut above, t[0]) as usize]).map(|(v, known)| v < 0.0 && !known).collect();
    if !gone.contains(&true) {
        return body;
    }
    let mut keep = gone.iter();
    body.faces.retain(|_| !keep.next().expect("one each"));
    let mut keep = gone.iter();
    body.plane.retain(|_| !keep.next().expect("one each"));
    let mut place = vec![u32::MAX; body.points.len()];
    let mut points = Vec::new();
    for v in body.faces.iter_mut().flatten() {
        let slot = &mut place[*v as usize];
        if *slot == u32::MAX {
            *slot = points.len() as u32;
            points.push(body.points[*v as usize]);
        }
        *v = *slot;
    }
    body.points = points;
    body
}

/// Join solids one after the other and round every joint between them.
fn blend(bodies: Vec<Body>, [radius, steps]: [f64; 2], work: &mut Work) -> Result<Body> {
    if !(0.01..=10_000.0).contains(&radius) || !(1.0..=16.0).contains(&steps) || steps.fract() != 0.0 {
        return fail("G_RANGE", "A joint fillet needs a radius of at least 0.01mm and 1 to 16 steps.");
    }
    let mut list = bodies.into_iter();
    let mut all = list.next().ok_or_else(missed)?;
    let mut rounded = false;
    for next in list {
        let mut seam = Vec::new();
        let sharp = combine_along(Op::Union, &all, &next, &mut seam, work)?;
        let mut joined = prove(Op::Union, sharp, [volume(&all), volume(&next)], work)?;
        let edge = [radius, steps];
        for (i, filler) in fillers(&all, &next, &seam, edge, DEPTHS[0], work)?.iter().enumerate() {
            let mut result = step(Op::Union, &joined, filler, work).map(|all| fill_hollows(all, &joined));
            for deep in &DEPTHS[1..] {
                if result.as_ref().err().map_or(true, |e| e.code == "G_LIMIT") {
                    break;
                }
                if let Some(other) = fillers(&all, &next, &seam, edge, *deep, work)?.get(i) {
                    result = step(Op::Union, &joined, other, work).map(|all| fill_hollows(all, &joined));
                }
            }
            joined = result.map_err(|e| {
                if e.code == "G_LIMIT" {
                    return e;
                }
                Error::new("G_SOLID", "This joint cannot be rounded with this radius.")
                    .hint(Some("Use a smaller fillet radius, or round fewer solids in one block."))
            })?;
            rounded = true;
        }
        all = joined;
    }
    if !rounded {
        return Err(Error::new("G_SOLID", "There is no joint to round between these solids.")
            .hint(Some("fillet after union rounds the inner corners where its statements meet.")));
    }
    Ok(all)
}

/// Remove many solids from one.
fn remove(base: Body, tools: Vec<Body>, work: &mut Work) -> Result<Body> {
    let near = around(&base);
    let tools: Vec<Body> = tools.into_iter().filter(|t| overlap(&around(t), &near)).collect();
    if tools.is_empty() {
        return Err(missed());
    }
    let before = volume(&base);
    // Tools may touch each other in ways that a single solid may not. Then they go one by one.
    let result = match unite(tools.clone(), work).and_then(|all| step(Op::Cut, &base, &all, work)) {
        Ok(result) => result,
        Err(e) if tools.len() == 1 || e.code == "G_LIMIT" => return Err(e),
        Err(_) => one_by_one(base, tools, work)?,
    };
    if before - volume(&result) <= 1e-9 * before {
        return Err(missed());
    }
    Ok(result)
}

/// Remove tools one at a time, and try again later with those that do not work yet.
fn one_by_one(mut base: Body, mut tools: Vec<Body>, work: &mut Work) -> Result<Body> {
    while !tools.is_empty() {
        let mut later = Vec::new();
        let mut problem = None;
        let count = tools.len();
        for tool in tools {
            match step(Op::Cut, &base, &tool, work) {
                Ok(left) => base = left,
                Err(e) if e.code == "G_LIMIT" => return Err(e),
                Err(e) => {
                    problem = Some(e);
                    later.push(tool);
                }
            }
        }
        if let (true, Some(e)) = (later.len() == count, problem) {
            return Err(e);
        }
        tools = later;
    }
    Ok(base)
}

fn missed() -> Error {
    Error::new("G_SOLID", "Nothing was cut: no solid after the first one reaches into it.")
        .hint(Some("Check at(...) and the sizes of the solids to remove."))
}

fn place(body: Body, t: &Transform) -> Body {
    if *t == Transform::default() {
        return body;
    }
    let m = rigid(t, 0.0);
    moved(body, |p| apply(&m, p))
}

/// Join leaves that share groups inside those groups, from the innermost out.
/// Solids that do not join cleanly yet are handed on one by one, because a solid
/// outside the group may fill the place where they only touch.
fn assemble(parts: &[Part], level: usize, work: &mut Work) -> Result<Vec<Body>> {
    let mut bodies = Vec::new();
    let mut from = 0;
    while from < parts.len() {
        let first = &parts[from].transforms;
        let mut to = from + 1;
        if first.len() > level + 1 {
            while to < parts.len() && parts[to].transforms.len() > level + 1 && parts[to].transforms[level] == first[level] {
                to += 1;
            }
            let inner = assemble(&parts[from..to], level + 1, work)?;
            bodies.extend(inner.into_iter().map(|b| place(b, &first[level])));
        } else {
            let one =
                solid(&parts[from], work).map_err(|e| if e.line == 1 && e.column == 1 { e.at(parts[from].line, parts[from].column) } else { e })?;
            bodies.push(place(one, &first[level]));
        }
        from = to;
    }
    match unite(bodies.clone(), work) {
        Err(e) if e.code == "G_LIMIT" => Err(e),
        Err(_) => Ok(bodies),
        Ok(one) => Ok(vec![one]),
    }
}

/// A round bar along X or Z through everything.
fn bar(axis: usize, [r, a, b, sides]: [f64; 4], [low, high]: &Bounds) -> Result<Mesh> {
    let length = high[axis] - low[axis] + 2.0;
    let middle = (high[axis] + low[axis]) / 2.0;
    let (mut mesh, _) = kernel::make("cylinder", &[r, length, sides], None, None)?;
    for p in &mut mesh.positions {
        // Both are turns, not mirrors, so the surface still faces outward.
        *p = if axis == 0 { [p[1] + middle, p[2] + a, p[0] + b] } else { [p[2] + a, p[0] + b, p[1] + middle] };
    }
    Ok(mesh)
}

/// Every corner of the hole must lie over material, seen along the hole.
fn check_clearance(base: &Body, number: usize, axis: usize, [r, a, b, sides]: [f64; 4], work: &mut Work) -> Result<()> {
    let (u, v) = if axis == 0 { (1, 2) } else { (0, 1) };
    let flat = |p: &V3| -> P2 { [p[u], p[v]] };
    work.pay(base.faces.len() * sides as usize / 8)?;
    let covered = |q: P2| {
        base.faces.iter().any(|t| {
            let [x, y, z] = t.map(|i| flat(&base.points[i as usize]));
            let s = [orient(x, y, q), orient(y, z, q), orient(z, x, q)];
            (s.iter().all(|s| *s >= 0) || s.iter().all(|s| *s <= 0)) && orient(x, y, z) != 0
        })
    };
    let wide = r + 1e-3;
    let inside = (0..sides as usize).all(|i| {
        let angle = i as f64 / sides * std::f64::consts::TAU;
        covered([a + wide * libm::cos(angle), b + wide * libm::sin(angle)])
    });
    if inside {
        return Ok(());
    }
    let name = if axis == 0 { "X" } else { "Z" };
    let hint = format!(
        "Use a smaller radius or move the hole. For an open notch use cut {{ ... }}. hole{name} takes the radius, then {}.",
        if axis == 0 { "y and z" } else { "x and y" }
    );
    Err(Error::new("G_PROFILE", format!("Hole {number} along {name} crosses or touches the outline.")).hint(Some(hint)))
}

fn drill(base: Body, holes: &[CrossHole], work: &mut Work) -> Result<Body> {
    let space = around(&base);
    let mut tools = Vec::new();
    for (number, (axis, hole)) in holes.iter().enumerate() {
        let mesh = bar(*axis, *hole, &space)?;
        check_clearance(&base, number, *axis, *hole, work)?;
        tools.push(body(&mesh.positions, &mesh.indices)?);
    }
    remove(base, tools, work)
}

/// The solid of one part in its own coordinates, made once for equal parts.
fn solid(part: &Part, work: &mut Work) -> Result<Body> {
    let key = signature(part);
    if let Some((body, cost)) = work.memory.find(&key) {
        work.pay(cost as usize)?;
        return Ok(body);
    }
    let before = work.left;
    let made = build(part, work)?;
    work.memory.keep(key, &made, before - work.left);
    Ok(made)
}

fn build(part: &Part, work: &mut Work) -> Result<Body> {
    let base = match &part.solids {
        None if part.op.starts_with("asset") => return Err(Error::new("K3_ASSET", "Imported meshes are not available here.")),
        None => {
            let (mesh, _) = kernel::make(&part.op, &part.args, part.holes.as_deref(), part.edge)?;
            work.pay(6 * mesh.indices.len())?;
            body(&mesh.positions, &mesh.indices)?
        }
        Some(groups) => {
            let mut bodies = groups.iter().map(|g| assemble(g, 0, work)).collect::<Result<Vec<_>>>()?;
            match &*part.op {
                "union" => match part.edge {
                    None => unite(bodies.concat(), work)?,
                    Some(edge) => {
                        let bodies = bodies.into_iter().map(|b| unite(b, work)).collect::<Result<Vec<_>>>()?;
                        blend(bodies, edge, work)?
                    }
                },
                "cut" => {
                    let base = unite(bodies.remove(0), work)?;
                    remove(base, bodies.concat(), work)?
                }
                _ => {
                    let mut all = unite(bodies.remove(0), work)?;
                    for next in bodies {
                        let next = unite(next, work)?;
                        all = step(Op::Intersect, &all, &next, work)?;
                    }
                    all
                }
            }
        }
    };
    match &part.cross_holes {
        Some(holes) => drill(base, holes, work),
        None => Ok(base),
    }
}

/// Build a part that is made from other solids, and prove that it is closed.
pub fn make(part: &Part, work: &mut Work) -> Result<(Mesh, Stats)> {
    let mesh = mesh_of(&solid(part, work)?);
    let stats = inspect_solid(&mesh)?;
    Ok((mesh, stats))
}
