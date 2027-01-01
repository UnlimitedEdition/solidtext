//! From the edges of a combined solid to clean triangles. Each flat face is
//! treated as one polygon: points that fall together are joined, lines that are
//! no longer needed disappear, and the polygon is filled again.
use crate::boolean::{bounds, grid, overlap, Body, Plane};
use crate::error::{Error, Result};
use crate::mesh::{check_budget, fail, Set};
use crate::num::{add, dot, sub, V3};
use crate::perforated::{contains, fill, winding};
use crate::predicates::{orient, touches, P2};
use std::collections::{BTreeMap, BTreeSet};
use std::rc::Rc;

/// An edge from a to b. Its left face runs a to b, its right face runs b to a.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Edge {
    pub a: u32,
    pub b: u32,
    pub left: u32,
    pub right: u32,
}

/// A flat face with more corners than this is refused.
const CORNERS: usize = 12_000;

pub fn touching() -> Error {
    Error::new("G_SOLID", "The result touches itself along a line or at a point, or has a wall with no thickness.")
        .hint(Some("Let the solids overlap a little, or leave a gap between them."))
}

/// Sets of numbers that are being joined. The lowest number stands for its set.
struct Sets(Vec<u32>);
impl Sets {
    fn new(n: usize) -> Self {
        Sets((0..n as u32).collect())
    }
    fn find(&mut self, mut i: u32) -> u32 {
        while self.0[i as usize] != i {
            self.0[i as usize] = self.0[self.0[i as usize] as usize];
            i = self.0[i as usize];
        }
        i
    }
    fn join(&mut self, a: u32, b: u32) -> bool {
        let (a, b) = (self.find(a), self.find(b));
        self.0[a.max(b) as usize] = a.min(b);
        a != b
    }
}

/// The points and the edge numbers of every flat face, in two long lists.
#[derive(Default)]
struct Faces {
    used: Vec<u32>,
    points: Vec<u32>,
    edges: Vec<usize>,
    /// Where the points and the edges of each face start and end.
    ranges: Vec<[usize; 4]>,
}

impl Faces {
    fn new(edges: &[Edge], points: usize, planes: usize) -> Self {
        // Sort the corners by point and then by face, both by counting.
        let mut start = vec![0usize; points + 1];
        edges.iter().for_each(|e| [e.a, e.b].iter().for_each(|v| start[*v as usize + 1] += 2));
        (0..points).for_each(|v| start[v + 1] += start[v]);
        let mut corners = vec![(0u32, 0u32); 4 * edges.len()];
        for e in edges {
            for v in [e.a, e.b] {
                let at = &mut start[v as usize];
                corners[*at] = (v, e.left);
                corners[*at + 1] = (v, e.right);
                *at += 2;
            }
        }
        let mut count = vec![0usize; planes];
        edges.iter().for_each(|e| [e.left, e.right].iter().for_each(|f| count[*f as usize] += 1));
        let mut ranges = vec![[0; 4]; planes];
        let mut total = 0;
        for (range, n) in ranges.iter_mut().zip(&count) {
            *range = [2 * total, 2 * total, total, total];
            total += n;
        }
        let mut faces = Faces {
            used: (0..planes as u32).filter(|f| count[*f as usize] > 0).collect(),
            points: vec![u32::MAX; 2 * total],
            edges: vec![0; total],
            ranges,
        };
        for (v, f) in corners {
            let [from, to, ..] = &mut faces.ranges[f as usize];
            if *to == *from || faces.points[*to - 1] != v {
                faces.points[*to] = v;
                *to += 1;
            }
        }
        for (i, e) in edges.iter().enumerate() {
            for f in [e.left, e.right] {
                let to = &mut faces.ranges[f as usize][3];
                faces.edges[*to] = i;
                *to += 1;
            }
        }
        faces
    }
    fn points(&self, face: u32) -> &[u32] {
        let [from, to, ..] = self.ranges[face as usize];
        &self.points[from..to]
    }
    fn edges(&self, face: u32) -> &[usize] {
        let [.., from, to] = self.ranges[face as usize];
        &self.edges[from..to]
    }
}

