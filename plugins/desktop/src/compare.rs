//! What differs between the picture of the page and the one of the window, for tests/same, which knows what is in each place.
use rune::rune_json::{Value, json};
use rune::ImageLimits;
use rune::tooling::RgbaFrame;

use crate::ui::{number, string};

const EDGE: usize = 3; // what the farthest place that is looked at needs around it

struct Pair<'a> {
    page: &'a [u8],
    window: &'a [u8],
    width: usize,
    height: usize,
}

impl Pair<'_> {
    fn is_same(&self, i: usize) -> bool {
        self.page[i * 4..i * 4 + 3] == self.window[i * 4..i * 4 + 3]
    }

    /// Whether one of the two is darker, lighter or of another color there than all that the other has there and beside: the edges of the letters are never the same, but a line, a color or a letter is.
    fn differs(&self, i: usize, other: usize, limit: u8) -> bool {
        let is_out = |one: &[u8], i: usize, two: &[u8], other: usize| (0..3).any(|color| {
            let (mut low, mut high) = (255, 0);
            for row in 0..3 {
                for at in 0..3 {
                    if let Some(&now) = (other + row * self.width + at).checked_sub(self.width + 1).and_then(|beside| two.get(beside * 4 + color)) {
                        low = now.min(low);
                        high = now.max(high);
                    }
                }
            }
            let now = one[i * 4 + color];
            now < low.saturating_sub(limit) || now > high.saturating_add(limit)
        });
        is_out(self.page, i, self.window, other) || is_out(self.window, other, self.page, i)
    }

    /// How far the window has an element from where the page has it, in pixels, and how many of its pixels differ once it is moved back.
    fn moved(&self, [left, top, right, bottom]: [usize; 4], few: usize, limit: u8) -> (isize, isize, usize) {
        let all = || (top.max(EDGE)..bottom).flat_map(|row| (left.max(EDGE)..right).map(move |at| row * self.width + at));
        if all().all(|i| self.is_same(i)) {
            return (0, 0, 0);
        }
        let other = |i: usize, (x, y): (isize, isize)| i.wrapping_add_signed(y * self.width as isize + x);
        let sum = |to: (isize, isize), most: usize| {
            let mut sum = (to.0.unsigned_abs() + to.1.unsigned_abs()) * 20;
            for row in top.max(EDGE)..bottom {
                if sum >= most {
                    break;
                }
                for at in left.max(EDGE)..right {
                    let i = row * self.width + at;
                    let there = other(i, to);
                    sum += (0..3).map(|color| self.page[i * 4 + color].abs_diff(self.window[there * 4 + color])).max().unwrap_or(0) as usize;
                }
            }
            sum
        };
        let (mut best, mut least, mut count) = ((0, 0), sum((0, 0), usize::MAX) + 1, 0);
        for reach in [1, 3] { // a thin line fits far away too, so what is well where it is does not look there
            for y in -reach..=reach {
                for x in -reach..=reach {
                    let now = sum((x, y), least);
                    if now < least {
                        (best, least) = ((x, y), now);
                    }
                }
            }
            count = all().filter(|&i| self.differs(i, other(i, best), limit)).count();
            if count <= few {
                break;
            }
        }
        (best.0, best.1, count)
    }
}

/// A number of a list, in pixels.
fn pixels(list: &Value, i: usize) -> f64 {
    list.as_array().and_then(|list| list.get(i)).and_then(Value::as_f64).unwrap_or(0.0) * 2.0
}

fn sides(one: &Value, [width, height]: [usize; 2]) -> [usize; 4] {
    let at = |i: usize| pixels(one, i);
    let within = |side: f64, most: usize| (side.max(0.0) as usize).min(most - EDGE - 1);
    [within(at(0).floor(), width), within(at(1).floor(), height), within((at(0) + at(2)).ceil(), width), within((at(1) + at(3)).ceil(), height)]
}

