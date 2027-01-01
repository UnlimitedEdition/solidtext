//! Numbers: small vectors, stable rounding, and the shortest decimal text.
pub type V3 = [f64; 3];

/// Length of a vector, scaled so that it neither overflows nor underflows.
pub fn hypot(v: &[f64]) -> f64 {
    let max = v.iter().fold(0.0_f64, |m, x| m.max(x.abs()));
    if max == 0.0 || !max.is_finite() {
        return max;
    }
    let (mut sum, mut correction) = (0.0, 0.0);
    for x in v {
        let n = x.abs() / max;
        let term = n * n - correction;
        let next = sum + term;
        correction = (next - sum) - term;
        sum = next;
    }
    f64::sqrt(sum) * max
}

pub fn sub(a: V3, b: V3) -> V3 {
    [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}
pub fn add(a: V3, b: V3, k: f64) -> V3 {
    [a[0] + k * b[0], a[1] + k * b[1], a[2] + k * b[2]]
}
pub fn scale(a: V3, k: f64) -> V3 {
    a.map(|v| v * k)
}
pub fn dot(a: V3, b: V3) -> f64 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}
pub fn cross(a: V3, b: V3) -> V3 {
    [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
}
pub fn unit(v: V3) -> V3 {
    let l = hypot(&v);
    v.map(|x| x / l)
}

/// To the nearest whole number, halves toward positive infinity.
pub fn round(x: f64) -> f64 {
    let low = x.floor();
    if x - low >= 0.5 {
        low + 1.0
    } else {
        low
    }
}

pub fn single(x: f64) -> f64 {
    f64::from(x as f32)
}

/// Shortest decimal text that reads back as the same number.
pub fn text(x: f64) -> String {
    if x == 0.0 {
        return "0".into();
    }
    let size = x.abs();
    if (1e-6..1e21).contains(&size) {
        return format!("{x}");
    }
    let s = format!("{x:e}");
    match s.split_once('e') {
        Some((digits, power)) if !power.starts_with('-') => format!("{digits}e+{power}"),
        _ => s,
    }
}

/// Fixed number of decimals, exact halves away from zero.
pub fn fixed(x: f64, digits: usize) -> String {
    let long = format!("{:.*}", digits + 60, x.abs());
    let cut = long.len() - 60;
    let mut kept: Vec<u8> = long.as_bytes()[..cut].to_vec();
    if long.as_bytes()[cut] >= b'5' {
        let mut i = kept.len();
        loop {
            if i == 0 {
                kept.insert(0, b'1');
                break;
            }
            i -= 1;
            match kept[i] {
                b'.' => {}
                b'9' => kept[i] = b'0',
                _ => {
                    kept[i] += 1;
                    break;
                }
            }
        }
    }
    if kept.last() == Some(&b'.') {
        kept.pop();
    }
    let s = String::from_utf8(kept).expect("digits");
    if x < 0.0 && s.bytes().any(|b| (b'1'..=b'9').contains(&b)) {
        format!("-{s}")
    } else {
        s
    }
}

/// At most this many decimals, without trailing zeros.
pub fn trimmed(x: f64, digits: usize) -> String {
    text(fixed(x, digits).parse().unwrap_or(x))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn decimals() {
        assert_eq!(text(0.1), "0.1");
        assert_eq!(text(-0.0), "0");
        assert_eq!(text(1e21), "1e+21");
        assert_eq!(text(1.5e-7), "1.5e-7");
        assert_eq!(fixed(0.125, 2), "0.13");
        assert_eq!(fixed(9.995, 2), "9.99"); // just below the half
        assert_eq!(fixed(99.5, 0), "100");
        assert_eq!(fixed(-0.001, 2), "0.00");
        assert_eq!(trimmed(12.50, 2), "12.5");
        assert_eq!(round(-2.5), -2.0);
        assert_eq!(round(0.49999999999999994), 0.0);
        assert_eq!(hypot(&[3.0, 4.0]), 5.0);
    }
}
