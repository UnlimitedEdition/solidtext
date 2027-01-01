//! Rounded joints between two solids.
//!
//! A ball of the given radius rolls along the joint and touches both solids.
//! Its centre keeps the same distance from both, and that path is followed step
//! by step. What lies between the ball and the joint becomes a solid of its own,
//! which is then joined like any other. So the proof that the result is closed
//! does not depend on anything in this file.
use crate::boolean::{body, bounds, grid, Body, Seam, Tree, Work};
use crate::error::{Error, Result};
use crate::num::{add, cross, dot, hypot, scale, sub, unit, V3};
use std::collections::HashMap;

/// The two surfaces are nearly one where their normals are closer than 20 degrees: the joint fades out.
const FADED: f64 = 0.94;
/// Largest turn of a contact between two sections, as a cosine (6 degrees).
const SMOOTH: f64 = 0.9945;
const MAX_SECTIONS: usize = 4000;
/// Parts into which the way from a contact to the joint is divided.
const SIDE: usize = 3;
/// How far hidden points lie below the surface, in radii. When one depth happens to
/// meet an edge of the solids exactly, the next one does not.
/// The second number is how far the arc goes on below the surface: that puts the rim
/// exactly on the contact, which is best on round faces and worst on a sharp edge.
/// Then the joint is also taken where it is nearest, without looking for corners.
/// The third number shortens the steps of the ball: attempts at the same places would
/// meet the same edge in the same way, and fail together. The last number changes the
/// radius by less than a thousandth, for a rim that runs exactly along an edge. The
/// flat pieces of a quarter turn in 16 steps differ from it by more than that.
pub const TRIES: [[f64; 4]; 15] = [
    [0.02, 0.0, 1.0, 1.0],
    [0.02, 0.3, 1.0, 1.0],
    [0.031, 0.0, 1.0, 1.0],
    [0.013, 0.2, 1.0, 1.0],
    [0.013, 0.0, 1.0, 1.0],
    [0.047, 0.4, 1.0, 1.0],
    [0.0083, 0.0, 1.0, 1.0],
    [0.02, 0.0, 0.87, 1.0],
    [0.02, 0.3, 0.73, 1.0],
    [0.013, 0.0, 0.61, 1.0],
    [0.02, 0.0, 1.0, 0.9995],
    [0.02, 0.3, 0.87, 1.0005],
    [0.031, 0.0, 0.73, 0.9992],
    [0.013, 0.2, 0.61, 1.0008],
    [0.02, 0.2, 0.47, 0.9995],
];

fn stuck() -> Error {
    Error::new("G_SOLID", "A ball of this radius cannot roll along the whole joint.")
        .hint(Some("Use a smaller fillet radius, or let the solids overlap more."))
}

/// The nearest point of a surface: distance (negative inside) and direction away from it.
#[derive(Clone, Copy)]
struct Near {
    d: f64,
    away: V3,
    at: V3,
}

/// The nearest point of a triangle (after Ericson, "Real-Time Collision Detection").
pub fn on_triangle(p: V3, [a, b, c]: [V3; 3]) -> V3 {
    let (ab, ac, ap) = (sub(b, a), sub(c, a), sub(p, a));
    let (d1, d2) = (dot(ab, ap), dot(ac, ap));
    if d1 <= 0.0 && d2 <= 0.0 {
        return a;
    }
    let bp = sub(p, b);
    let (d3, d4) = (dot(ab, bp), dot(ac, bp));
    if d3 >= 0.0 && d4 <= d3 {
        return b;
    }
    let vc = d1 * d4 - d3 * d2;
    if vc <= 0.0 && d1 >= 0.0 && d3 <= 0.0 {
        return add(a, ab, d1 / (d1 - d3));
    }
    let cp = sub(p, c);
    let (d5, d6) = (dot(ab, cp), dot(ac, cp));
    if d6 >= 0.0 && d5 <= d6 {
        return c;
    }
    let vb = d5 * d2 - d1 * d6;
    if vb <= 0.0 && d2 >= 0.0 && d6 <= 0.0 {
        return add(a, ac, d2 / (d2 - d6));
    }
    let va = d3 * d6 - d5 * d4;
    if va <= 0.0 && d4 >= d3 && d5 >= d6 {
        return add(b, sub(c, b), (d4 - d3) / ((d4 - d3) + (d5 - d6)));
    }
    let sum = va + vb + vc;
    add(add(a, ab, vb / sum), ac, vc / sum)
}