/// Distance from a point to a segment, when the point lies beside it and not at an end.
fn beside(p: V3, a: V3, b: V3, tolerance: f64) -> bool {
    let (way, to) = (sub(b, a), sub(p, a));
    let length = dot(way, way);
    let t = dot(to, way) / length;
    if !(t > 0.0 && t < 1.0) {
        return false;
    }
    let off = sub(to, way.map(|v| v * t));
    dot(off, off) < tolerance * tolerance
}

/// The two axes in which a face is drawn flat: without the one it looks along,
/// and in the order that keeps the turning direction.
fn across(n: V3) -> (usize, usize) {
    let axis = (0..3).fold(0, |best, i| if n[i].abs() > n[best].abs() { i } else { best });
    let (u, v) = ((axis + 1) % 3, (axis + 2) % 3);
    if n[axis] < 0.0 {
        (v, u)
    } else {
        (u, v)
    }
}

struct Shaper {
    points: Vec<V3>,
    edges: Vec<Edge>,
    planes: Vec<Plane>,
    tolerance: f64,
    /// Kept as long as the edges stay the same.
    faces: Option<Rc<Faces>>,
}

impl Shaper {
    fn faces(&mut self) -> Rc<Faces> {
        let (edges, points, planes) = (&self.edges, self.points.len(), self.planes.len());
        self.faces.get_or_insert_with(|| Rc::new(Faces::new(edges, points, planes))).clone()
    }

    /// Neighbouring faces in one plane become one face.
    fn join_planes(&mut self) -> bool {
        let map = self.faces();
        let mut sets = Sets::new(self.planes.len());
        let mut asked: Set<u64> = Set::default();
        let mut changed = false;
        for e in &self.edges {
            let pair = (e.left.min(e.right), e.left.max(e.right));
            if pair.0 == pair.1 || !asked.insert(u64::from(pair.0) << 32 | u64::from(pair.1)) {
                continue;
            }
            let (p, q) = (self.planes[pair.0 as usize], self.planes[pair.1 as usize]);
            let flat = |plane: &Plane, other: u32| {
                map.points(other).iter().all(|v| (dot(plane.n, self.points[*v as usize]) - plane.d).abs() < self.tolerance)
            };
            if dot(p.n, q.n) > 1.0 - 5e-9 && flat(&p, pair.1) && flat(&q, pair.0) {
                changed |= sets.join(pair.0, pair.1);
            }
        }
        for e in &mut self.edges {
            (e.left, e.right) = (sets.find(e.left), sets.find(e.right));
        }
        let before = self.edges.len();
        self.edges.retain(|e| e.left != e.right);
        changed |= self.edges.len() != before;
        if changed {
            self.faces = None;
        }
        changed
    }

    /// Points of one face that are closer than the tolerance become one point.
    fn join_points(&mut self) -> bool {
        let mut sets = Sets::new(self.points.len());
        let mut changed = false;
        let map = self.faces();
        let mut points = Vec::new();
        for f in &map.used {
            points.clear();
            points.extend_from_slice(map.points(*f));
            let at = |v: u32| self.points[v as usize];
            points.sort_by(|a, b| at(*a)[0].total_cmp(&at(*b)[0]).then(a.cmp(b)));
            for (i, a) in points.iter().enumerate() {
                for b in points[i + 1..].iter().take_while(|b| at(**b)[0] - at(*a)[0] < self.tolerance) {
                    let d = sub(at(*a), at(*b));
                    if dot(d, d) < self.tolerance * self.tolerance {
                        changed |= sets.join(*a, *b);
                    }
                }
            }
        }
        for e in &mut self.edges {
            (e.a, e.b) = (sets.find(e.a), sets.find(e.b));
        }
        let before = self.edges.len();
        self.edges.retain(|e| e.a != e.b);
        if changed || self.edges.len() != before {
            self.faces = None;
        }
        changed
    }

