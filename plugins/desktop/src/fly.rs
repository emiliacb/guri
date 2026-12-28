//! A part that the hand has, or that is on its way to its place: all of it, or only its title where it goes as a tab.
use rune::rune_json::Value;
use rune::Live;

use crate::places::{Places, ROW, SPACE, tab_width};
use crate::spring::{FADE, Spring};

/// How many of its rows the hand has.
pub const KEEP: usize = 5;
/// How much narrower than its sidebar a row is while it is carried, so the line where it goes is seen beside it.
pub const BESIDE: f32 = 10.0;
/// Around what is carried.
const AROUND: f32 = 4.0;

/// Where something is drawn, how large, and how much it is seen.
pub struct Seen {
    pub at: Live<[f32; 2]>,
    pub scale: Live<f32>,
    pub alpha: Live<f32>,
}

impl Seen {
    fn new() -> Self {
        Self { at: Live::new([0.0; 2]), scale: Live::new(1.0), alpha: Live::new(0.0) }
    }
    fn set(&self, at: [f32; 2], scale: f32, alpha: f32) {
        self.at.set(at);
        self.scale.set(scale);
        self.alpha.set(alpha);
    }
}

pub struct Fly {
    pub id: String,
    pub x: Spring,
    pub y: Spring,
    pub scale: Spring,
    /// 1 when it is a tab.
    pub tab: Spring,
    /// How much it is over the rest.
    pub up: Spring,
    /// Where it was taken, from its corner.
    pub grab: [f32; 2],
    pub is_held: bool,
    /// With less motion it does not go to its place, and only this changes.
    pub fades: Option<Spring>,
    pub head: Value,
    /// Its rows that are seen, with where each one is and how tall.
    pub rows: Vec<(usize, f32, f32, Live<f32>)>,
    pub open: bool,
    pub wide: f32,
    tall: f32,
    pub pill_wide: f32,
    /// Whether it is one row where it goes, and not a tab, and how far it is from the hand then.
    pub is_row: bool,
    pub nudge: f32,
    pub at: Live<[f32; 2]>,
    pub alpha: Live<f32>,
    pub surface: Live<[f32; 4]>,
    pub back: Live<f32>,
    pub shade: Live<f32>,
    pub face: Live<f32>,
    pub card: Seen,
    pub pill: Seen,
}

impl Fly {
    pub fn new(id: &str, [x, y]: [f32; 2], grab: [f32; 2], is_tab: bool, scale: f32, wide: f32) -> Self {
        Self {
            id: id.to_string(), x: Spring::new(x, 0.1), y: Spring::new(y, 0.1), scale: Spring::new(scale, 0.001), tab: Spring::new(f32::from(u8::from(is_tab)), 0.004), up: Spring::new(0.0, 0.004), grab, is_held: true, fades: None,
            head: Value::Null, rows: Vec::new(), open: false, wide, tall: ROW, pill_wide: ROW, is_row: false, nudge: 0.0, at: Live::new([x, y]), alpha: Live::new(1.0), surface: Live::new([0.0; 4]), back: Live::new(0.0), shade: Live::new(0.0), face: Live::new(0.0), card: Seen::new(), pill: Seen::new(),
        }
    }

    pub fn fit_pill(&mut self) {
        self.pill_wide = if self.is_row { self.wide - BESIDE } else { tab_width(crate::ui::string(&self.head, "label")) };
    }

    pub fn fade(&mut self) {
        let mut fade = Spring::new(1.0, 0.01);
        fade.go(0.0, FADE);
        self.fades = Some(fade);
    }

    pub fn step(&mut self, dt: f32, to: Option<[f32; 2]>) {
        if let Some(fade) = &mut self.fades {
            fade.step(dt);
            return;
        }
        if let (Some([x, y]), false) = (to, self.is_held) {
            (self.x.to, self.y.to) = (x, y);
            self.x.step(dt);
            self.y.step(dt);
        }
        self.scale.step(dt);
        self.tab.step(dt);
        self.up.step(dt);
    }

    /// Whether it got to its place, and the part can be there instead.
    pub fn is_there(&self, sides_still: bool) -> bool {
        self.fades.as_ref().map_or(!self.is_held && sides_still && [&self.x, &self.y, &self.scale, &self.tab, &self.up].iter().all(|spring| spring.still()), Spring::still)
    }

