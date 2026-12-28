//! A spring that keeps its speed when it goes to another place: `r` is how long it takes to answer, in seconds, and `z` below 1 lets it go over its end a bit.
use std::f32::consts::TAU;

#[derive(Clone, Copy)]
pub struct How {
    pub r: f32,
    pub z: f32,
}

pub const MOVE: How = How { r: 0.36, z: 1.0 };
/// A sidebar that a button shows or hides: it is there in less than 250 ms.
pub const SLIDE: How = How { r: 0.14, z: 1.0 };
pub const THROWN: How = How { r: 0.4, z: 0.86 };
pub const FADE: How = How { r: 0.3, z: 1.0 };

#[derive(Clone)]
pub struct Spring {
    pub x: f32,
    pub to: f32,
    pub v: f32,
    how: How,
    /// How near its end it is there.
    eps: f32,
}

impl Spring {
    pub fn new(x: f32, eps: f32) -> Self {
        Self { x, to: x, v: 0.0, how: MOVE, eps }
    }

    pub fn go(&mut self, to: f32, how: How) {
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
        (self.x - self.to).abs() < self.eps && self.v.abs() < self.eps * 30.0
    }

    /// Goes on for `dt` seconds, and says whether it still moves. It is the exact sum, so it ends in the same place with any frames.
    pub fn step(&mut self, dt: f32) -> bool {
        if self.still() {
            self.put(self.to);
            return false;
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

/// How much something gives when it is taken `over` its end.
pub fn rubber(over: f32, size: f32) -> f32 {
    over * size * 0.55 / (size + 0.55 * over.abs())
}

/// How much further something that is let go with a speed would get.
pub fn project(v: f32) -> f32 {
    v * 0.099
}