    /// An edge that passes through a point of its own face is divided there.
    fn divide_edges(&mut self) -> bool {
        let mut cuts: BTreeMap<usize, Vec<u32>> = BTreeMap::new();
        let map = self.faces();
        for (points, edges) in map.used.iter().map(|f| (map.points(*f), map.edges(*f))) {
            let at = |v: u32| self.points[v as usize];
            let [low, high] = bounds(points.iter().map(|v| at(*v)));
            let axis = (0..3).fold(0, |best, i| if high[i] - low[i] > high[best] - low[best] { i } else { best });
            let mut sorted: Vec<(f64, u32)> = points.iter().map(|v| (at(*v)[axis], *v)).collect();
            sorted.sort_by(|a, b| a.0.total_cmp(&b.0).then(a.1.cmp(&b.1)));
            for i in edges {
                let e = self.edges[*i];
                let (a, b) = (at(e.a), at(e.b));
                let (from, to) = (a[axis].min(b[axis]) - self.tolerance, a[axis].max(b[axis]) + self.tolerance);
                let first = sorted.partition_point(|s| s.0 < from);
                for (_, v) in sorted[first..].iter().take_while(|s| s.0 <= to) {
                    if *v != e.a && *v != e.b && beside(at(*v), a, b, self.tolerance) {
                        cuts.entry(*i).or_default().push(*v);
                    }
                }
            }
        }
        for (i, list) in &mut cuts {
            let e = self.edges[*i];
            let a = self.points[e.a as usize];
            let way = sub(self.points[e.b as usize], a);
            list.sort_by(|x, y| {
                let t = |v: u32| dot(sub(self.points[v as usize], a), way);
                t(*x).total_cmp(&t(*y)).then(x.cmp(y))
            });
            list.dedup();
            let mut from = e.a;
            for v in list.iter().copied() {
                self.edges.push(Edge { a: from, b: v, ..e });
                from = v;
            }
            self.edges[*i].a = from;
            self.faces = None;
        }
        !cuts.is_empty()
    }

    /// Where a face runs along a line and straight back, it has no width there.
    /// The faces on its two sides then meet directly.
    fn close_slits(&mut self) -> bool {
        // Only edges between the same two points can close.
        let ends = |e: &Edge| u64::from(e.a.min(e.b)) << 32 | u64::from(e.a.max(e.b));
        let mut keys: Vec<(u64, usize)> = self.edges.iter().enumerate().map(|(i, e)| (ends(e), i)).collect();
        keys.sort_unstable();
        let mut queue: Vec<usize> = keys.chunk_by(|a, b| a.0 == b.0).filter(|c| c.len() > 1).flatten().map(|k| k.1).collect();
        if queue.is_empty() {
            return false;
        }
        queue.sort_unstable_by(|a, b| b.cmp(a));
        let mut open: BTreeMap<(u32, u32, u32), Vec<usize>> = BTreeMap::new();
        let mut alive = vec![true; self.edges.len()];
        let mut changed = false;
        while let Some(i) = queue.pop() {
            if !alive[i] {
                continue;
            }
            let e = self.edges[i];
            let sides = [(e.a, e.b, e.left, e.right), (e.b, e.a, e.right, e.left)];
            let found = sides.iter().find_map(|(a, b, face, other)| {
                let list = open.get_mut(&(*b, *a, *face))?;
                list.retain(|j| alive[*j] && *j != i);
                let j = list.pop()?;
                Some((j, *a, *b, *face, *other))
            });
            let Some((j, a, b, face, other)) = found else {
                sides.iter().for_each(|(a, b, face, _)| open.entry((*a, *b, *face)).or_default().push(i));
                continue;
            };
            changed = true;
            let f = self.edges[j];
            let beyond = if f.left == face { f.right } else { f.left };
            alive[i] = false;
            alive[j] = false;
            if beyond != other {
                // `other` runs from b to a, and `beyond` from a to b.
                self.edges.push(Edge { a, b, left: beyond, right: other });
                alive.push(true);
                queue.push(self.edges.len() - 1);
            }
        }
        let mut keep = alive.iter();
        self.edges.retain(|_| *keep.next().expect("one each"));
        if changed {
            self.faces = None;
        }
        changed
    }