struct Skin<'a> {
    body: &'a Body,
    tree: Tree,
    reach: f64,
}
impl<'a> Skin<'a> {
    fn new(body: &'a Body, radius: f64) -> Self {
        let boxes = body.faces.iter().map(|t| bounds(t.map(|v| body.points[v as usize]))).collect();
        Skin { body, tree: Tree::new(boxes), reach: 1.3 * radius }
    }
    fn near(&self, p: V3, work: &mut Work) -> Result<Near> {
        let mut reach = self.reach;
        for _ in 0..12 {
            let mut found = Vec::new();
            self.tree.query(&[p.map(|v| v - reach), p.map(|v| v + reach)], |f| found.push(f));
            work.pay(found.len() + 1)?;
            found.sort_unstable();
            // Among equally near faces the one that looks most directly at the point tells inside from outside.
            let mut best: Option<(f64, f64, V3, V3)> = None;
            for f in found {
                let n = self.body.planes[self.body.plane[f] as usize].n;
                let at = on_triangle(p, self.body.faces[f].map(|v| self.body.points[v as usize]));
                let way = sub(p, at);
                let (d, height) = (hypot(&way), dot(way, n));
                let better = best.map_or(true, |(e, h, _, _)| d < e - 1e-9 || (d < e + 1e-9 && height.abs() > h.abs() + 1e-9));
                if better {
                    best = Some((d, height, at, n));
                }
            }
            if let Some((d, height, at, n)) = best.filter(|b| b.0 <= reach) {
                let sign = if height < 0.0 { -1.0 } else { 1.0 };
                let away = if d > 1e-7 { scale(sub(p, at), sign / d) } else { n };
                return Ok(Near { d: sign * d, away, at });
            }
            reach *= 3.0;
        }
        Err(stuck().near(p))
    }
}

/// A ball that touches both solids. `away` points from each contact to the centre.
#[derive(Clone, Copy)]
struct Ball {
    centre: V3,
    away: [V3; 2],
    /// Between two places of contact, where the ball turns in a corner.
    turning: bool,
}
impl Ball {
    fn faded(&self) -> bool {
        dot(self.away[0], self.away[1]) > FADED
    }
    /// The smaller of the two cosines between the contacts of two balls.
    fn likeness(&self, other: &Ball) -> f64 {
        dot(self.away[0], other.away[0]).min(dot(self.away[1], other.away[1]))
    }
    fn way(&self, sign: f64) -> V3 {
        unit(scale(cross(self.away[0], self.away[1]), sign))
    }
}

struct Path {
    balls: Vec<Ball>,
    closed: bool,
}

/// From one direction to another along the shorter arc.
fn between(a: V3, b: V3, t: f64) -> V3 {
    let angle = libm::atan2(hypot(&cross(a, b)), dot(a, b));
    if angle < 1e-9 {
        return a;
    }
    let s = libm::sin(angle);
    unit(add(scale(a, libm::sin((1.0 - t) * angle) / s), b, libm::sin(t * angle) / s))
}

fn on_segment(p: V3, [a, b]: [V3; 2]) -> V3 {
    let way = sub(b, a);
    let length = dot(way, way);
    let t = if length > 0.0 { (dot(sub(p, a), way) / length).clamp(0.0, 1.0) } else { 0.0 };
    add(a, way, t)
}

