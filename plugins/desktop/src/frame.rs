//! What a frame does with the parts: each spring goes on a bit, and what is drawn follows without drawing the window again.
use rune::Tx;

use crate::places::{AIR, Group, Places, SIDE, SPACE, side_name};
use crate::spring::{ARROW, CLOSE, DRAWER, EVEN, FADE, How, MOVE, OPEN, SLIDE, Spring};

fn air_over(group: &Group, before: Option<&Group>) -> f32 {
    before.map_or(0.0, |before| if group.titled || before.titled { AIR } else { SPACE })
}

impl Places {
    /// Where each one goes. The ones `after` a part go with the hand that pulls its border.
    pub fn place(&mut self, now: bool, speed: Option<f32>, after: Option<u64>) {
        let calm = self.calm.get();
        // What folds and all that it pushes go as one.
        let folds = |how: How| self.parts.iter().any(|part| part.folding.is_some_and(|one| one.r == how.r) || (part.group.open == (how.r == OPEN.r) && part.fold.to != f32::from(u8::from(!part.group.open))));
        let pace = if folds(CLOSE) { CLOSE } else if folds(OPEN) { OPEN } else { MOVE };
        for side in 0..2 {
            let (mut y, mut before, mut is_past, mut links_end) = (0.0, None, false, 0.0);
            for part in self.parts.iter_mut().filter(|part| part.group.side == side) {
                part.air = air_over(&part.group, before.as_ref());
                let to = y + part.air;
                let is_there = (to - part.y.x).abs() < 0.5 && part.y.still();
                if calm && !now && after.is_none() && (part.y.to - to).abs() > 1.0 {
                    part.alpha.x = 0.3;
                    part.alpha.go(1.0, FADE);
                }
                part.y.goes(to, pace, now || calm || is_past);
                if let (Some(speed), false) = (speed, is_there) {
                    part.y.v = speed;
                }
                part.fold.goes(if part.group.open { 0.0 } else { 1.0 }, pace, now || calm);
                part.folding = None;
                part.up.goes(f32::from(u8::from(part.group.open)), ARROW, now || calm);
                y = to + part.size();
                if !part.group.titled {
                    links_end = y + AIR / 2.0 - 1.0;
                }
                before = Some(part.group.clone());
                is_past |= after == Some(part.key);
            }
            self.sides[side].end.goes(y, pace, now || calm || is_past);
            self.sides[side].divider.goes(links_end, pace, now || calm);
            self.sides[side].tall = y + 12.0 + SIDE;
        }
    }

    pub fn outs(&mut self, now: bool) {
        for side in 0..2 {
            let to = self.wants(side);
            let calm = self.calm.get();
            let box_ = &mut self.sides[side];
            let how = if self.hand.is_some() || !self.flies.is_empty() { MOVE } else if !box_.over { SLIDE } else if calm { EVEN } else { DRAWER };
            box_.out.goes(to, how, now || (calm && !box_.over));
            if box_.over {
                box_.give.put(0.0);
            } else if self.hand.is_none() {
                box_.give.goes(to, how, now || calm);
            }
        }
    }

    /// While something moves the rows of a part are as tall as the most that is seen of them, and the next one goes over them.
    pub fn rooms(&mut self, is_still: bool) -> bool {
        let mut changed = false;
        for part in &mut self.parts {
            let want = if part.group.open { part.live.unwrap_or(part.group.tall()) } else { 0.0 };
            let shown = if part.live.is_some() { want.max(part.group.full - part.roll) } else if is_still { want } else { part.shown.max(want) };
            changed |= shown != part.shown;
            part.shown = shown;
        }
        changed
    }