    /// Faces that lie in one plane, when they look both ways and lie over the same area.
    fn layers(&mut self) -> Vec<Vec<u32>> {
        let map = self.faces();
        let plane = |f: u32| self.planes[f as usize];
        // Distance along the normal, whichever way the face looks.
        let depth = |f: u32| plane(f).d.abs();
        let mut order = map.used.clone();
        order.sort_by(|a, b| depth(*a).total_cmp(&depth(*b)).then(a.cmp(b)));
        let mut done = BTreeSet::new();
        let mut result = Vec::new();
        for (i, f) in order.iter().enumerate() {
            if !done.insert(*f) {
                continue;
            }
            let p = plane(*f);
            let mut group = vec![*f];
            for g in order[i + 1..].iter().take_while(|g| depth(**g) - depth(*f) < 200.0 * self.tolerance) {
                let parallel = dot(plane(*g).n, p.n).abs() > 1.0 - 5e-9;
                if parallel && !done.contains(g) && map.points(*g).iter().all(|v| (dot(p.n, self.points[*v as usize]) - p.d).abs() < self.tolerance) {
                    done.insert(*g);
                    group.push(*g);
                }
            }
            let space = |same: bool| {
                let faces = group.iter().filter(|g| (dot(plane(**g).n, p.n) > 0.0) == same);
                let [low, high] = bounds(faces.flat_map(|g| map.points(*g).iter().map(|v| self.points[*v as usize])));
                [low.map(|v| v - self.tolerance), high.map(|v| v + self.tolerance)]
            };
            if overlap(&space(true), &space(false)) {
                result.push(group);
            }
        }
        result
    }

    /// Two faces that lie on each other and look in opposite directions enclose
    /// nothing. Only the area that is covered once stays.
    fn cancel_layers(&mut self) -> Result<bool> {
        let mut changed = false;
        for group in self.layers() {
            changed |= self.cancel(&group)?;
        }
        Ok(changed)
    }