/// The direction in which each point of a row goes into the solid. Points close
/// together, as on a sharp edge, share it; otherwise the rows would cross there.
fn lean(row: &[V3], into: &[V3], closed: bool, width: f64) -> Vec<V3> {
    let n = row.len();
    let one = |i: usize| {
        let mut sum = into[i];
        for step in [1, n - 1] {
            let mut k = i;
            for _ in 0..n / 2 {
                let over = k == if step == 1 { n - 1 } else { 0 };
                k = (k + step) % n;
                let weight = 1.0 - hypot(&sub(row[k], row[i])) / width;
                if (over && !closed) || weight <= 0.0 {
                    break;
                }
                sum = add(sum, into[k], weight);
            }
        }
        unit(if hypot(&sum) > 0.1 { sum } else { into[i] })
    };
    (0..n).map(one).collect()
}

struct Roller<'a> {
    skins: [Skin<'a>; 2],
    seam: &'a [Seam],
    lines: Tree,
    /// Where a joint stops because both solids go on in one surface.
    ends: Vec<V3>,
    r: f64,
    steps: usize,
    deep: f64,
    further: f64,
    /// Length of the steps along the joint, as a part of the usual one.
    pace: f64,
}

impl Roller<'_> {
    fn touch(&self, p: V3, work: &mut Work) -> Result<[Near; 2]> {
        Ok([self.skins[0].near(p, work)?, self.skins[1].near(p, work)?])
    }

    /// Move a centre by the shortest way to where the ball touches both solids.
    fn settle(&self, mut p: V3, work: &mut Work) -> Result<Option<Ball>> {
        for _ in 0..80 {
            let [a, b] = self.touch(p, work)?;
            let (ea, eb) = (self.r - a.d, self.r - b.d);
            if ea.abs().max(eb.abs()) < 1e-6 * self.r {
                return Ok(Some(Ball { centre: p, away: [a.away, b.away], turning: false }));
            }
            let c = dot(a.away, b.away);
            let rest = 1.0 - c * c;
            if rest < 1e-3 {
                return Ok(None);
            }
            let step = add(scale(a.away, (ea - c * eb) / rest), b.away, (eb - c * ea) / rest);
            let length = hypot(&step);
            p = add(p, step, if length > self.r { self.r / length } else { 1.0 });
        }
        Ok(None)
    }

    fn at_end(&self, ball: &Ball, work: &mut Work) -> Result<bool> {
        if self.ends.is_empty() {
            return Ok(false);
        }
        let joint = self.joint(ball.centre, work)?;
        Ok(self.ends.iter().any(|e| hypot(&sub(*e, joint)) < 1e-6))
    }

    /// Follow the joint until it closes, ends or fades out.
    fn follow(&self, start: Ball, sign: f64, work: &mut Work) -> Result<Path> {
        let r = self.r;
        let (mut balls, mut now, mut h) = (vec![start], start, 0.2 * r * self.pace);
        let (mut corner, mut travelled) = (0, 0.0);
        while balls.len() < MAX_SECTIONS {
            let way = now.way(sign);
            let ahead = add(now.centre, way, h);
            let Some(next) = self.settle(ahead, work)? else {
                if dot(now.away[0], now.away[1]) > 0.8 {
                    return Ok(Path { balls, closed: false });
                }
                h /= 2.0;
                if h < 0.005 * r {
                    return Err(stuck().near(now.centre));
                }
                continue;
            };
            let moved = hypot(&sub(next.centre, now.centre));
            if moved < 0.3 * h {
                // The ball is held in a corner. What it would run into is its next contact.
                let other = Ball { centre: next.centre, away: self.touch(ahead, work)?.map(|n| n.away), turning: false };
                if other.likeness(&now) > 0.9995 {
                    h /= 2.0;
                    if h < 0.005 * r {
                        return Err(stuck().near(now.centre));
                    }
                    continue;
                }
                corner += 1;
                if corner > 8 {
                    return Err(stuck().near(now.centre));
                }
                if other.faded() {
                    return Ok(Path { balls, closed: false });
                }
                balls.push(other);
                (now, h) = (other, 0.2 * r * self.pace);
                continue;
            }
            let off = hypot(&sub(next.centre, ahead));
            if h > 0.04 * r && (next.likeness(&now) < SMOOTH || off > 0.1 * h) {
                h /= 2.0;
                continue;
            }
            if self.at_end(&next, work)? {
                // The last section stands exactly at the end, so that it is flush with the faces there.
                let (mut low, mut high, mut last) = (0.0, h, None);
                for _ in 0..40 {
                    let middle = (low + high) / 2.0;
                    match self.settle(add(now.centre, way, middle), work)? {
                        Some(ball) if !self.at_end(&ball, work)? => (low, last) = (middle, Some(ball)),
                        _ => high = middle,
                    }
                }
                balls.extend(last.filter(|_| low > 1e-4 * r));
                return Ok(Path { balls, closed: false });
            }
            corner = 0;
            travelled += moved;
            let back = hypot(&sub(start.centre, on_segment(start.centre, [now.centre, next.centre])));
            if travelled > 3.0 * h && back < 0.05 * r && dot(way, start.way(sign)) > 0.5 && next.likeness(&start) > 0.9 {
                return Ok(Path { balls, closed: true });
            }
            balls.push(next);
            if next.faded() {
                return Ok(Path { balls, closed: false });
            }
            now = next;
            h = (1.5 * h).min(0.8 * r * self.pace);
        }
        Err(Error::new("G_LIMIT", "A rounded joint is too long for its radius.").hint(Some("Use a larger fillet radius.")))
    }

    /// Turn the ball in corners, and leave out balls on a straight way.
    fn dress(&self, path: Path) -> Path {
        let Path { balls: all, closed } = path;
        // Before a corner the steps get very short. Of balls at nearly one place the last one stays.
        let contact = |b: &Ball, side: usize| add(b.centre, b.away[side], -self.r);
        let mut balls: Vec<Ball> = Vec::new();
        for (i, ball) in all.iter().enumerate().rev() {
            let same = |b: &Ball| (0..2).all(|s| hypot(&sub(contact(b, s), contact(ball, s))) < 0.06 * self.r);
            if !balls.last().is_some_and(same) || (i == 0 && !closed) {
                balls.push(*ball);
            }
        }
        balls.reverse();
        let n = balls.len();
        let straight = |i: usize| {
            if !closed && (i == 0 || i == n - 1) {
                return false;
            }
            let (a, b, c) = (&balls[(i + n - 1) % n], &balls[i], &balls[(i + 1) % n]);
            let same = |p: &Ball, q: &Ball| (0..2).all(|k| hypot(&sub(p.away[k], q.away[k])) < 1e-6);
            same(a, b) && same(b, c) && hypot(&sub(b.centre, on_segment(b.centre, [a.centre, c.centre]))) < 1e-5 * self.r
        };
        // Leave out every other one at most, so that what is compared stays in place; long runs are kept short enough.
        let kept: Vec<Ball> = (0..n).filter(|i| i % 4 == 0 || !straight(*i)).map(|i| balls[i]).collect();
        let mut result = Vec::new();
        for (i, a) in kept.iter().enumerate() {
            result.push(*a);
            let Some(b) = kept.get(i + 1).or(if closed { kept.first() } else { None }) else { break };
            let angle = libm::acos(a.likeness(b).clamp(-1.0, 1.0)).to_degrees();
            let count = if angle > 11.0 { (angle / 7.5).ceil() as usize } else { 1 };
            for k in 1..count {
                let t = k as f64 / count as f64;
                result.push(Ball {
                    centre: add(a.centre, sub(b.centre, a.centre), t),
                    away: [0, 1].map(|s| between(a.away[s], b.away[s], t)),
                    turning: true,
                });
            }
        }
        Path { balls: result, closed }
    }

    fn joint(&self, p: V3, work: &mut Work) -> Result<V3> {
        let mut reach = 2.0 * self.r;
        loop {
            let mut found = Vec::new();
            self.lines.query(&[p.map(|v| v - reach), p.map(|v| v + reach)], |i| found.push(i));
            work.pay(found.len() + 1)?;
            found.sort_unstable();
            let far = |q: &V3| hypot(&sub(p, *q));
            let best = found.into_iter().map(|i| on_segment(p, self.seam[i].ends)).reduce(|a, b| if far(&b) < far(&a) { b } else { a });
            if let Some(q) = best.filter(|q| far(q) <= reach) {
                return Ok(q);
            }
            reach *= 3.0;
            if reach > 1e7 {
                return Err(stuck().near(p));
            }
        }
    }

    /// How deep each contact goes into its solid, so that straight pieces between
    /// two contacts do not hang over a hollow surface.
    fn depths(&self, path: &Path, side: usize, work: &mut Work) -> Result<Vec<f64>> {
        let n = path.balls.len();
        let mut depth = vec![0.05 * self.deep * self.r; n];
        for i in 0..if path.closed { n } else { n - 1 } {
            let (a, b) = (&path.balls[i], &path.balls[(i + 1) % n]);
            if a.turning || b.turning {
                continue;
            }
            let [p, q] = [a, b].map(|s| add(s.centre, s.away[side], -self.r));
            let gap = self.skins[side].near(scale(add(p, q, 1.0), 0.5), work)?.d;
            let need = (0.05 * self.deep * self.r + 1.3 * gap).min(0.05 * self.r);
            for k in [i, (i + 1) % n] {
                depth[k] = depth[k].max(need);
            }
        }
        Ok(depth)
    }

    /// The place of the joint behind each ball. While the ball turns in an inner
    /// corner this is the corner itself, which is never the nearest place.
    fn joints(&self, path: &Path, work: &mut Work) -> Result<Vec<V3>> {
        let balls = &path.balls;
        let n = balls.len();
        let behind = |b: &Ball| {
            if self.further > 0.0 {
                return b.centre;
            }
            // Where the planes of both contacts meet, seen from the centre.
            let c = dot(b.away[0], b.away[1]);
            add(b.centre, add(b.away[0], b.away[1], 1.0), -self.r / (1.0 + c).max(0.2))
        };
        let mut joints = balls.iter().map(|b| self.joint(behind(b), work)).collect::<Result<Vec<V3>>>()?;
        for i in 0..n {
            let j = (i + 1) % n;
            if self.further > 0.0 || balls[i].turning || !balls[j].turning {
                continue;
            }
            let count = (0..n).take_while(|k| balls[(j + k) % n].turning).count();
            let (a, b) = (&balls[i], &balls[(j + count) % n]);
            // Where the walls behind three contacts meet.
            let turned = usize::from(dot(a.away[1], b.away[1]) < dot(a.away[0], b.away[0]));
            let [p, q, s] = [a.away[turned], b.away[turned], a.away[1 - turned]];
            let size = dot(p, cross(q, s));
            if size.abs() < 0.05 {
                continue;
            }
            let way = add(add(cross(q, s), cross(s, p), 1.0), cross(p, q), 1.0);
            let corner = self.joint(add(a.centre, way, -self.r / size), work)?;
            for k in 0..count {
                joints[(j + k) % n] = corner;
            }
        }
        Ok(joints)
    }

    /// A hidden point below the surface. Where the next one lies on another wall of an
    /// inner corner, go down into that corner, so that no tunnel stays open along it.
    fn under(&self, feet: &[Near], i: usize, lean: V3, closed: bool) -> V3 {
        let (a, deep) = (&feet[i], self.deep * self.r);
        let next = if i + 1 < feet.len() { feet.get(i + 1) } else { feet.first().filter(|_| closed) };
        if let Some(b) = next {
            let (c, way) = (dot(a.away, b.away), sub(b.at, a.at));
            let (over, back) = (dot(way, a.away), -dot(way, b.away));
            if c < 0.985 && c > -0.9 && over > 1e-6 && back > 1e-6 {
                // The point on both planes that is nearest to this one.
                let t = back / (1.0 - c * c);
                let corner = add(add(a.at, b.away, -t), a.away, c * t);
                return add(corner, unit(add(a.away, b.away, 1.0)), -deep);
            }
        }
        add(a.at, lean, deep)
    }

    /// The solid between the ball and the joint.
    fn fill(&self, path: &Path, work: &mut Work) -> Result<Body> {
        let (r, balls, closed) = (self.r, &path.balls, path.closed);
        let depth = [self.depths(path, 0, work)?, self.depths(path, 1, work)?];
        let joints = self.joints(path, work)?;
        let into = |side: usize| balls.iter().map(|b| scale(b.away[side], -1.0)).collect::<Vec<V3>>();
        let into = [into(0), into(1)];
        let both: Vec<V3> = into[0].iter().zip(&into[1]).map(|(a, b)| add(*a, *b, 1.0)).collect();

        // Points that stay hidden in the solids: below each contact, along both faces, and below the joint.
        let mut hidden = [Vec::new(), Vec::new()];
        for side in [0, 1] {
            for k in 0..SIDE {
                let t = k as f64 / SIDE as f64;
                let line = |i: usize| {
                    let contact = add(balls[i].centre, into[side][i], r);
                    add(contact, sub(joints[i], contact), t)
                };
                let mut row: Vec<V3> = (0..balls.len()).map(line).collect();
                let lean = lean(&row, &into[side], closed, 0.3 * r);
                let feet = if k > 0 { row.iter().map(|p| self.skins[side].near(*p, work)).collect::<Result<Vec<_>>>()? } else { vec![] };
                for (i, p) in row.iter_mut().enumerate() {
                    *p = if k == 0 {
                        // Go on along the first piece of the arc, so that it meets the surface exactly at the contact.
                        let first = add(balls[i].centre, between(into[side][i], into[1 - side][i], 1.0 / self.steps as f64), r);
                        let inside = add(*p, lean[i], depth[side][i]);
                        let further = add(inside, sub(*p, first), self.further);
                        let hides = self.further == 0.0 || balls[i].turning || self.skins[side].near(further, work)?.d < 0.0;
                        if hides {
                            further
                        } else {
                            inside
                        }
                    } else {
                        self.under(&feet, i, lean[i], closed)
                    };
                }
                hidden[side].push(row);
            }
        }
        let below = lean(&joints, &both, closed, 0.3 * r);

        let mut mesh = Weld::default();
        let mut rings: Vec<Vec<u32>> = Vec::new();
        for (i, ball) in balls.iter().enumerate() {
            let mut ring = vec![hidden[0][0][i]];
            ring.extend((1..self.steps).map(|k| add(ball.centre, between(into[0][i], into[1][i], k as f64 / self.steps as f64), r)));
            ring.extend(hidden[1].iter().map(|row| row[i]));
            ring.push(add(joints[i], below[i], self.deep * r));
            ring.extend(hidden[0][1..].iter().rev().map(|row| row[i]));
            rings.push(ring.into_iter().map(|p| mesh.point(p)).collect());
        }
        let (n, width) = (rings.len(), rings[0].len());
        for i in 0..if path.closed { n } else { n - 1 } {
            let (a, b) = (&rings[i], &rings[(i + 1) % n]);
            for k in 0..width {
                let l = (k + 1) % width;
                mesh.face([a[k], a[l], b[l]]);
                mesh.face([a[k], b[l], b[k]]);
            }
        }
        if !path.closed {
            let middle = self.steps + SIDE;
            for k in 1..width - 1 {
                let (p, q) = ((middle + k) % width, (middle + k + 1) % width);
                mesh.face([rings[0][middle], rings[0][q], rings[0][p]]);
                mesh.face([rings[n - 1][middle], rings[n - 1][p], rings[n - 1][q]]);
            }
        }
        mesh.body()
    }
}