    /// One surface alone, that goes from the size of the part to the size of its tab. Where the others are only icons the name of the tab goes away with it. Below the `floor` its sidebar shows no rows, so there they come and go with it.
    pub fn publish(&self, is_among_icons: bool, floor: f32) {
        let (m, up, s) = (self.tab.x.clamp(0.0, 1.0), self.up.x.clamp(0.0, 1.0), self.scale.x);
        let off = if self.is_row { 0.0 } else { (self.grab[0] - self.pill_wide + 10.0).max(0.0) } * if self.is_held { 1.0 } else { up };
        let [x, y] = self.grab.map(|grab| grab * (1.0 - s));
        let mix = |a: f32, b: f32| a + (b - a) * m;
        let last = ((m - 0.86) / 0.12).clamp(0.0, 1.0);
        let (wide, tall) = (self.wide + 2.0 * AROUND, self.tall + 2.0 * AROUND);
        let surface = [mix(x - AROUND * s, off), mix(y - AROUND * s, 0.0), mix(wide * s, self.pill_wide), mix(tall * s, ROW)];
        self.at.set([self.x.x + self.nudge * m, self.y.x]);
        self.alpha.set(self.fades.as_ref().map_or(1.0, |fade| fade.x));
        self.surface.set(surface);
        self.back.set((up * 1.5).min(1.0) * (1.0 - last));
        self.shade.set(up * (1.0 - last));
        self.face.set(((m - 0.7) / 0.15).clamp(0.0, 1.0));
        let at = [mix(x, off), mix(y, 0.0)];
        self.card.set(at, mix(s, 1.0), (1.0 - m * 2.5).max(0.0));
        self.pill.set(at, mix(s, 1.0), (m * 2.5).min(1.0) * if !self.is_held && is_among_icons { up } else { 1.0 });
        // No row is seen out of the surface.
        let under = surface[1] + surface[3];
        let count = self.rows.len();
        for (i, (_, top, high, alpha)) in self.rows.iter().enumerate() {
            let more = if count > KEEP && i + 1 >= KEEP { if i + 1 == KEEP { 1.0 - 0.6 * up } else { (1.0 - 2.0 * up).max(0.0) } } else { 1.0 };
            let inside = if m > 0.0 { ((under - at[1] - (ROW + SPACE + top + high * 0.7) * mix(s, 1.0)) / 10.0).clamp(0.0, 1.0) } else { 1.0 };
            let is_under = self.y.x + at[1] + (ROW + SPACE + top + high) * s > floor;
            alpha.set(more * inside * if is_under { (up * 1.5).min(1.0) } else { 1.0 });
        }
    }
}

impl Places {
    /// Where it lands, which can be moving too.
    pub fn landing(&self, i: usize) -> Option<[f32; 2]> {
        let id = &self.flies[i].id;
        let part = self.part_of(id)?;
        let side = &self.sides[part.group.side];
        let tab = part.tabs.iter().find(|tab| tab.id == *id && part.group.ids.len() > 1).map_or(0.0, |tab| tab.x);
        Some([self.left_of(part.group.side, side.out.to) + tab, self.top(part.group.side) + part.y.to - side.goal()])
    }

    /// What each one has, as the plan says it when it is alone in its place.
    pub fn size_flies(&mut self) {
        let parts = &self.parts;
        for fly in self.flies.iter_mut().filter(|fly| fly.fades.is_none()) {
            let Some(part) = parts.iter().find(|part| part.group.has(&fly.id)) else {
                fly.fade(); // it was hidden while it was on its way
                continue;
            };
            if let Some(head) = part.group.heads.iter().find(|head| crate::ui::string(head, "id") == fly.id) {
                fly.head = head.clone();
                fly.fit_pill();
            }
            if part.group.ids.len() > 1 {
                continue;
            }
            fly.open = part.group.open;
            fly.rows.clear();
            fly.tall = ROW;
            if !fly.open {
                continue;
            }
            let (seen, mut top) = (part.group.tall(), -part.roll);
            for (i, high) in part.group.rows.iter().copied().enumerate() {
                if top + high > 0.0 && top < seen {
                    fly.rows.push((i, top, high, Live::new(1.0)));
                }
                top += high + SPACE;
            }
            if let Some((_, top, high, _)) = fly.rows.get(fly.rows.len().min(KEEP).saturating_sub(1)) {
                fly.tall = ROW + SPACE + seen.min(top + high);
            }
        }
    }
}