    fn cancel(&mut self, group: &[u32]) -> Result<bool> {
        let own: BTreeSet<u32> = group.iter().copied().collect();
        let front = self.planes[group[0] as usize];
        let back = group.iter().copied().find(|g| dot(self.planes[*g as usize].n, front.n) < 0.0).expect("looks both ways");
        let (u, v) = across(front.n);
        let (mut mine, rest): (Vec<Edge>, Vec<Edge>) = self.edges.iter().partition(|e| own.contains(&e.left) || own.contains(&e.right));
        let before = mine.clone();

        // Divide the edges where they cross, and at every point on them.
        let mut extra: Vec<u32> = Vec::new();
        for (i, e) in mine.iter().enumerate() {
            for f in &mine[i + 1..] {
                if e.a == f.a || e.a == f.b || e.b == f.a || e.b == f.b {
                    continue;
                }
                let flat = |p: u32| -> P2 { [self.points[p as usize][u], self.points[p as usize][v]] };
                let (a, b, c, d) = (flat(e.a), flat(e.b), flat(f.a), flat(f.b));
                if orient(a, b, c) * orient(a, b, d) < 0 && orient(c, d, a) * orient(c, d, b) < 0 {
                    let (r, s, w) = ([b[0] - a[0], b[1] - a[1]], [d[0] - c[0], d[1] - c[1]], [c[0] - a[0], c[1] - a[1]]);
                    let t = (w[0] * s[1] - w[1] * s[0]) / (r[0] * s[1] - r[1] * s[0]);
                    let (from, to) = (self.points[e.a as usize], self.points[e.b as usize]);
                    extra.push(self.points.len() as u32);
                    self.points.push(add(from, sub(to, from), t).map(grid));
                }
            }
        }
        let mut ends: Vec<u32> = mine.iter().flat_map(|e| [e.a, e.b]).chain(extra).collect();
        ends.sort_unstable();
        ends.dedup();
        let near = |a: V3, b: V3| {
            let d = sub(a, b);
            dot(d, d) < self.tolerance * self.tolerance
        };
        let mut name: BTreeMap<u32, u32> = BTreeMap::new();
        for (i, a) in ends.iter().enumerate() {
            let known = ends[..i].iter().find(|b| name[b] == **b && near(self.points[*a as usize], self.points[**b as usize]));
            name.insert(*a, known.copied().unwrap_or(*a));
        }
        ends.retain(|p| name[p] == *p);
        let mut divided: Vec<Edge> = Vec::new();
        for e in mine.drain(..) {
            let (a, b) = (name[&e.a], name[&e.b]);
            if a == b {
                continue;
            }
            let (from, to) = (self.points[a as usize], self.points[b as usize]);
            let along = |p: u32| dot(sub(self.points[p as usize], from), sub(to, from));
            let mut stops: Vec<u32> =
                ends.iter().copied().filter(|p| *p != a && *p != b && beside(self.points[*p as usize], from, to, self.tolerance)).collect();
            stops.sort_by(|x, y| along(*x).total_cmp(&along(*y)).then(x.cmp(y)));
            stops.push(b);
            let mut last = a;
            for p in stops {
                divided.push(Edge { a: last, b: p, ..e });
                last = p;
            }
        }

        // What runs along each line: faces outside this plane, and the faces in it.
        let mut lines: BTreeMap<(u32, u32), [Vec<u32>; 2]> = BTreeMap::new();
        let mut rims: Vec<[P2; 2]> = Vec::new();
        for e in &divided {
            for (a, b, face) in [(e.a, e.b, e.left), (e.b, e.a, e.right)] {
                let line = lines.entry((a.min(b), a.max(b))).or_default();
                if own.contains(&face) {
                    rims.push([a, b].map(|p| [self.points[p as usize][u], self.points[p as usize][v]]));
                } else {
                    line[usize::from(a > b)].push(face);
                }
            }
        }
        // How often a place is covered: front faces count 1, back faces -1.
        let covered = |q: P2| -> i32 {
            let side = |[a, b]: &[P2; 2]| match (a[1] <= q[1], b[1] <= q[1]) {
                (true, false) if orient(*a, *b, q) > 0 => 1,
                (false, true) if orient(*a, *b, q) < 0 => -1,
                _ => 0,
            };
            rims.iter().map(side).sum()
        };
        let mut made = Vec::new();
        for ((a, b), [mut forth, mut backward]) in lines {
            let [p, q] = [a, b].map(|p| [self.points[p as usize][u], self.points[p as usize][v]]);
            let way = [q[0] - p[0], q[1] - p[1]];
            let step = 0.25 * self.tolerance / (way[0] * way[0] + way[1] * way[1]).sqrt();
            let middle = [(p[0] + q[0]) / 2.0, (p[1] + q[1]) / 2.0];
            for (side, sign) in [(0, 1.0), (1, -1.0)] {
                let cover = covered([middle[0] - sign * step * way[1], middle[1] + sign * step * way[0]]);
                match cover {
                    0 => {}
                    1 => [&mut forth, &mut backward][side].push(group[0]),
                    -1 => [&mut backward, &mut forth][side].push(back),
                    _ => return Err(touching().near(self.points[a as usize])),
                }
            }
            if forth.len() != backward.len() {
                return Err(touching().near(self.points[a as usize]));
            }
            made.extend(forth.iter().zip(&backward).filter(|(l, r)| l != r).map(|(l, r)| Edge { a, b, left: *l, right: *r }));
        }
        let plain = |list: &[Edge]| {
            let turn = |e: &Edge| if e.a < e.b { (e.a, e.b, e.left, e.right) } else { (e.b, e.a, e.right, e.left) };
            let mut all: Vec<_> = list.iter().map(turn).collect();
            all.sort_unstable();
            all
        };
        let changed = plain(&before) != plain(&made);
        self.faces = None;
        self.edges = rest;
        self.edges.extend(made);
        Ok(changed)
    }