/// Points at one place are one point, and faces that vanish are left out.
#[derive(Default)]
struct Weld {
    known: HashMap<[i64; 3], u32>,
    points: Vec<V3>,
    faces: Vec<[u32; 3]>,
}
impl Weld {
    fn point(&mut self, p: V3) -> u32 {
        let p = p.map(grid);
        *self.known.entry(p.map(|v| (v * 2e4).round() as i64)).or_insert_with(|| {
            self.points.push(p);
            self.points.len() as u32 - 1
        })
    }
    fn face(&mut self, t: [u32; 3]) {
        if t[0] != t[1] && t[1] != t[2] && t[2] != t[0] {
            self.faces.push(t);
        }
    }
    fn body(mut self) -> Result<Body> {
        let at = |v: u32| sub(self.points[v as usize], self.points[0]);
        let volume: f64 = self.faces.iter().map(|t| dot(at(t[0]), cross(at(t[1]), at(t[2])))).sum();
        if volume < 0.0 {
            self.faces.iter_mut().for_each(|t| t.swap(1, 2));
        }
        body(&self.points, &self.faces.concat())
    }
}

/// Is there an inner corner here? Not where the two surfaces go on as one, and
/// not at the rim of a face that ends where the other solid begins.
fn is_open(skins: &[Skin; 2], s: &Seam, r: f64, work: &mut Work) -> Result<bool> {
    let c = dot(s.normals[0], s.normals[1]);
    if hypot(&sub(s.ends[0], s.ends[1])) < 1e-5 || !(-0.995..=FADED).contains(&c) {
        return Ok(false);
    }
    let (middle, step) = (scale(add(s.ends[0], s.ends[1], 1.0), 0.5), 0.01 * r);
    for side in [0, 1] {
        // Along this face, away from the other solid.
        let (own, other) = (s.normals[side], s.normals[1 - side]);
        let along = unit(add(other, own, -c));
        if skins[side].near(add(middle, along, step), work)?.d.abs() > 0.5 * step {
            return Ok(false);
        }
    }
    Ok(true)
}

