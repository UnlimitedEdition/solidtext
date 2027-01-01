//! cut, union and intersect of two closed solids.
//!
//! The method follows Julian Smith, "Towards robust inexact geometric
//! computation" (2009). Every question is reduced to comparing two numbers
//! along one axis, and every answer is used wherever the same question appears.
//! Rounding can then move a point a little, but it cannot open the surface.
//!
//! Equal numbers are decided as if the first solid were slightly larger (union)
//! or slightly smaller (cut, intersect). Faces that lie in one plane therefore
//! join without a seam, and a tool that is flush with a face leaves no skin.
use crate::error::Result;
use crate::faces::{tidy, Edge};
use crate::mesh::{fail, Map};
use crate::num::{add, cross, dot, hypot, sub, unit, V3};
use std::collections::{BTreeMap, HashMap};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Op {
    Union,
    Cut,
    Intersect,
}

/// A flat face: outward normal and distance from the origin.
#[derive(Debug, Clone, Copy)]
pub struct Plane {
    pub n: V3,
    pub d: f64,
}

/// A closed solid whose triangles remember the flat face they belong to.
#[derive(Debug, Clone, Default)]
pub struct Body {
    pub points: Vec<V3>,
    pub faces: Vec<[u32; 3]>,
    pub plane: Vec<u32>,
    pub planes: Vec<Plane>,
}

pub type Bounds = [V3; 2];
pub fn bounds(points: impl IntoIterator<Item = V3>) -> Bounds {
    let start = [[f64::INFINITY; 3], [f64::NEG_INFINITY; 3]];
    let less = |a: f64, b: f64| if b < a { b } else { a };
    let more = |a: f64, b: f64| if b > a { b } else { a };
    points
        .into_iter()
        .fold(start, |[l, h], p| [[less(l[0], p[0]), less(l[1], p[1]), less(l[2], p[2])], [more(h[0], p[0]), more(h[1], p[1]), more(h[2], p[2])]])
}
pub fn overlap(a: &Bounds, b: &Bounds) -> bool {
    let on = |i: usize| (a[0][i] <= b[1][i]) & (b[0][i] <= a[1][i]);
    on(0) & on(1) & on(2)
}

/// The name of a shape and all its numbers.
pub type Key = (String, Vec<u64>);

/// Finished solids with the work they took. Taking one from here costs the same
/// work again, so what a program gives never depends on what was built before.
#[derive(Default)]
pub struct Memory {
    solids: HashMap<Key, Made>,
    round: u64,
}
struct Made {
    body: Body,
    work: u64,
    round: u64,
}
impl Memory {
    pub fn find(&mut self, key: &Key) -> Option<(Body, u64)> {
        let made = self.solids.get_mut(key)?;
        made.round = self.round;
        Some((made.body.clone(), made.work))
    }
    pub fn keep(&mut self, key: Key, body: &Body, work: u64) {
        self.solids.insert(key, Made { body: body.clone(), work, round: self.round });
    }
    /// After a scene, forget what it did not use. After a mistake keep the rest
    /// too, because the next text is probably the corrected one.
    pub fn end_round(&mut self, complete: bool) {
        let size: usize = self.solids.values().map(|m| m.body.faces.len()).sum();
        if complete || size > 500_000 {
            self.solids.retain(|_, m| m.round == self.round);
        }
        self.round += 1;
    }
}

/// How many pairs of an edge and a face one scene may compare.
pub struct Work {
    pub left: u64,
    /// Solids that were made before, so that equal ones are not made again.
    pub memory: Memory,
}
impl Work {
    pub fn pay(&mut self, amount: usize) -> Result<()> {
        match self.left.checked_sub(amount as u64) {
            Some(left) => self.left = left,
            None => return fail("G_LIMIT", "Too much cutting and joining in one scene. Use fewer solids or fewer segments."),
        }
        Ok(())
    }
}

/// Boxes of a leaf, and nodes under one node of the next level.
const FAN: usize = 4;

/// Boxes around faces, sorted so that neighbours in space are neighbours in the
/// list. Every level holds one box around each four of the level below.
pub struct Tree {
    order: Vec<u32>,
    levels: Vec<Vec<Bounds>>,
}

/// Spread the lowest ten bits, with two free places after each.
fn spread(v: u64) -> u64 {
    let v = (v | v << 16) & 0x0300_00FF;
    let v = (v | v << 8) & 0x0300_F00F;
    let v = (v | v << 4) & 0x030C_30C3;
    (v | v << 2) & 0x0924_9249
}

