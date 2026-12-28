//! A spring that keeps its speed when it goes to another place: `r` is how long it takes to answer, in seconds, and `z` below 1 lets it go over its end a bit.
//! With `z` 0 it is no spring: it eases out from where it is and is there after `r`, and below 0 it goes evenly.
use std::f32::consts::TAU;

#[derive(Clone, Copy)]
pub struct How {
    pub r: f32,
    pub z: f32,
}

pub const MOVE: How = How { r: 0.36, z: 1.0 };
/// A sidebar that a button shows or hides, as in the page.
pub const SLIDE: How = How { r: 0.2, z: 0.0 };
/// A sidebar over the conversation, as the drawers of UI SDK, which say 0.34 and are 1.5% faster.
pub const DRAWER: How = How { r: 0.335, z: 1.0 };
/// The same with less motion, which only fades.
pub const EVEN: How = How { r: 0.15, z: -1.0 };
pub const THROWN: How = How { r: 0.4, z: 0.86 };
pub const FADE: How = How { r: 0.3, z: 1.0 };
/// What folds, and all that it pushes.
pub const CLOSE: How = How { r: 0.12, z: 0.0 };
pub const OPEN: How = How { r: 0.16, z: 0.0 };
/// Of an arrow that turns, which is there in less than 200 ms.
pub const ARROW: How = How { r: 0.15, z: 1.0 };

#[derive(Clone)]
pub struct Spring {
    pub x: f32,
    pub to: f32,
    pub v: f32,
    how: How,
    /// Where it eased out from, and for how long.
    from: f32,
    t: f32,
    /// How near its end it is there.
    eps: f32,
}

impl Spring {
    pub fn new(x: f32, eps: f32) -> Self {
        Self { x, to: x, v: 0.0, how: MOVE, from: x, t: 0.0, eps }
    }

    pub fn go(&mut self, to: f32, how: How) {
        if to == self.to && self.how.z <= 0.0 {
            return; // it goes on as it was
        }
        (self.from, self.t) = (self.x, 0.0);
        (self.to, self.how) = (to, how);
    }

    pub fn put(&mut self, x: f32) {
        (self.x, self.to, self.v) = (x, x, 0.0);
    }

    /// There at once, or on its way.
    pub fn goes(&mut self, to: f32, how: How, now: bool) {
        if now { self.put(to) } else { self.go(to, how) }
    }

    pub fn still(&self) -> bool {
        if self.how.z <= 0.0 {
            return self.x == self.to;
        }
        (self.x - self.to).abs() < self.eps && self.v.abs() < self.eps * 30.0
    }

    /// Goes on for `dt` seconds, and says whether it still moves. It is the exact sum, so it ends in the same place with any frames.
    pub fn step(&mut self, dt: f32) -> bool {
        if self.still() {
            self.put(self.to);
            return false;
        }
        if self.how.z <= 0.0 {
            self.t += dt;
            let time = (self.t / self.how.r).min(1.0);
            let (gone, speed) = if self.how.z < 0.0 { (time, 1.0) } else { ease_out(time) };
            self.x = if gone < 1.0 { self.from + (self.to - self.from) * gone } else { self.to };
            self.v = (self.to - self.from) * speed / self.how.r;
            return true;
        }
        let (w, d, v, z) = (TAU / self.how.r, self.x - self.to, self.v, self.how.z);
        if z >= 1.0 {
            let (c, e) = (v + w * d, (-w * dt).exp());
            self.x = self.to + (d + c * dt) * e;
            self.v = (v - w * c * dt) * e;
        } else {
            let (a, q) = (z * w, w * (1.0 - z * z).sqrt());
            let (e, sin, cos) = ((-a * dt).exp(), (q * dt).sin(), (q * dt).cos());
            self.x = self.to + e * (d * cos + (v + a * d) / q * sin);
            self.v = e * (v * cos - (a * v + w * w * d) / q * sin);
        }
        true
    }
}

/// --ease-out of the page, cubic-bezier(0.23, 1, 0.32, 1): how much is gone at a part of its time, and how fast it goes then.
fn ease_out(time: f32) -> (f32, f32) {
    if time >= 1.0 {
        return (1.0, 0.0);
    }
    let (mut low, mut high) = (0.0f32, 1.0f32);
    for _ in 0..24 {
        let s = (low + high) / 2.0;
        let left = 1.0 - s;
        if 3.0 * left * s * (0.23 * left + 0.32 * s) + s.powi(3) < time { low = s } else { high = s }
    }
    let (s, left) = (low, 1.0 - low);
    let across = 3.0 * (0.23 * left * left + 0.18 * left * s + 0.68 * s * s);
    (1.0 - left.powi(3), 3.0 * left * left / across)
}

/// How much something gives when it is taken `over` its end.
pub fn rubber(over: f32, size: f32) -> f32 {
    over * size * 0.55 / (size + 0.55 * over.abs())
}

/// How much further something that is let go with a speed would get.
pub fn project(v: f32) -> f32 {
    v * 0.099
}