    /// A point between two parts of one straight line is not needed.
    fn straighten(&mut self) {
        let mut at: Vec<Vec<usize>> = vec![Vec::new(); self.points.len()];
        for (i, e) in self.edges.iter().enumerate() {
            at[e.a as usize].push(i);
            at[e.b as usize].push(i);
        }
        let mut alive = vec![true; self.edges.len()];
        for v in 0..self.points.len() {
            let [i, j] = at[v][..] else { continue };
            let (e, mut f) = (self.edges[i], self.edges[j]);
            let v = v as u32;
            // Turn both so that the line runs from e through v to f.
            let turn = |e: Edge| Edge { a: e.b, b: e.a, left: e.right, right: e.left };
            let e = if e.b == v { e } else { turn(e) };
            if f.a != v {
                f = turn(f);
            }
            let p = |v: u32| self.points[v as usize];
            if i == j || e.a == f.b || (e.left, e.right) != (f.left, f.right) || !beside(p(v), p(e.a), p(f.b), self.tolerance / 2.0) {
                continue;
            }
            self.edges[i] = Edge { b: f.b, ..e };
            alive[j] = false;
            at[f.b as usize].iter_mut().filter(|k| **k == j).for_each(|k| *k = i);
        }
        let mut keep = alive.iter();
        self.edges.retain(|_| *keep.next().expect("one each"));
        self.faces = None;
    }

    /// Closed loops of one face, with the face on their left.
    fn loops(&self, face: u32, list: &[usize], flat: &dyn Fn(u32) -> P2) -> Result<Vec<Vec<u32>>> {
        let mut next: BTreeMap<u32, Vec<u32>> = BTreeMap::new();
        for i in list {
            let e = self.edges[*i];
            let (a, b) = if e.left == face { (e.a, e.b) } else { (e.b, e.a) };
            next.entry(a).or_default().push(b);
        }
        let mut loops = Vec::new();
        while let Some((&start, ways)) = next.iter().next() {
            // The loop is closed when its first edge would be taken again, not when
            // it first returns to its start, because it may pass a point twice.
            let first = ways[0];
            let mut ring = vec![start];
            let mut to = first;
            loop {
                let (from, v) = (*ring.last().expect("not empty"), to);
                let Some(ways) = next.get_mut(&v) else { return Err(touching().near(self.points[v as usize])) };
                let mut best = 0;
                if ways.len() > 1 {
                    // The inside of this corner lies clockwise from where the loop came.
                    let angle = |w: u32| {
                        let ([x, y], [px, py], [qx, qy]) = (flat(v), flat(from), flat(w));
                        let (u, d) = ([px - x, py - y], [qx - x, qy - y]);
                        let turn = -libm::atan2(u[0] * d[1] - u[1] * d[0], u[0] * d[0] + u[1] * d[1]);
                        if turn <= 0.0 {
                            turn + std::f64::consts::TAU
                        } else {
                            turn
                        }
                    };
                    best = (0..ways.len()).fold(0, |b, i| if angle(ways[i]) < angle(ways[b]) { i } else { b });
                }
                to = ways.swap_remove(best);
                if ways.is_empty() {
                    next.remove(&v);
                }
                if v == start && to == first {
                    break;
                }
                ring.push(v);
            }
            loops.push(ring);
        }
        Ok(loops)
    }