impl Tree {
    pub fn new(boxes: Vec<Bounds>) -> Self {
        let middle = |b: &Bounds| -> V3 { std::array::from_fn(|i| b[0][i] + b[1][i]) };
        let [low, high] = bounds(boxes.iter().map(middle));
        let scale: V3 = std::array::from_fn(|i| if high[i] > low[i] { 1023.0 / (high[i] - low[i]) } else { 0.0 });
        let place = |b: &Bounds| {
            let m = middle(b);
            (0..3).fold(0, |code, i| code | spread(((m[i] - low[i]) * scale[i]) as u64) << i)
        };
        let mut keys: Vec<u64> = boxes.iter().enumerate().map(|(i, b)| place(b) << 32 | i as u64).collect();
        keys.sort_unstable();
        let order: Vec<u32> = keys.into_iter().map(|k| k as u32).collect();
        let mut levels = vec![order.iter().map(|i| boxes[*i as usize]).collect::<Vec<_>>()];
        while levels[levels.len() - 1].len() > FAN {
            let above = levels[levels.len() - 1].chunks(FAN).map(|c| bounds(c.iter().flatten().copied())).collect();
            levels.push(above);
        }
        Tree { order, levels }
    }
    pub fn query(&self, target: &Bounds, mut found: impl FnMut(usize)) {
        self.visit(self.levels.len() - 1, 0, target, &mut found);
    }
    /// Look at four boxes of one level, and below those that the target reaches.
    fn visit(&self, level: usize, from: usize, target: &Bounds, found: &mut impl FnMut(usize)) {
        let boxes = &self.levels[level];
        for i in from..boxes.len().min(from + FAN) {
            if overlap(&boxes[i], target) {
                if level == 0 {
                    found(self.order[i] as usize);
                } else {
                    self.visit(level - 1, i * FAN, target, found);
                }
            }
        }
    }
}

/// Edges once each, with the faces on both sides, and the edges of each face.
struct Net<'a> {
    body: &'a Body,
    /// From, to, the face where it runs this way, and the face where it runs back.
    edges: Vec<[u32; 4]>,
    /// Edge numbers of a face, and whether the face follows their direction.
    sides: Vec<[(u32, bool); 3]>,
}

impl<'a> Net<'a> {
    fn new(body: &'a Body) -> Result<Self> {
        let mut known: Map<u64, u32> = Map::default();
        let mut edges: Vec<[u32; 4]> = Vec::with_capacity(body.faces.len() * 3 / 2);
        let mut sides = vec![[(0, false); 3]; body.faces.len()];
        for (f, t) in body.faces.iter().enumerate() {
            for k in 0..3 {
                let (a, b) = (t[k], t[(k + 1) % 3]);
                let (forward, low, high) = (a < b, a.min(b), a.max(b));
                let id = *known.entry(u64::from(low) << 32 | u64::from(high)).or_insert_with(|| {
                    edges.push([low, high, u32::MAX, u32::MAX]);
                    edges.len() as u32 - 1
                });
                edges[id as usize][if forward { 2 } else { 3 }] = f as u32;
                sides[f][k] = (id, forward);
            }
        }
        if edges.iter().any(|e| e[2] == u32::MAX || e[3] == u32::MAX) {
            return fail("G_MESH", "Open boundary edge.");
        }
        Ok(Net { body, edges, sides })
    }
    fn face_box(&self, f: usize) -> Bounds {
        bounds(self.body.faces[f].map(|v| self.body.points[v as usize]))
    }
    fn end(&self, edge: usize, k: usize) -> (usize, V3) {
        let v = self.edges[edge][k] as usize;
        (v, self.body.points[v])
    }
}

/// Direction in which each point of the first solid would move if it grew.
fn growth(body: &Body, sign: f64) -> Vec<V3> {
    let mut sums = vec![[0.0; 3]; body.points.len()];
    for (t, plane) in body.faces.iter().zip(&body.plane) {
        for k in 0..3 {
            let [o, a, b] = [0, 1, 2].map(|i| body.points[t[(k + i) % 3] as usize]);
            let (u, v) = (sub(a, o), sub(b, o));
            let angle = libm::atan2(hypot(&cross(u, v)), dot(u, v));
            let sum = &mut sums[t[k] as usize];
            *sum = add(*sum, body.planes[*plane as usize].n, angle);
        }
    }
    let tidy = |v: f64| if v.abs() < 1e-9 { 0.0 } else { sign * v };
    sums.into_iter().map(|s| s.map(tidy)).collect()
}