/// The page, the window, and what differs in black, side by side.
fn save(pair: &Pair, file: &str) -> Result<(), String> {
    let mut all = Vec::with_capacity(pair.page.len() * 3);
    for row in 0..pair.height {
        let line = row * pair.width..(row + 1) * pair.width;
        all.extend_from_slice(&pair.page[line.start * 4..line.end * 4]);
        all.extend_from_slice(&pair.window[line.start * 4..line.end * 4]);
        for i in line {
            let far = (0..3).map(|color| pair.page[i * 4 + color].abs_diff(pair.window[i * 4 + color])).max().unwrap_or(0);
            all.extend_from_slice(&[255 - far, 255 - far, 255 - far, 255]);
        }
    }
    let png = rune::encode_png_rgba8(pair.width as u32 * 3, pair.height as u32, &all).map_err(|error| format!("{error:?}"))?;
    std::fs::write(file, png).map_err(|error| error.to_string())
}

/// `asked` has the file with the picture of the `page`, its `elements`, as [x, y, width, height, 1 if it is seen], and what is `shifted`, as [x, y, width, height, by], in points.
/// Says how far and how many pixels of each element, and the lines of pixels that differ outside of them.
pub fn compare(mut window: RgbaFrame, asked: &Value) -> Result<Value, String> {
    let (width, height) = (window.width as usize, window.height as usize);
    let bytes = std::fs::read(string(asked, "page")).map_err(|error| error.to_string())?;
    let (wide, tall, page) = rune::raster_rgba_contain(&bytes, window.width, window.height, ImageLimits::default()).map_err(|error| error.to_string())?;
    if (wide, tall) != (window.width, window.height) {
        return Err(format!("the page is {wide} by {tall}, and the window {width} by {height}"));
    }
    let list = |name: &str| asked.get(name).and_then(Value::as_array).map_or(&[][..], |all| all);
    let was = if list("shifted").is_empty() { Vec::new() } else { window.bytes.clone() };
    for one in list("shifted") {
        let of = |i: usize| pixels(one, i) as usize;
        for row in of(1)..of(1) + of(3) {
            for at in of(0)..of(0) + of(2) {
                let from = (row * width + (at + of(4)).min(of(0) + of(2) - 1)) * 4;
                let to = (row * width + at) * 4;
                window.bytes[to..to + 3].copy_from_slice(&was[from..from + 3]);
            }
        }
    }
    let pair = Pair { page: &page, window: &window.bytes, width, height };
    let limit = |name: &str| number(asked.get(name)).unwrap_or(0.0) as u8;
    let mut used = vec![0_u8; width * height]; // 1 is of an element, and 2 of one that something hides a part of, whose letters are as they are too
    let mut elements = Vec::new();
    for one in list("elements") {
        let [left, top, right, bottom] = sides(one, [width, height]);
        let is_seen = pixels(one, 4) > 0.0;
        for row in if is_seen { top.max(EDGE) } else { top }..bottom {
            for i in row * width + if is_seen { left.max(EDGE) } else { left }..row * width + right {
                used[i] = if is_seen || used[i] == 1 { 1 } else { 2 };
            }
        }
        let (x, y, count) = if is_seen { pair.moved([left, top, right, bottom], limit("few") as usize, limit("edge")) } else { (0, 0, 0) };
        elements.push(json!([x as i64, y as i64, count as i64]));
    }
    let mut lines: Vec<Value> = Vec::new();
    for row in 1..height - 1 {
        let mut from = None;
        for at in 1..width {
            let i = row * width + at;
            let is_wrong = at < width - 1 && used[i] != 1 && !pair.is_same(i) && pair.differs(i, i, limit(if used[i] == 2 { "edge" } else { "plain" }));
            match from {
                None if is_wrong => from = Some(at),
                Some(start) if !is_wrong => {
                    lines.push(json!([row as i64, start as i64, at as i64]));
                    from = None;
                }
                _ => {}
            }
        }
    }
    if let Some(file) = asked.get("save").and_then(Value::as_str) {
        save(&pair, file)?;
    }
    Ok(json!({ "elements": Value::Array(elements), "lines": Value::Array(lines) }))
}
