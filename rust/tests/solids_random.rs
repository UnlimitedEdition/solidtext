//! Random solids against a separate calculation: a point is inside the result
//! exactly when the rule for cut, union or intersect says so about the inputs.
//! More rounds: ROUNDS=20000 SEED=7 cargo test --release --test solids_random -- --nocapture
use solidtext::scene::{apply, pose, Scene};
use solidtext::{glb, open};

type V3 = [f64; 3];
type Triangles = Vec<[V3; 3]>;

fn triangles(scene: &Scene, index: usize) -> Triangles {
    let (part, shape) = scene.parts().nth(index).expect("part");
    let m = pose(part, 0.0);
    shape.mesh.indices.chunks_exact(3).map(|t| std::array::from_fn(|k| apply(&m, shape.mesh.positions[t[k] as usize]))).collect()
}

/// Winding number from solid angles (Van Oosterom and Strackee). Shares nothing with the program.
fn winding(mesh: &Triangles, q: V3) -> f64 {
    let dot = |a: V3, b: V3| a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    let mut sum = 0.0;
    for t in mesh {
        let [a, b, c] = t.map(|p| [p[0] - q[0], p[1] - q[1], p[2] - q[2]]);
        let [x, y, z] = [a, b, c].map(|v| dot(v, v).sqrt());
        let det = a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0]);
        sum += 2.0 * det.atan2(x * y * z + dot(a, b) * z + dot(b, c) * x + dot(c, a) * y);
    }
    sum / (4.0 * std::f64::consts::PI)
}

struct Random(u64);
impl Random {
    fn next(&mut self, n: u64) -> u64 {
        self.0 = self.0.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
        (self.0 >> 33) % n
    }
    fn pick<'a>(&mut self, list: &[&'a str]) -> &'a str {
        list[self.next(list.len() as u64) as usize]
    }
    fn real(&mut self) -> f64 {
        self.next(1 << 30) as f64 / (1u64 << 30) as f64
    }
}

/// One solid. `level` 0 keeps to a coarse grid and quarter turns, so that faces
/// often coincide; 1 adds ordinary angles about one axis; 2 turns freely.
fn shape(r: &mut Random, level: u64) -> String {
    let size = |r: &mut Random| if level < 2 { format!("{}mm", 10 * (1 + r.next(4))) } else { format!("{:.3}mm", 8.0 + 30.0 * r.real()) };
    let (a, b, c) = (size(r), size(r), size(r));
    let sides = r.pick(&["4", "8", "12", "24"]);
    let form = match r.next(8) {
        0..=2 => format!("box({a},{b},{c})"),
        3 => format!("cylinder({a},{b},{sides})"),
        4 => format!("tube({a} + 5mm,{a},{b},{sides})"),
        5 => format!("sphere({a},{sides})").replace(",4)", ",8)"),
        6 => format!("cone({a},0mm,{b},{sides})"),
        _ => format!("extrude({b},0mm,0mm,{a},0mm,{a},{c},{a} / 2,{c} / 2,0mm,{c})"),
    };
    let place = |r: &mut Random| if level < 2 { format!("{}mm", 5 * (r.next(9) as i64 - 4)) } else { format!("{:.3}mm", 40.0 * r.real() - 20.0) };
    let (x, y, z) = (place(r), place(r), place(r));
    let turn = |r: &mut Random| match level {
        0 => r.pick(&["0deg", "0deg", "90deg", "180deg", "-90deg"]).to_string(),
        _ => format!("{:.2}deg", 360.0 * r.real()),
    };
    let turns = match level {
        1 => format!("0deg,{},0deg", turn(r)),
        _ => format!("{},{},{}", turn(r), turn(r), turn(r)),
    };
    format!("{form} color #ffffff at({x},{y},{z}) rotate({turns});")
}