/// Is p before q on one axis? An exact tie goes by the growth of the first solid.
fn before(p: f64, q: f64, growth: f64) -> bool {
    if p == q {
        growth < 0.0
    } else {
        p < q
    }
}

fn within(v: f64, a: f64, b: f64) -> f64 {
    v.max(a.min(b)).min(a.max(b))
}

/// The point of a segment at a place on its first axis: the other coordinates.
fn along(l: V3, r: V3, x: f64) -> [f64; 2] {
    let (dl, dr) = (x - l[0], x - r[0]);
    let left = dl.abs() < dr.abs();
    let t = (if left { dl } else { dr }) / (r[0] - l[0]);
    if !t.is_finite() {
        return [l[1], l[2]];
    }
    [1, 2].map(|i| within((if left { l[i] } else { r[i] }) + t * (r[i] - l[i]), l[i], r[i]))
}

/// Two segments over the same range of the first axis that cross on the second:
/// first and second coordinate, and the third one on each segment.
fn meet(al: V3, ar: V3, bl: V3, br: V3) -> [f64; 4] {
    let (dl, dr) = (bl[1] - al[1], br[1] - ar[1]);
    let left = dl.abs() < dr.abs();
    let t = (if left { dl } else { dr }) / (dl - dr);
    let t = if t.is_finite() { t } else { 0.0 };
    let (a, b) = if left { (al, bl) } else { (ar, br) };
    let on = |from: V3, l: V3, r: V3, i: usize| within(from[i] + t * (r[i] - l[i]), l[i], r[i]);
    let flatter = (ar[1] - al[1]).abs() < (br[1] - bl[1]).abs();
    [on(a, al, ar, 0), if flatter { on(a, al, ar, 1) } else { on(b, bl, br, 1) }, on(a, al, ar, 2), on(b, bl, br, 2)]
}

/// Keeps the two places between which a yes-or-no answer changes.
struct Change<T> {
    pair: [Option<T>; 2],
    last: bool,
}
impl<T> Change<T> {
    fn new() -> Self {
        Change { pair: [None, None], last: false }
    }
    fn see(&mut self, yes: bool, value: T) {
        if self.pair[0].is_none() {
            self.pair[0] = Some(value);
            self.last = yes;
        } else if self.pair[1].is_none() && yes != self.last {
            self.pair[1] = Some(value);
            self.last = yes;
        }
    }
    fn both(self) -> Option<(T, T)> {
        let [a, b] = self.pair;
        a.zip(b)
    }
}

fn distance(a: V3, b: V3) -> f64 {
    let d = sub(a, b);
    dot(d, d)
}
fn swap(p: V3) -> V3 {
    [p[0], p[2], p[1]]
}

/// The two solids and the rule for ties. `turned` asks about points and edges
/// of the second solid against the first; comparisons stay first against second.
struct Pair<'a> {
    p: &'a Net<'a>,
    q: &'a Net<'a>,
    growth: Vec<V3>,
}