    /// Scrolls to what was put out of what is seen.
    pub fn reveal(&mut self, id: &str, now: bool) {
        let Some(part) = self.part_of(id) else { return };
        let (side, y, size) = (part.group.side, part.y.to, part.size());
        let box_ = &mut self.sides[side];
        let size = size.min(box_.seen - 28.0);
        let goal = if y < box_.at { y - AIR } else if y + size > box_.at + box_.seen { y + size + AIR - box_.seen } else { box_.at };
        if (goal.max(0.0) - box_.at).abs() < 1.0 {
            return;
        }
        let mut roll = Spring::new(box_.at, 0.4);
        roll.goes(goal.max(0.0), MOVE, now || self.calm.get());
        box_.roll = Some((roll, Some(goal.max(0.0))));
    }

    /// The scroll moved: the wheel takes it from what was moving it.
    pub fn scrolled(&mut self, side: usize, at: f32, seen: f32) {
        let side = &mut self.sides[side];
        side.seen = seen;
        if (at - side.at).abs() > 1.0 {
            side.at = at;
            side.roll = None;
        }
    }

    /// One frame. Says whether the window has to be drawn again, because what there is in it changed and not only where it is.
    pub fn frame(&mut self, clock: f64, tx: &mut Tx) -> bool {
        if self.last == Some(clock) {
            tx.wake_after(std::time::Duration::ZERO);
            return false;
        }
        let dt = self.last.map_or(0.0, |last| (clock - last).min(0.05)) as f32;
        let (mut on, mut changed) = (self.hand.is_some() || self.pull.is_some(), false);
        changed |= self.hold(dt, tx);
        for part in self.parts.iter_mut().chain(&mut self.gone) {
            for spring in [&mut part.y, &mut part.press, &mut part.fold, &mut part.up, &mut part.alpha, &mut part.head, &mut part.tab] {
                on |= spring.step(dt);
            }
            if let Some((_, _, fade)) = &mut part.left {
                if fade.step(dt) { on = true } else { (part.left, changed) = (None, true) }
            }
        }
        let count = self.gone.len();
        self.gone.retain(|part| !part.alpha.still());
        changed |= count != self.gone.len();
        let carries = self.hand.is_some() || self.held.is_some();
        let is_left = self.hand.is_some() || !self.flies.is_empty();
        for side in &mut self.sides {
            side.shade.go(f32::from(u8::from(carries)), FADE);
            let was_seen = side.shade.x > 0.0;
            on |= side.shade.step(dt) | side.divider.step(dt);
            changed |= was_seen != (side.shade.x > 0.0);
            on |= side.end.step(dt) | side.out.step(dt) | side.give.step(dt);
            // The conversation takes its new width once, when the sidebar is still, or when it already goes away: not in the frame that a part is left, which has enough to do. Until then it only moves.
            let is_full = !side.over && side.give.to == side.wide;
            let is_in = is_full && side.give.still();
            if is_in != side.is_in && (is_in || (!is_full && (!is_left || side.give.x < side.wide - 6.0))) {
                side.is_in = is_in;
                changed = true;
            }
        }
        for i in 0..self.flies.len() {
            on = true;
            let to = self.landing(i);
            self.flies[i].step(dt, to);
        }
        let sides_still = self.sides.iter().all(|side| side.out.still());
        let count = self.flies.len();
        self.flies.retain(|fly| !fly.is_there(sides_still));
        if count != self.flies.len() {
            self.lay(false, None);
            changed = true;
        }
        let is_held = self.hand.is_some() || self.pull.is_some();
        for (i, side) in self.sides.iter_mut().enumerate() {
            let most = (side.tall - side.seen).max(0.0);
            if is_held {
                side.roll = None;
            } else {
                if side.roll.is_none() && side.most != most && side.at > most + 0.5 {
                    side.roll = Some((Spring::new(side.at, 0.4), None));
                }
                side.most = most;
            }
            if let Some((roll, goal)) = &mut side.roll {
                roll.to = most.min(goal.unwrap_or(most));
                let goes = roll.step(dt);
                side.at = roll.x;
                tx.scroll_to_instant(format!("list {}", side_name(i)), 0.0, side.at);
                if goes { on = true } else { side.roll = None }
            }
        }
        changed |= self.rooms(!on);
        let spare: [f32; 2] = std::array::from_fn(|side| self.parts.iter().find(|part| part.live.is_some() && part.group.side == side).map_or(0.0, |part| part.group.full - part.live.unwrap_or(0.0) + 60.0));
        for (side, spare) in self.sides.iter_mut().zip(spare) {
            let drawn = if on { side.drawn.max(side.tall + spare) } else { side.tall };
            changed |= drawn != side.drawn;
            side.drawn = drawn;
            if !on && !side.open && side.out.x == 0.0 && side.tree.take().is_some() {
                changed = true;
            }
        }
        self.publish();
        self.last = on.then_some(clock);
        if on {
            tx.wake_after(std::time::Duration::ZERO);
        }
        changed
    }

