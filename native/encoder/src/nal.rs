//! Encoder packets (Annex B, start codes) -> what an MP4 file holds (lengths in front, avcC / hvcC beside it).

/// The units between start codes.
pub fn split(d: &[u8]) -> Vec<&[u8]> {
    let (mut out, mut from, mut i) = (vec![], None, 0);
    while i + 3 <= d.len() {
        if d[i + 2] > 1 { i += 3; continue; }
        if d[i] == 0 && d[i + 1] == 0 && d[i + 2] == 1 {
            if let Some(f) = from { out.push(trim(&d[f..i])); }
            from = Some(i + 3);
            i += 3;
        } else { i += 1; }
    }
    if let Some(f) = from { out.push(trim(&d[f..])); }
    out.retain(|n| !n.is_empty());
    out
}
fn trim(mut d: &[u8]) -> &[u8] { while let [rest @ .., 0] = d { d = rest; } d }

#[derive(Default, Clone, PartialEq)]
pub struct Sets { pub vps: Vec<u8>, pub sps: Vec<u8>, pub pps: Vec<u8> }

/// One picture: its units with lengths in front; parameter sets go into `sets`, delimiters are dropped.
pub fn packet(d: &[u8], hevc: bool, sets: &mut Sets) -> Vec<u8> {
    let mut o = Vec::with_capacity(d.len() + 16);
    for n in split(d) {
        let t = if hevc { (n[0] >> 1) & 63 } else { n[0] & 31 };
        match (hevc, t) {
            (false, 7) | (true, 33) => sets.sps = n.to_vec(),
            (false, 8) | (true, 34) => sets.pps = n.to_vec(),
            (true, 32) => sets.vps = n.to_vec(),
            (false, 9) | (true, 35) => {}
            _ => { o.extend((n.len() as u32).to_be_bytes()); o.extend(n); }
        }
    }
    o
}

fn unescape(n: &[u8]) -> Vec<u8> {
    let (mut o, mut z) = (Vec::with_capacity(n.len()), 0);
    for &b in n { if z >= 2 && b == 3 { z = 0; continue; } z = if b == 0 { z + 1 } else { 0 }; o.push(b); }
    o
}

struct Bits<'a>(&'a [u8], usize);
impl Bits<'_> {
    fn u(&mut self, n: usize) -> u32 { (0..n).fold(0, |v, _| { let b = self.0.get(self.1 / 8).map_or(0, |x| x >> (7 - self.1 % 8) & 1); self.1 += 1; v << 1 | b as u32 }) }
    fn ue(&mut self) -> u32 { let mut z = 0; while z < 31 && self.u(1) == 0 { z += 1; } (1u32 << z) - 1 + self.u(z) }
}

/// avcC or hvcC. None until all the parameter sets are there.
pub fn config(s: &Sets, hevc: bool) -> Option<Vec<u8>> {
    if s.sps.len() < 4 || s.pps.is_empty() || (hevc && s.vps.is_empty()) { return None; }
    let unit = |o: &mut Vec<u8>, n: &[u8]| { o.extend((n.len() as u16).to_be_bytes()); o.extend(n); };
    let mut o = vec![1];
    if !hevc {
        o.extend(&s.sps[1..4]);
        o.extend([0xFF, 0xE1]);
        unit(&mut o, &s.sps);
        o.push(1);
        unit(&mut o, &s.pps);
        if matches!(s.sps[1], 100 | 110 | 122 | 144) { // High: colour format and depths
            let r = unescape(&s.sps);
            let mut b = Bits(&r, 32);
            b.ue();
            let c = b.ue();
            if c == 3 { b.u(1); }
            let (l, h) = (b.ue(), b.ue());
            o.extend([0xFC | c as u8, 0xF8 | l as u8, 0xF8 | h as u8, 0]);
        }
        return Some(o);
    }
    let r = unescape(&s.sps);
    if r.len() < 16 { return None; }
    let layers = (r[2] >> 1) & 7;
    o.extend(&r[3..15]); // profile, compatibility, constraints, level
    let mut b = Bits(&r, 15 * 8);
    if layers > 0 { // skip the sub-layer levels
        let f: Vec<(u32, u32)> = (0..layers).map(|_| (b.u(1), b.u(1))).collect();
        for _ in layers..8 { b.u(2); }
        for (p, l) in f { b.1 += 88 * p as usize + 8 * l as usize; }
    }
    b.ue();
    let c = b.ue();
    if c == 3 { b.u(1); }
    b.ue(); b.ue();
    if b.u(1) == 1 { for _ in 0..4 { b.ue(); } }
    let (l, h) = (b.ue(), b.ue());
    o.extend([0xF0, 0, 0xFC, 0xFC | c as u8, 0xF8 | l as u8, 0xF8 | h as u8, 0, 0, (layers + 1) << 3 | (r[2] & 1) << 2 | 3, 3]);
    for (t, n) in [(32, &s.vps), (33, &s.sps), (34, &s.pps)] { o.extend([0x80 | t, 0, 1]); unit(&mut o, n); }
    Some(o)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn splits_and_repacks() {
        let d = [0, 0, 0, 1, 9, 0x10, 0, 0, 0, 1, 0x67, 77, 0, 40, 5, 0, 0, 1, 0x68, 1, 2, 0, 0, 1, 0x65, 8, 0, 0, 3, 1, 7];
        let mut s = Sets::default();
        assert_eq!(packet(&d, false, &mut s), [0, 0, 0, 7, 0x65, 8, 0, 0, 3, 1, 7]);
        assert_eq!((s.sps.as_slice(), s.pps.as_slice()), (&[0x67, 77, 0, 40, 5][..], &[0x68, 1, 2][..]));
        assert_eq!(config(&s, false).unwrap()[..6], [1, 77, 0, 40, 0xFF, 0xE1]);
    }
}