impl Pair<'_> {
    fn nets(&self, turned: bool) -> (&Net<'_>, &Net<'_>) {
        if turned {
            (self.q, self.p)
        } else {
            (self.p, self.q)
        }
    }

    /// Does the point lie below the edge in the X,Y view? Also where the edge passes its x.
    fn point_edge(&self, v: usize, edge: usize, turned: bool) -> (i32, Option<[f64; 2]>) {
        let (from, to) = self.nets(turned);
        let point = from.body.points[v];
        let ((a, start), (b, end)) = (to.end(edge, 0), to.end(edge, 1));
        let g = |v: usize| self.growth[v];
        let s = if turned {
            i32::from(before(start[0], point[0], g(a)[0])) - i32::from(before(end[0], point[0], g(b)[0]))
        } else {
            i32::from(before(point[0], end[0], g(v)[0])) - i32::from(before(point[0], start[0], g(v)[0]))
        };
        if s == 0 {
            return (0, None);
        }
        let yz = along(start, end, point[0]);
        let yes = if turned {
            let near = if distance(point, start) < distance(point, end) { a } else { b };
            before(yz[0], point[1], g(near)[1])
        } else {
            before(point[1], yz[0], g(v)[1])
        };
        (if yes { s } else { 0 }, Some(yz))
    }

    /// Does edge p cross edge q in the X,Y view, with p below? Also the place: x, y, and z on each.
    fn edge_edge(&self, p: usize, q: usize) -> (i32, Option<[f64; 4]>) {
        let mut s = 0;
        let mut change = Change::new();
        for (edge, other, turned) in [(p, q, false), (q, p, true)] {
            let (from, _) = self.nets(turned);
            for k in 0..2 {
                let (v, point) = from.end(edge, k);
                let (yes, yz) = self.point_edge(v, other, turned);
                if let Some([y, z]) = yz {
                    s += if k == 0 { -yes } else { yes };
                    let on = [point[0], y, z];
                    change.see(yes != 0, if turned { (on, point) } else { (point, on) });
                }
            }
        }
        let Some(((pl, ql), (pr, qr))) = change.both().filter(|_| s != 0) else { return (0, None) };
        let place = meet(pl, pr, ql, qr);
        let ((a, start), (b, end)) = (self.p.end(p, 0), self.p.end(p, 1));
        let here = [place[0], place[1], place[2]];
        let near = if distance(start, here) < distance(end, here) { a } else { b };
        (if before(place[2], place[3], self.growth[near][2]) { s } else { 0 }, Some(place))
    }

    /// Is the point below the face (above, when turned)? Also the height of the face there.
    fn point_face(&self, v: usize, face: usize, turned: bool) -> (i32, Option<f64>) {
        let (from, to) = self.nets(turned);
        let point = from.body.points[v];
        let mut s = 0;
        let mut change = Change::new();
        for (edge, forward) in to.sides[face] {
            let (yes, yz) = self.point_edge(v, edge as usize, turned);
            if let Some([y, z]) = yz {
                s += if forward == turned { yes } else { -yes };
                change.see(yes != 0, [y, z, z]);
            }
        }
        let Some((l, r)) = change.both().filter(|_| s != 0) else { return (0, None) };
        let z = along(l, r, point[1])[0];
        let yes = if turned {
            let corners = to.body.faces[face].map(|c| c as usize);
            let far = |c: usize| distance(point, to.body.points[c]);
            let near = corners.into_iter().fold(corners[0], |best, c| if far(c) < far(best) { c } else { best });
            before(z, point[2], self.growth[near][2])
        } else {
            before(point[2], z, self.growth[v][2])
        };
        (if yes { s } else { 0 }, Some(z))
    }

    /// Does the edge pass through the face, in which direction, and where?
    fn edge_face(&self, edge: usize, face: usize, turned: bool) -> Option<(i32, V3)> {
        let (from, to) = self.nets(turned);
        let mut x = 0;
        // Pairs of places with the same x and y: one on the edge, one on the face.
        let mut change = Change::new();
        for k in 0..2 {
            let (v, point) = from.end(edge, k);
            let (s, z) = self.point_face(v, face, turned);
            if let Some(z) = z {
                x += if (k == 0) != turned { s } else { -s };
                change.see(s != 0, (swap(point), [point[0], z, point[1]]));
            }
        }
        for (side, forward) in to.sides[face] {
            let (s, place) = if turned { self.edge_edge(side as usize, edge) } else { self.edge_edge(edge, side as usize) };
            if let Some([px, py, zp, zq]) = place {
                x -= if forward { s } else { -s };
                let (own, other) = if turned { (zq, zp) } else { (zp, zq) };
                change.see(s != 0, ([px, own, py], [px, other, py]));
            }
        }
        let ((al, bl), (ar, br)) = change.both().filter(|_| x != 0)?;
        let [px, pz, py, _] = meet(al, ar, bl, br);
        Some((x, [px, py, pz]))
    }

    /// How many times the other solid is wrapped around each point.
    fn wraps(&self, tree: &Tree, turned: bool, work: &mut Work) -> Result<Vec<i32>> {
        let (from, _) = self.nets(turned);
        let mut result = Vec::with_capacity(from.body.points.len());
        let mut candidates = Vec::new();
        for (v, [x, y, _]) in from.body.points.iter().enumerate() {
            candidates.clear();
            tree.query(&[[*x, *y, f64::NEG_INFINITY], [*x, *y, f64::INFINITY]], |f| candidates.push(f));
            work.pay(candidates.len() + 1)?;
            let sum: i32 = candidates.iter().map(|f| self.point_face(v, *f, turned).0).sum();
            result.push(if turned { -sum } else { sum });
        }
        Ok(result)
    }

    fn crossings(&self, tree: &Tree, turned: bool, work: &mut Work) -> Result<Vec<(usize, usize, i32, V3)>> {
        let (from, _) = self.nets(turned);
        let mut result = Vec::new();
        let mut candidates = Vec::new();
        for e in 0..from.edges.len() {
            candidates.clear();
            tree.query(&bounds([from.end(e, 0).1, from.end(e, 1).1]), |f| candidates.push(f));
            work.pay(candidates.len() + 1)?;
            candidates.sort_unstable();
            result.extend(candidates.iter().filter_map(|f| self.edge_face(e, *f, turned).map(|(x, at)| (e, *f, x, at))));
        }
        Ok(result)
    }
}

