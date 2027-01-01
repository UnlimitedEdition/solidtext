//! Exact signs for plane geometry. A fast floating-point filter decides almost
//! every case; the rest is computed with whole numbers of any size.
use std::cmp::Ordering;

pub type P2 = [f64; 2];

/// A whole number of any size: a sign and a magnitude, lowest word first.
#[derive(Clone, Debug)]
struct Big {
    negative: bool,
    words: Vec<u32>,
}

impl Big {
    fn new(negative: bool, mut words: Vec<u32>) -> Self {
        while words.last() == Some(&0) {
            words.pop();
        }
        Big { negative, words }
    }
    fn shifted(negative: bool, mantissa: u64, bits: u32) -> Self {
        let mut words = vec![0; bits as usize / 32];
        let wide = u128::from(mantissa) << (bits % 32);
        words.extend([wide as u32, (wide >> 32) as u32, (wide >> 64) as u32]);
        Big::new(negative, words)
    }
    fn size(a: &[u32], b: &[u32]) -> Ordering {
        a.len().cmp(&b.len()).then_with(|| a.iter().rev().cmp(b.iter().rev()))
    }
    fn plus(&self, other: &Big, flip: bool) -> Big {
        let negative = other.negative != flip;
        let (a, b) = (&self.words, &other.words);
        if self.negative == negative {
            let mut carry = 0u64;
            let mut words = Vec::with_capacity(a.len().max(b.len()) + 1);
            for i in 0..a.len().max(b.len()) {
                carry += u64::from(*a.get(i).unwrap_or(&0)) + u64::from(*b.get(i).unwrap_or(&0));
                words.push(carry as u32);
                carry >>= 32;
            }
            words.push(carry as u32);
            return Big::new(negative, words);
        }
        let (large, small, sign) = if Big::size(a, b) == Ordering::Less { (b, a, negative) } else { (a, b, self.negative) };
        let mut borrow = 0i64;
        let mut words = Vec::with_capacity(large.len());
        for (i, w) in large.iter().enumerate() {
            let d = i64::from(*w) - i64::from(*small.get(i).unwrap_or(&0)) + borrow;
            words.push(d as u32);
            borrow = d >> 32;
        }
        Big::new(sign, words)
    }
    fn times(&self, other: &Big) -> Big {
        let mut words = vec![0u32; self.words.len() + other.words.len()];
        for (i, x) in self.words.iter().enumerate() {
            let mut carry = 0u64;
            for (j, y) in other.words.iter().enumerate() {
                carry += u64::from(*x) * u64::from(*y) + u64::from(words[i + j]);
                words[i + j] = carry as u32;
                carry >>= 32;
            }
            words[i + other.words.len()] = carry as u32;
        }
        Big::new(self.negative != other.negative, words)
    }
    fn sign(&self) -> i32 {
        if self.words.is_empty() {
            0
        } else if self.negative {
            -1
        } else {
            1
        }
    }
}

/// Every coordinate as a whole number times one shared power of two.
fn whole(values: &[f64]) -> Vec<Big> {
    let parts: Vec<(bool, u64, u32)> = values
        .iter()
        .map(|v| {
            let bits = v.to_bits();
            let exponent = (bits >> 52 & 2047) as u32;
            let fraction = bits & ((1 << 52) - 1);
            (v.is_sign_negative(), fraction + if exponent > 0 { 1 << 52 } else { 0 }, exponent.max(1))
        })
        .collect();
    let base = parts.iter().filter(|p| p.1 != 0).map(|p| p.2).min().unwrap_or(0);
    parts.iter().map(|(sign, m, e)| if *m == 0 { Big::new(false, vec![]) } else { Big::shifted(*sign, *m, e - base) }).collect()
}

/// The floating filter bound is (3 + 16u)u with u = 2^-53 (Shewchuk, 1997).
const BOUND: f64 = 3.330_669_073_875_471_6e-16;

/// 1 when a, b, c turn counterclockwise, -1 when clockwise, 0 when on one line.
pub fn orient(a: P2, b: P2, c: P2) -> i32 {
    let left = (a[0] - c[0]) * (b[1] - c[1]);
    let right = (a[1] - c[1]) * (b[0] - c[0]);
    let (d, bound) = (left - right, BOUND * (left.abs() + right.abs()));
    // The absolute guard sends possible product underflow to the exact path.
    if d.abs() > bound && d.abs() > 1e-290 {
        return if d > 0.0 { 1 } else { -1 };
    }
    let v = whole(&[a[0], a[1], b[0], b[1], c[0], c[1]]);
    let minus = |i: usize, j: usize| v[i].plus(&v[j], true);
    minus(2, 0).times(&minus(5, 1)).plus(&minus(4, 0).times(&minus(3, 1)), true).sign()
}

/// Sign of the area inside a loop, exactly.
pub fn area_sign(points: &[P2]) -> i32 {
    let v = whole(&points.concat());
    let n = points.len();
    let mut area = Big::new(false, vec![]);
    for i in 0..n {
        let j = (i + 1) % n;
        area = area.plus(&v[2 * i].times(&v[2 * j + 1]), false).plus(&v[2 * j].times(&v[2 * i + 1]), true);
    }
    area.sign()
}

pub fn separated(a: f64, b: f64, c: f64, d: f64) -> bool {
    (a < c && a < d && b < c && b < d) || (a > c && a > d && b > c && b > d)
}

/// Do two segments share any point?
pub fn touches(a: P2, b: P2, c: P2, d: P2) -> bool {
    if separated(a[0], b[0], c[0], d[0]) || separated(a[1], b[1], c[1], d[1]) {
        return false;
    }
    orient(a, b, c) * orient(a, b, d) <= 0 && orient(c, d, a) * orient(c, d, b) <= 0
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn exact_cases() {
        let e = f64::EPSILON / 2.0;
        assert_eq!(orient([0.5, 0.5], [12.0, 12.0], [24.0, 24.0]), 0);
        assert_ne!(orient([0.5 + e, 0.5], [12.0, 12.0], [24.0, 24.0]), 0);
        assert_eq!(orient([0.5 + e, 0.5], [12.0, 12.0], [24.0, 24.0]), -orient([0.5, 0.5 + e], [12.0, 12.0], [24.0, 24.0]));
        assert_eq!(orient([0.0, 0.0], [1e-200, 0.0], [0.0, 1e-200]), 1);
        assert_eq!(orient([1e5, 1e-300], [-1e5, 1e-300], [0.0, 1e-300]), 0);
        assert_eq!(area_sign(&[[0.0, 0.0], [1e-170, 0.0], [0.0, 1e-170]]), 1);
        assert_eq!(area_sign(&[[0.0, 0.0], [1.0, 1.0], [2.0, 2.0]]), 0);
    }
}