    /// The middle of the shortest side of some loops. A face that cannot be filled has its problem there.
    fn narrow<'a>(&self, loops: impl IntoIterator<Item = &'a Vec<u32>>) -> V3 {
        let mut best = (f64::INFINITY, [0.0; 3]);
        for l in loops {
            for (k, a) in l.iter().enumerate() {
                let [a, b] = [*a, l[(k + 1) % l.len()]].map(|v| self.points[v as usize]);
                let way = sub(b, a);
                if dot(way, way) < best.0 {
                    best = (dot(way, way), add(a, way, 0.5));
                }
            }
        }
        best.1
    }

    fn triangles(&mut self) -> Result<Vec<(u32, [u32; 3])>> {
        let mut result = Vec::new();
        let map = self.faces();
        for (face, points, list) in map.used.iter().map(|f| (*f, map.points(*f), map.edges(*f))) {
            if points.len() > CORNERS {
                return fail("G_LIMIT", format!("One flat face has more than {CORNERS} corners. Use fewer holes or fewer segments."));
            }
            let (u, v) = across(self.planes[face as usize].n);
            let flat = |p: u32| -> P2 { [self.points[p as usize][u], self.points[p as usize][v]] };
            let loops = self.loops(face, list, &flat)?;
            if let Some(l) = loops.iter().find(|l| l.len() < 3) {
                return Err(touching().near(self.narrow([l])));
            }
            let shapes: Vec<Vec<P2>> = loops.iter().map(|l| l.iter().map(|p| flat(*p)).collect()).collect();
            let sign = |(s, l): (&Vec<P2>, &Vec<u32>)| winding(s, "G_SOLID").map_err(|_| touching().near(self.narrow([l])));
            let signs = shapes.iter().zip(&loops).map(sign).collect::<Result<Vec<_>>>()?;
            let size = |i: usize| {
                let [low, high] = bounds(shapes[i].iter().map(|p| [p[0], p[1], 0.0]));
                (high[0] - low[0]) * (high[1] - low[1])
            };
            let outer: Vec<usize> = (0..loops.len()).filter(|i| signs[*i] > 0).collect();
            let mut groups: BTreeMap<usize, Vec<usize>> = outer.iter().map(|i| (*i, vec![*i])).collect();
            for hole in (0..loops.len()).filter(|i| signs[*i] < 0) {
                let around = outer.iter().copied().filter(|o| {
                    // Ask about a point that is not on the outline itself.
                    let free = loops[hole].iter().position(|v| !loops[*o].contains(v));
                    free.is_some_and(|k| contains(&shapes[*o], shapes[hole][k]))
                });
                let Some(nearest) = around.reduce(|a, b| if size(b) < size(a) { b } else { a }) else {
                    return Err(touching().near(self.narrow([&loops[hole]])));
                };
                groups.get_mut(&nearest).expect("outer").push(hole);
            }
            for group in groups.into_values() {
                if group.len() == 1 && loops[group[0]].len() == 3 {
                    let l = &loops[group[0]];
                    result.push((face, [l[0], l[1], l[2]]));
                    continue;
                }
                // A point that the outline passes twice keeps one number.
                let mut names: Vec<u32> = group.iter().flat_map(|i| loops[*i].iter().copied()).collect();
                names.sort_unstable();
                names.dedup();
                let number = |v: &u32| names.binary_search(v).expect("listed");
                let rings: Vec<Vec<usize>> = group.iter().map(|i| loops[*i].iter().map(number).collect()).collect();
                let places: Vec<P2> = names.iter().map(|v| flat(*v)).collect();
                if !separate(&places, &rings) {
                    return Err(touching().near(self.narrow(group.iter().map(|i| &loops[*i]))));
                }
                let filled = fill(&places, &rings, true).map_err(|_| touching().near(self.narrow(group.iter().map(|i| &loops[*i]))))?;
                result.extend(filled.into_iter().map(|t| (face, t.map(|i| names[i]))));
            }
        }
        Ok(result)
    }
}

/// Do the lines of a flat face meet only in points that they share?
fn separate(p: &[P2], rings: &[Vec<usize>]) -> bool {
    let ends = |r: &Vec<usize>| (0..r.len()).map(|i| [r[i], r[(i + 1) % r.len()]]).collect::<Vec<_>>();
    let low = |e: &[usize; 2]| p[e[0]][0].min(p[e[1]][0]);
    let mut edges: Vec<[usize; 2]> = rings.iter().flat_map(ends).collect();
    edges.sort_by(|a, b| low(a).total_cmp(&low(b)));
    edges.iter().enumerate().all(|(i, e)| {
        let high = p[e[0]][0].max(p[e[1]][0]);
        edges[i + 1..].iter().take_while(|f| low(f) <= high).all(|f| {
            let Some(shared) = e.iter().copied().find(|v| f.contains(v)) else { return !touches(p[e[0]], p[e[1]], p[f[0]], p[f[1]]) };
            let other = |e: &[usize; 2]| p[if e[0] == shared { e[1] } else { e[0] }];
            let (s, a, b) = (p[shared], other(e), other(f));
            orient(s, a, b) != 0 || (a[0] - s[0]) * (b[0] - s[0]) + (a[1] - s[1]) * (b[1] - s[1]) < 0.0
        })
    })
}