/// A point on an edge of the result: where on it, which point, and whether the edge starts there.
type Stop = (f64, u32, bool);

/// Starts and ends along one line, joined in order.
fn join(mut stops: Vec<Stop>, mut piece: impl FnMut(u32, u32)) -> Result<()> {
    stops.sort_by(|a, b| a.0.total_cmp(&b.0).then(a.1.cmp(&b.1)));
    let (starts, ends): (Vec<Stop>, Vec<Stop>) = stops.into_iter().partition(|s| s.2);
    if starts.len() != ends.len() {
        return fail("G_SOLID", "These solids could not be combined.");
    }
    starts.iter().zip(&ends).for_each(|(a, b)| piece(a.1, b.1));
    Ok(())
}

/// A piece of the line where the faces of two solids meet, with both outward normals.
#[derive(Debug, Clone, Copy)]
pub struct Seam {
    pub ends: [V3; 2],
    pub normals: [V3; 2],
}

/// Combine two solids. The result may be empty.
pub fn combine(op: Op, p: &Body, q: &Body, work: &mut Work) -> Result<Body> {
    combine_along(op, p, q, &mut Vec::new(), work)
}

/// The same, and tell where the two solids meet.
pub fn combine_along(op: Op, p: &Body, q: &Body, seam: &mut Vec<Seam>, work: &mut Work) -> Result<Body> {
    work.pay(12 * (p.faces.len() + q.faces.len()))?;
    let (first, second) = (Net::new(p)?, Net::new(q)?);
    let pair = Pair { p: &first, q: &second, growth: growth(p, if op == Op::Union { 1.0 } else { -1.0 }) };
    let tree = |net: &Net| Tree::new((0..net.body.faces.len()).map(|f| net.face_box(f)).collect());
    let trees = [tree(&second), tree(&first)];

    // Which points stay, and which way the surface around them faces: 1, 0 or -1.
    let (base, other, sign) = match op {
        Op::Union => (1, 1, -1),
        Op::Cut => (1, 0, -1),
        Op::Intersect => (0, 0, 1),
    };
    let mut points: Vec<V3> = Vec::new();
    let mut edges: Vec<Edge> = Vec::new();
    // Stops on the line where two faces meet, by face of the first and the second solid.
    let mut lines: BTreeMap<(u32, u32), Vec<(u32, bool)>> = BTreeMap::new();
    for turned in [false, true] {
        let (net, _) = pair.nets(turned);
        let shift = if turned { p.planes.len() as u32 } else { 0 };
        let plane = |f: u32| net.body.plane[f as usize] + shift;
        let keep: Vec<i32> =
            pair.wraps(&trees[usize::from(turned)], turned, work)?.iter().map(|w| if turned { other } else { base } + sign * w).collect();
        if keep.iter().any(|k| k.abs() > 1) {
            return fail("G_SOLID", "One of these solids crosses itself, so its inside is not clear.");
        }
        let mut place = vec![u32::MAX; keep.len()];
        for (v, k) in keep.iter().enumerate().filter(|(_, k)| **k != 0) {
            debug_assert!(k.abs() == 1);
            place[v] = points.len() as u32;
            points.push(net.body.points[v]);
        }
        let mut stops: Vec<Vec<Stop>> = vec![Vec::new(); net.edges.len()];
        for (e, f, x, at) in pair.crossings(&trees[usize::from(turned)], turned, work)? {
            let inclusion = sign * x;
            if inclusion.abs() != 1 {
                return fail("G_SOLID", "These solids could not be combined.");
            }
            let id = points.len() as u32;
            points.push(at.map(grid));
            let start = inclusion < 0;
            let [_, _, left, right] = net.edges[e];
            stops[e].push((0.0, id, start));
            for (own, flag) in [(right, start != turned), (left, start == turned)] {
                let key = if turned { (f as u32, own) } else { (own, f as u32) };
                lines.entry(key).or_default().push((id, flag));
            }
        }
        for (e, mut list) in stops.into_iter().enumerate() {
            let [a, b, left, right] = net.edges[e];
            let (ka, kb) = (keep[a as usize], keep[b as usize]);
            if list.is_empty() {
                let (a, b) = (place[a as usize], place[b as usize]);
                match ka {
                    1 => edges.push(Edge { a, b, left: plane(left), right: plane(right) }),
                    -1 => edges.push(Edge { a: b, b: a, left: plane(left), right: plane(right) }),
                    _ => {}
                }
                continue;
            }
            if ka != 0 {
                list.push((0.0, place[a as usize], ka > 0));
            }
            if kb != 0 {
                list.push((0.0, place[b as usize], kb < 0));
            }
            let way = sub(net.end(e, 1).1, net.end(e, 0).1);
            list.iter_mut().for_each(|s| s.0 = dot(points[s.1 as usize], way));
            join(list, |a, b| edges.push(Edge { a, b, left: plane(left), right: plane(right) }))?;
        }
    }
    for ((f, g), ids) in lines {
        let [low, high] = bounds(ids.iter().map(|(i, _)| points[*i as usize]));
        let axis = (0..3).fold(0, |best, i| if high[i] - low[i] > high[best] - low[best] { i } else { best });
        let stops = ids.iter().map(|(i, start)| (points[*i as usize][axis], *i, *start)).collect();
        let (left, right) = (p.plane[f as usize], q.plane[g as usize] + p.planes.len() as u32);
        let normals = [p.planes[left as usize].n, q.planes[q.plane[g as usize] as usize].n];
        join(stops, |a, b| {
            edges.push(Edge { a, b, left, right });
            seam.push(Seam { ends: [points[a as usize], points[b as usize]], normals });
        })?;
    }
    let back = |plane: &Plane| if op == Op::Cut { Plane { n: plane.n.map(|v| -v), d: -plane.d } } else { *plane };
    let planes = p.planes.iter().copied().chain(q.planes.iter().map(back)).collect();
    tidy(points, edges, planes)
}