    pub fn publish(&mut self) {
        for i in 0..self.parts.len() {
            let above = i.checked_sub(1).map(|i| &self.parts[i]).filter(|above| above.group.side == self.parts[i].group.side);
            let cap = above.map_or(0.0, |above| (self.parts[i].y.x - above.y.x - above.size()).clamp(0.0, AIR));
            let below = self.parts.get(i + 1).filter(|below| below.group.side == self.parts[i].group.side);
            let end = below.map_or(self.sides[self.parts[i].group.side].end.x, |below| below.y.x - below.air);
            let part = &self.parts[i];
            part.seen.cap.set([0.0, -cap, self.sides[part.group.side].room(), cap]);
            part.seen.border.set([0.0, end + 1.0]);
        }
        for part in self.parts.iter().chain(&self.gone) {
            let seen = &part.seen;
            seen.at.set([0.0, part.y.x]);
            seen.press.set(part.press.x);
            seen.alpha.set(part.alpha.x);
            seen.head.set(part.head.x);
            seen.folded.set(part.fold.x);
            seen.turn.set(std::f32::consts::PI * part.up.x);
            seen.coming.set(part.tab.x);
            seen.coming_at.set([if self.calm.get() { 0.0 } else { 6.0 * (1.0 - (part.tab.x / 0.6).min(1.0)) }, 0.0]);
            seen.left.set(part.left.as_ref().map_or(0.0, |(_, _, fade)| fade.x));
        }
        for (i, side) in self.sides.iter().enumerate() {
            let out = side.out.x / side.wide;
            let fades = side.over && self.calm.get();
            let away = if fades { 0.0 } else { (1.0 - out) * (side.wide + side.spare()) };
            side.out_at.set([if i == 0 { -away } else { away }, 0.0]);
            side.alpha.set(if fades { out } else { 1.0 });
            side.end_at.set([0.0, side.end.x]);
            side.divider_at.set([0.0, side.divider.x]);
            side.divider_shade.set(side.shade.x);
        }
        let now = [0, 1].map(|i| self.sides[i].give.x);
        let will = self.beside();
        let (start, name) = self.heads(now[0]);
        let (start_then, name_then) = self.heads(will[0]);
        let path = name - name_then;
        self.path_at.set([path, 0.0]);
        self.start_at.set([start - start_then - path, 0.0]);
        self.tools_at.set([-path - now[1] + will[1], 0.0]);
        self.mid_at.set([(now[0] - will[0] - now[1] + will[1]) / 2.0, 0.0]);
        self.veil.set(self.sides.iter().filter(|side| side.over).map(|side| {
            let out = side.out.x / side.wide;
            if self.calm.get() { out } else { out - (1.0 - out) * side.spare() / side.wide }
        }).fold(0.0, f32::max));
        let full: Vec<String> = self.parts.iter().filter(|part| part.is_full()).flat_map(|part| part.group.ids.clone()).collect();
        for fly in &self.flies {
            let floor = self.part_of(&fly.id).map_or(f32::MAX, |part| self.top(part.group.side) + self.sides[part.group.side].seen);
            fly.publish(full.contains(&fly.id), floor);
        }
    }
}