/// Points closer than this are one point: a millionth of the size.
pub fn tolerance(points: &[V3]) -> f64 {
    let size = points.iter().flatten().fold(0.0_f64, |m, v| m.max(v.abs()));
    (size * 1e-6).max(1e-5)
}

/// Two triangles on the same three points that look in opposite directions are a sheet
/// without thickness. It encloses nothing, and without it the surface is still closed.
fn without_flakes(triangles: Vec<(u32, [u32; 3])>) -> Vec<(u32, [u32; 3])> {
    // Each triangle from its lowest point on, so that equal ones read the same.
    let turned = |[a, b, c]: [u32; 3]| {
        if a < b && a < c {
            [a, b, c]
        } else if b < c {
            [b, c, a]
        } else {
            [c, a, b]
        }
    };
    let all: Set<[u32; 3]> = triangles.iter().map(|(_, t)| turned(*t)).collect();
    let flake = |t: [u32; 3]| all.contains(&turned([t[0], t[2], t[1]]));
    triangles.into_iter().filter(|(_, t)| !flake(*t)).collect()
}

/// Points and edges as the combination left them, to a clean closed solid.
pub fn tidy(points: Vec<V3>, edges: Vec<Edge>, planes: Vec<Plane>) -> Result<Body> {
    let mut s = Shaper { tolerance: tolerance(&points), points, edges, planes, faces: None };
    for _ in 0..16 {
        let changed = [s.join_planes(), s.join_points(), s.divide_edges(), s.close_slits(), s.cancel_layers()?];
        if !changed.contains(&true) {
            break;
        }
    }
    s.straighten();
    check_budget(0, 2 * s.edges.len() / 3)?;
    let triangles = without_flakes(s.triangles()?);

    // Keep only what is used, in a stable order.
    let (mut place, mut plane_of) = (vec![u32::MAX; s.points.len()], vec![u32::MAX; s.planes.len()]);
    let mut body = Body::default();
    for (face, t) in triangles {
        if plane_of[face as usize] == u32::MAX {
            plane_of[face as usize] = body.planes.len() as u32;
            body.planes.push(s.planes[face as usize]);
        }
        body.plane.push(plane_of[face as usize]);
        body.faces.push(t.map(|v| {
            let slot = &mut place[v as usize];
            if *slot == u32::MAX {
                *slot = body.points.len() as u32;
                body.points.push(s.points[v as usize]);
            }
            *slot
        }));
    }
    check_budget(body.points.len(), body.faces.len())?;
    Ok(body)
}

/// Put two solids that do not meet into one.
pub fn beside_each_other(mut a: Body, b: Body) -> Body {
    let (points, planes) = (a.points.len() as u32, a.planes.len() as u32);
    a.points.extend(b.points);
    a.planes.extend(b.planes);
    a.faces.extend(b.faces.iter().map(|t| t.map(|v| v + points)));
    a.plane.extend(b.plane.iter().map(|p| p + planes));
    a
}

/// Move a solid. Faces stay flat faces.
pub fn moved(mut body: Body, place: impl Fn(V3) -> V3) -> Body {
    let origin = place([0.0; 3]);
    for plane in &mut body.planes {
        let n = sub(place(plane.n), origin);
        *plane = Plane { n, d: plane.d + dot(n, origin) };
    }
    body.points.iter_mut().for_each(|p| *p = place(*p).map(crate::boolean::grid));
    body
}