/// Points are kept on a grid of a millionth of a millimetre, so that the same
/// place reached by two ways is the same number.
pub fn grid(v: f64) -> f64 {
    let scaled = v * 1e6;
    let low = scaled.floor();
    (if scaled - low >= 0.5 { low + 1.0 } else { low }) / 1e6 + 0.0
}

/// Group the triangles of a checked mesh into flat faces, largest first.
pub fn body(positions: &[V3], indices: &[u32]) -> Result<Body> {
    let points: Vec<V3> = positions.iter().map(|p| p.map(grid)).collect();
    let faces: Vec<[u32; 3]> = indices.chunks_exact(3).map(|t| [t[0], t[1], t[2]]).collect();
    let mut result = Body { plane: vec![u32::MAX; faces.len()], points, faces, planes: Vec::new() };
    let corners = |b: &Body, f: usize| b.faces[f].map(|v| b.points[v as usize]);
    let normals: Vec<V3> = (0..result.faces.len())
        .map(|f| {
            let [a, b, c] = corners(&result, f);
            cross(sub(b, a), sub(c, a))
        })
        .collect();
    let net = Net::new(&result)?;
    let beside: Vec<[u32; 3]> = net.sides.iter().map(|s| s.map(|(e, forward)| net.edges[e as usize][if forward { 3 } else { 2 }])).collect();
    let size = |f: usize| dot(normals[f], normals[f]);
    let mut order: Vec<usize> = (0..result.faces.len()).collect();
    order.sort_by(|a, b| size(*b).total_cmp(&size(*a)).then(a.cmp(b)));
    for seed in order {
        if result.plane[seed] != u32::MAX {
            continue;
        }
        let n = unit(normals[seed]);
        if !n[0].is_finite() {
            return fail("G_PRECISION", "This solid is too small or too thin to combine.");
        }
        let plane = Plane { n, d: dot(n, corners(&result, seed)[0]) };
        let id = result.planes.len() as u32;
        result.planes.push(plane);
        result.plane[seed] = id;
        let mut queue = vec![seed];
        while let Some(f) = queue.pop() {
            for g in beside[f].map(|g| g as usize) {
                let flat = result.plane[g] == u32::MAX
                    && dot(normals[g], n) >= 0.9 * hypot(&normals[g])
                    && corners(&result, g).iter().all(|p| (dot(*p, n) - plane.d).abs() < 5e-6);
                if flat {
                    result.plane[g] = id;
                    queue.push(g);
                }
            }
        }
    }
    Ok(result)
}