/// One solid for every joint of two solids that a ball can roll along.
pub fn fillers(a: &Body, b: &Body, seam: &[Seam], [r, steps]: [f64; 2], [deep, further, pace, size]: [f64; 4], work: &mut Work) -> Result<Vec<Body>> {
    let r = r * size;
    if seam.is_empty() {
        return Ok(vec![]);
    }
    let lines = Tree::new(seam.iter().map(|s| bounds(s.ends)).collect());
    let skins = [Skin::new(a, r), Skin::new(b, r)];
    let mut open = Vec::new();
    for s in seam {
        if is_open(&skins, s, r, work)? {
            open.push(*s);
        }
    }
    let mut count: HashMap<[u64; 3], (V3, u32)> = HashMap::new();
    for p in open.iter().flat_map(|s| s.ends) {
        count.entry(p.map(|v| (v + 0.0).to_bits())).or_insert((p, 0)).1 += 1;
    }
    let ends = count.into_values().filter(|(_, n)| *n == 1).map(|(p, _)| p).collect();
    let roller = Roller { skins, seam, lines, ends, r, steps: steps as usize, deep, further, pace };
    let mut paths: Vec<Path> = Vec::new();
    for s in &open {
        let c = dot(s.normals[0], s.normals[1]);
        let middle = scale(add(s.ends[0], s.ends[1], 1.0), 0.5);
        let guess = add(middle, add(s.normals[0], s.normals[1], 1.0), r / (1.0 + c));
        let Some(start) = roller.settle(guess, work)?.filter(|b| !b.faded()) else { continue };
        // A ball that ended up far away belongs to another joint.
        let mut covered = hypot(&sub(roller.joint(start.centre, work)?, middle)) > r;
        for p in &paths {
            work.pay(p.balls.len())?;
            let n = p.balls.len();
            covered |= (0..n).any(|i| {
                let line = [p.balls[i].centre, p.balls[if p.closed { (i + 1) % n } else { (i + 1).min(n - 1) }].centre];
                hypot(&sub(start.centre, on_segment(start.centre, line))) < 0.5 * r
            });
        }
        if covered {
            continue;
        }
        let mut path = roller.follow(start, 1.0, work)?;
        if !path.closed {
            let mut back = roller.follow(start, -1.0, work)?.balls;
            back.reverse();
            back.pop();
            back.append(&mut path.balls);
            path.balls = back;
        }
        if path.balls.len() > 2 {
            paths.push(path);
        }
    }
    paths.into_iter().map(|p| roller.fill(&roller.dress(p), work)).collect()
}