#[test]
fn every_point_is_where_the_rule_puts_it() {
    let read = |name: &str, default: u64| std::env::var(name).ok().and_then(|v| v.parse().ok()).unwrap_or(default);
    let (rounds, mut r) = (read("ROUNDS", 600), Random(read("SEED", 1)));
    let (mut built, mut refused, mut points, mut hits) = ([0u64; 3], [0u64; 3], 0u64, 0u64);
    for round in 0..rounds {
        let level = round % 3;
        let op = r.pick(&["cut", "union", "intersect"]);
        let list: Vec<String> = (0..2 + r.next(3)).map(|i| format!("part p{i} = {}", shape(&mut r, level))).collect();
        let inputs = open(&format!("solidtext 0.7; scene S {{ {} }}", list.join(" ")), &[]).unwrap_or_else(|e| panic!("{list:?}\n{e}"));
        let source = format!("solidtext 0.7; scene S {{ part r = {op} {{ {} }} color #ffffff; }}", list.join(" "));
        let result = match open(&source, &[]) {
            Ok(scene) => scene,
            Err(e) => {
                assert_eq!(e.code, "G_SOLID", "{source}\n{e}");
                if !e.message.starts_with("Nothing") {
                    refused[level as usize] += 1;
                    if std::env::var("SHOW").is_ok() {
                        println!("{source}\n{e}");
                    }
                }
                continue;
            }
        };
        built[level as usize] += 1;
        if let Err(e) = glb::encode(&result, 0.0) {
            panic!("{source}\n{e}");
        }
        let solids: Vec<Triangles> = (0..list.len()).map(|i| triangles(&inputs, i)).collect();
        let made = triangles(&result, 0);
        let [low, high] = inputs.bounds;
        for _ in 0..40 {
            let q: V3 = std::array::from_fn(|i| low[i] + (high[i] - low[i]) * r.real());
            let w: Vec<f64> = solids.iter().map(|s| winding(s, q)).collect();
            // A point almost on a surface has no clear answer.
            if w.iter().any(|w| (w - w.round()).abs() > 1e-6) {
                continue;
            }
            let inside: Vec<bool> = w.iter().map(|w| w.round() != 0.0).collect();
            let expected = match op {
                "cut" => inside[0] && !inside[1..].contains(&true),
                "union" => inside.contains(&true),
                _ => !inside.contains(&false),
            };
            let found = winding(&made, q);
            assert!((found - f64::from(u8::from(expected))).abs() < 1e-3, "{q:?}: {found}, expected {expected}\n{source}");
            points += 1;
            hits += u64::from(expected);
        }
    }
    println!("built {built:?}, refused {refused:?}, points {points}, inside {hits}");
    let (all, no): (u64, u64) = (built.iter().sum(), refused.iter().sum());
    assert!(all > rounds / 2 && hits > points / 20, "too little was checked: {all} solids, {hits} of {points} points inside");
    assert!(no * 20 < rounds, "{no} of {rounds} were refused");
}

/// Boxes on a coarse grid can be counted cell by cell. The program must give
/// exactly that volume, and may refuse only a result that touches itself.
#[test]
fn boxes_on_a_grid_match_a_count_of_cells() {
    const N: usize = 9;
    let rounds = std::env::var("ROUNDS").ok().and_then(|v| v.parse().ok()).unwrap_or(600u64);
    let mut r = Random(std::env::var("SEED").ok().and_then(|v| v.parse().ok()).unwrap_or(1) + 99);
    let (mut built, mut refused, mut empty) = (0, 0, 0);
    for _ in 0..rounds {
        let op = r.pick(&["cut", "union", "intersect"]);
        let boxes: Vec<[[usize; 2]; 3]> = (0..2 + r.next(5))
            .map(|_| {
                std::array::from_fn(|_| {
                    let from = r.next(5) as usize;
                    [from, from + 1 + r.next(3) as usize]
                })
            })
            .collect();
        let inside = |b: &[[usize; 2]; 3], c: [usize; 3]| (0..3).all(|i| b[i][0] <= c[i] && c[i] < b[i][1]);
        // Cells are shifted by one, so that every cell has neighbours.
        let full = |x: usize, y: usize, z: usize| {
            let Some(c) = [x, y, z].map(|v| v.checked_sub(1)).into_iter().collect::<Option<Vec<_>>>() else { return false };
            let c = [c[0], c[1], c[2]];
            match op {
                "cut" => inside(&boxes[0], c) && !boxes[1..].iter().any(|b| inside(b, c)),
                "union" => boxes.iter().any(|b| inside(b, c)),
                _ => boxes.iter().all(|b| inside(b, c)),
            }
        };
        let mut count = 0;
        let mut pinched = false;
        for x in 0..N {
            for y in 0..N {
                for z in 0..N {
                    count += usize::from(full(x, y, z));
                    // Around each corner, material and space must each be one piece joined by faces.
                    let cell = |i: usize| full(x + (i & 1), y + (i >> 1 & 1), z + (i >> 2));
                    for side in [true, false] {
                        let own: Vec<usize> = (0..8).filter(|i| cell(*i) == side).collect();
                        let mut seen = own.iter().take(1).copied().collect::<Vec<_>>();
                        let mut k = 0;
                        while k < seen.len() {
                            let next: Vec<usize> = [1, 2, 4].iter().map(|b| seen[k] ^ b).filter(|i| own.contains(i) && !seen.contains(i)).collect();
                            seen.extend(next);
                            k += 1;
                        }
                        pinched |= seen.len() != own.len();
                    }
                }
            }
        }
        let list: Vec<String> = boxes
            .iter()
            .enumerate()
            .map(|(i, b)| {
                let size = b.map(|[a, c]| format!("{}mm", 10 * (c - a))).join(",");
                let at = b.map(|[a, c]| format!("{}mm", 5 * (a + c))).join(",");
                format!("part p{i} = box({size}) at({at});")
            })
            .collect();
        let source = format!("solidtext 0.7; scene S {{ part r = {op} {{ {} }} color #ffffff; }}", list.join(" "));
        match open(&source, &[]) {
            Ok(scene) => {
                assert!((scene.volume() - 1000.0 * count as f64).abs() < 1e-6, "{} is not {count} cells\n{source}", scene.volume());
                assert!(!pinched, "accepted a result that touches itself\n{source}");
                built += 1;
            }
            Err(e) if e.message.starts_with("Nothing") => empty += 1,
            Err(e) => {
                assert!(pinched, "refused without a reason: {e}\n{source}");
                refused += 1;
            }
        }
    }
    println!("built {built}, refused {refused}, empty {empty}");
    assert!(built > rounds / 5 && refused > 0);
}
