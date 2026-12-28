//! What the mouse does with a part: it carries it from where it took it, leaves it or throws it, catches it on its way, and pulls the border under it.
use rune::rune_json::{Value, json};
use rune::{Drag, Key, KeyEvent, Phase, Tx};

use crate::fly::{BESIDE, Fly};
use crate::places::{AIR, PAD, Places, ROW, SPACE, side_name};
use crate::spring::{FADE, How, MOVE, THROWN, project, rubber};
use crate::ui::{Ui, say, string};

/// Points before a press is not a click any more.
const START: f32 = 5.0;
const PRESSED: f32 = 0.982;
const CARRIED: f32 = 0.97;
/// Near the top and the bottom of what scrolls, and how fast it goes there, in points a second.
const EDGE: f32 = 56.0;
const FASTEST: f32 = 1100.0;
/// Slower than this for this long, a part goes together with another one.
const SLOW: f32 = 260.0;
const REST: f32 = 0.11;
/// Faster than this it is thrown.
const THROW: f32 = 500.0;
/// How many points it has to go past a limit to change its mind.
const KEEP: f32 = 5.0;
/// How far to the right of the titles it is a tab, and how far it stays one.
const JOINS: f32 = 32.0;
const STAYS: f32 = 16.0;
/// How the key of a border starts.
pub const SIZE: &str = "size ";
pub const LEAST_ROWS: f32 = 2.0;

#[derive(Clone, Copy, PartialEq, Debug)]
pub struct Spot {
    pub side: usize,
    pub i: usize,
    pub join: bool,
    /// Whether it is a link there: where the links end it can be the last one, or the first list.
    pub link: bool,
    /// Which of the favorites it goes before, if it is a wiki that is left there as one of them.
    pub before: Option<usize>,
}

impl Spot {
    pub fn read(node: &Value) -> Option<Self> {
        let side = usize::from(string(node, "side") == side_name(1));
        Some(Self { side, i: node.get("i").and_then(Value::as_u64)? as usize, join: crate::draw::is(node, "join"), link: crate::draw::is(node, "link"), before: None })
    }

    fn told(self) -> Value {
        json!({ "side": side_name(self.side), "i": self.i as i64, "join": self.join, "link": self.link, "before": self.before.map_or(Value::Null, |before| Value::from(before as i64)) })
    }
}

/// Where something was, and when, to know how fast it goes.
#[derive(Default)]
pub struct Past(Vec<([f32; 2], f64)>);

impl Past {
    pub fn add(&mut self, at: [f32; 2], clock: f64) {
        self.0.retain(|(_, then)| clock - then < 0.5);
        self.0.push((at, clock));
    }

    /// In points a second, or none if it stopped before.
    pub fn speed(&self, now: f64) -> [f32; 2] {
        let mut few = self.0.iter().filter(|(_, then)| now - then < 0.09);
        let Some((from, start)) = few.next() else { return [0.0; 2] };
        let Some((to, end)) = few.next_back() else { return [0.0; 2] };
        let time = (end - start) as f32;
        if time < 0.008 || now - end > 0.06 { [0.0; 2] } else { [(to[0] - from[0]) / time, (to[1] - from[1]) / time] }
    }
}

pub struct Hand {
    pub id: String,
    pub at: [f32; 2],
    /// From the corner of what it has.
    off: [f32; 2],
    /// How far to the right it was already, as a tab after others.
    indent: f32,
    pub from: Spot,
    pub to: Spot,
    /// The sidebar that it is over.
    pub over: Option<usize>,
    /// The sidebars that were beside the conversation when it was taken, which stay until it is left.
    had: [bool; 2],
    slow: f32,
    /// How much the title that it is with went up, away from the hand, when the place of what it has closed, until the hand goes up to it.
    up: f32,
    past: Past,
}

pub struct Pull {
    pub key: u64,
    had: f32,
    from: f32,
    y: f32,
    past: Past,
}

impl Places {
    fn at_side(&self, x: f32, side: usize) -> f32 {
        if side == 0 { x } else { self.size.get()[0] - x }
    }

    /// Whether that is over a sidebar that is seen.
    pub fn is_in_side(&self, x: f32) -> bool {
        (0..2).any(|side| self.at_side(x, side) < self.sides[side].out.to)
    }

    /// The part whose title is at a point of the window.
    fn head_at(&self, side: usize, [x, y]: [f32; 2]) -> Option<String> {
        let box_ = &self.sides[side];
        let (x, y) = (x - self.left_of(side, box_.out.x), y - self.top(side) + box_.at);
        let part = self.parts.iter().filter(|part| part.group.side == side && !part.is_hole).rfind(|part| y >= part.y.x && y < part.y.x + part.size())?;
        if part.group.bare || y >= part.y.x + ROW {
            return None;
        }
        let tab = part.tabs.iter().find(|tab| part.group.titled && x >= tab.x && x < tab.x + tab.w);
        Some(tab.map_or(&part.group.front, |tab| &tab.id).clone())
    }

    fn spot_of(&self, id: &str) -> Option<Spot> {
        (0..2).find_map(|side| {
            let (i, group) = self.groups.iter().filter(|group| group.side == side).enumerate().find(|(_, group)| group.has(id))?;
            Some(Spot { side, i, join: group.ids.len() > 1, link: !group.titled, before: None })
        })
    }

    fn press(&mut self, id: String, at: [f32; 2]) {
        let calm = self.calm.get();
        let left = |all: &Self, side: usize| all.left_of(side, all.sides[side].out.x);
        if let Some(i) = self.parts.iter().position(|part| part.group.has(&id)) {
            let side = self.parts[i].group.side;
            let (x, y) = (at[0] - left(self, side), at[1] - self.top(side) + self.sides[side].at - self.parts[i].y.x);
            let room = self.sides[side].room();
            let part = &mut self.parts[i];
            part.origin = [x / room, y / part.size()];
            if !calm {
                part.press.go(PRESSED, How { r: 0.18, z: 1.0 });
            }
        }
        self.pressed = Some((id, at));
    }

    fn rest(&mut self) {
        if let Some((id, _)) = self.pressed.take() {
            if let Some(part) = self.parts.iter_mut().find(|part| part.group.has(&id)) {
                part.press.go(1.0, How { r: 0.3, z: 1.0 });
            }
        }
    }

    /// Takes a part out of its sidebar, from where it was taken.
    fn lift(&mut self, id: &str, at: [f32; 2], clock: f64) {
        let Some(from) = self.spot_of(id) else { return };
        let Some(fly) = self.fly_from(id, at) else { return };
        self.flies.push(fly);
        if let Some(part) = self.parts.iter_mut().find(|part| part.group.has(id)) {
            part.press.put(1.0);
        }
        self.tell(json!(["lift", id]));
        self.take(id, from, at, clock);
    }

    /// What it has where it is seen now.
    fn fly_from(&self, id: &str, at: [f32; 2]) -> Option<Fly> {
        let part = self.part_of(id)?;
        let side = &self.sides[part.group.side];
        let is_tab = part.group.ids.len() > 1;
        let tab = part.tabs.iter().find(|tab| tab.id == id && is_tab).map_or(0.0, |tab| tab.x);
        let corner = [self.left_of(part.group.side, side.out.x) + tab, self.top(part.group.side) + part.y.x - side.at];
        Some(Fly::new(id, corner, [at[0] - corner[0], at[1] - corner[1]], is_tab, part.press.x, side.room()))
    }

    /// It goes by itself to where a menu sent it.
    pub fn send_off(&mut self, id: &str) {
        if self.flies.iter().any(|fly| fly.id == id) {
            return;
        }
        let Some(mut fly) = self.fly_from(id, [0.0; 2]) else { return };
        fly.grab = [20.0, 16.0];
        fly.up.x = 0.4;
        fly.is_held = false;
        self.flies.push(fly);
    }

    fn take(&mut self, id: &str, from: Spot, at: [f32; 2], clock: f64) {
        let calm = self.calm.get();
        let indent = self.part_of(id).filter(|part| part.group.ids.len() > 1).and_then(|part| part.tabs.iter().find(|tab| tab.id == id)).map_or(0.0, |tab| tab.x);
        let Some(fly) = self.flies.iter_mut().find(|fly| fly.id == id) else { return };
        let mut past = Past::default();
        past.add(at, clock);
        fly.is_held = true;
        fly.scale.v = 0.0;
        fly.scale.goes(CARRIED, FADE, calm);
        fly.up.goes(1.0, FADE, calm);
        fly.tab.go(f32::from(u8::from(from.join)), MOVE);
        self.hand = Some(Hand { id: id.to_string(), at, off: [at[0] - fly.x.x, at[1] - fly.y.x], indent, from, to: from, over: Some(from.side), had: [0, 1].map(|i| self.sides[i].give.to > 0.0), slow: 0.0, up: 0.0, past });
        self.lay(false, None);
    }

    /// Catches it before it lands: it goes on from where it is.
    fn again(&mut self, id: &str, at: [f32; 2], clock: f64) {
        let Some(from) = self.spot_of(id) else { return };
        let Some(fly) = self.flies.iter_mut().find(|fly| fly.id == id) else { return };
        fly.grab = [at[0] - fly.x.x, at[1] - fly.y.x];
        self.tell(json!(["lift", id]));
        self.take(id, from, at, clock);
    }

    /// The hand has nothing any more, because what it had is not there.
    pub fn lose(&mut self) {
        if let Some(hand) = self.hand.take() {
            self.flies.retain(|fly| fly.id != hand.id);
        }
        self.pressed = None;
    }

    /// How much of a sidebar has to be out. An empty one, or one that is hidden, comes out a bit when the hand gets near.
    pub fn wants(&self, i: usize) -> f32 {
        let side = &self.sides[i];
        let Some(hand) = &self.hand else { return if side.open { side.wide } else { 0.0 } };
        if hand.to.side == i || hand.had[i] {
            return side.wide;
        }
        let near = (1.0 - self.at_side(hand.at[0], i) / 420.0).clamp(0.0, 1.0);
        84.0 * near * near * (3.0 - 2.0 * near)
    }

    /// The groups of a side without what the hand has.
    fn rest_of(&self, side: usize, id: &str) -> Vec<Vec<&str>> {
        self.groups.iter().filter(|group| group.side == side).map(|group| group.ids.iter().map(String::as_str).filter(|one| *one != id).collect::<Vec<_>>()).filter(|ids| !ids.is_empty()).collect()
    }

    fn favors(&self, id: &str) -> bool {
        self.groups.iter().flat_map(|group| &group.heads).any(|head| string(head, "id") == id && crate::draw::is(head, "favors"))
    }

    /// It goes to the nearest place of the ones that there are without it, and where the links end it is one of them until it is nearer to where a list would be. Only what has a list takes others as its tabs, when what is carried is on the line of its title and to its right, and a hand that goes straight up or down never makes one. Of Favorites all but the half of its title is with it, for a wiki, which is a favorite there. Both are where they are seen, which has the place that was made for what is carried.
    fn spot_in(&self, side: usize, id: &str, center: f32) -> (Spot, f32) {
        let at = center - self.top(side) + self.sides[side].at;
        let rest = self.rest_of(side, id);
        let aim = self.hand.as_ref().map(|hand| (hand.to, hand.up, hand.to == hand.from));
        let indent = self.hand.as_ref().map_or(0.0, |hand| hand.indent);
        let aside = self.flies.iter().find(|fly| fly.id == id).map_or(0.0, |fly| fly.x.x - indent - self.left_of(side, self.sides[side].wide));
        let joins = |id: &str| self.groups.iter().flat_map(|group| &group.heads).any(|head| string(head, "id") == id && crate::draw::is(head, "joins"));
        let is_link = |ids: &Vec<&str>| self.part_of(ids[0]).is_some_and(|part| !part.group.titled);
        let links = rest.iter().filter(|ids| is_link(ids)).count();
        let over = if links > 0 { SPACE + AIR } else if aim.is_some_and(|(to, ..)| to.link) { AIR } else { 0.0 };
        let is_last = |i: usize, bottom: f32| side == 0 && i == links && at < bottom + (over + ROW) / 2.0; // where the row in the hand goes past the divider, which is under its place while it is a link
        let (mut y, mut before): (f32, Option<bool>) = (0.0, None);
        for (i, ids) in rest.iter().enumerate() {
            let Some(part) = self.part_of(ids[0]) else { continue };
            if is_last(i, y) {
                return (Spot { side, i, join: false, link: true, before: None }, 0.0);
            }
            let titled = part.group.titled;
            let top = y + before.map_or(0.0, |before| if titled || before { AIR } else { SPACE });
            let (size, seen) = (part.size(), part.y.to);
            let half = top + (size + ROW) / 2.0;
            let above = Spot { side, i, join: false, link: !titled, before: None };
            if ids.contains(&"favorites") && self.favors(id) {
                if at < seen + ROW / 2.0 {
                    return (above, 0.0);
                }
                if at < seen + size + if size > ROW { 0.0 } else { ROW / 4.0 } {
                    return (Spot { join: true, before: Some(part.row_at(at)), ..above }, 0.0);
                }
            } else if !titled || !joins(id) || !joins(ids[0]) {
                if at < half {
                    return (above, 0.0);
                }
            } else {
                let with = Spot { join: true, ..above };
                let joined = aim.filter(|(to, ..)| *to == with);
                let (start, end, is_aside) = match joined {
                    Some((_, up, is_own)) => (top, top + up + ROW, is_own || aside >= STAYS),
                    None => (seen + ROW * 0.15, seen + ROW * 0.85, aside >= JOINS),
                };
                if is_aside && at >= start && at < end {
                    return (with, joined.map_or(seen - top, |(_, up, _)| up.min((at - top - ROW / 2.0).max(0.0))));
                }
                // Without the place of what is carried over it, a hand beside its rows would push away the title that it goes to.
                let limit = if !is_aside { half.max(seen + ROW / 2.0) } else if seen > top { half.max(end) } else { start };
                if at < limit {
                    return (above, 0.0);
                }
            }
            (y, before) = (top + size, Some(titled));
        }
        (Spot { side, i: rest.len(), join: false, link: is_last(rest.len(), y), before: None }, 0.0)
    }

    /// Which place the hand is over now, or nothing if it is too soon to change.
    fn choose(&mut self, center: f32, is_slow: bool) -> Option<Spot> {
        let hand = self.hand.as_ref()?;
        let is_in = |i: usize| {
            let side = &self.sides[i];
            let (enters, leaves) = if hand.had[i] { (side.wide + 40.0, side.wide + 90.0) } else { (210.0, side.wide + 40.0) };
            self.at_side(hand.at[0], i) < if hand.over == Some(i) { leaves } else { enters }
        };
        let over = (0..2).find(|side| is_in(*side));
        let (from, to, id) = (hand.from, hand.to, hand.id.clone());
        let mut up = 0.0;
        let found = over.map_or(Some(from), |side| {
            let (spot, rises) = self.spot_in(side, &id, center);
            up = rises;
            if spot == to {
                return Some(spot);
            }
            if to.side == side && [-KEEP, KEEP].iter().any(|by| self.spot_in(side, &id, center + by).0 == to) {
                return None;
            }
            match spot.join && !is_slow && spot.before.is_none() {
                true if to.side == side => None,
                true => Some(Spot { join: false, ..spot }),
                false => Some(spot),
            }
        });
        if let Some(hand) = &mut self.hand {
            hand.over = over;
            if found.is_some() {
                hand.up = up;
            }
        }
        found
    }

    /// Keeps what the hand has below it. In its handler, because a frame begins before the mouse of that frame is heard.
    fn follow(&mut self) {
        if let Some(hand) = &self.hand {
            if let Some(fly) = self.flies.iter_mut().find(|fly| fly.id == hand.id) {
                fly.x.put(hand.at[0] - hand.off[0]);
                fly.y.put(hand.at[1] - hand.off[1]);
            }
        }
        self.tug();
        self.publish();
    }

    /// What the hand does in a frame, also while it is still. Says whether it is over another place.
    pub fn hold(&mut self, dt: f32, tx: &mut Tx) -> bool {
        self.tug();
        let Some(hand) = &mut self.hand else { return false };
        let speed = hand.past.speed(tx.clock());
        hand.slow = if speed[0].hypot(speed[1]) < SLOW { hand.slow + dt } else { 0.0 };
        let (over, at, is_slow, id, was) = (hand.over, hand.at, hand.slow > REST, hand.id.clone(), hand.over.is_none());
        if let Some(i) = over {
            let inside = at[1] - self.top(i);
            let side = &mut self.sides[i];
            let (up, down) = ((EDGE - inside) / EDGE, (inside - side.seen + EDGE) / EDGE);
            let push = if up > 0.0 { -up.min(1.0).powi(2) } else if down > 0.0 { down.min(1.0).powi(2) } else { 0.0 };
            let next = (side.at + push * FASTEST * dt).clamp(0.0, (side.tall - side.seen).max(0.0));
            if push != 0.0 && next != side.at {
                side.at = next;
                tx.scroll_to_instant(format!("list {}", side_name(i)), 0.0, next);
            }
        }
        let Some(center) = self.flies.iter().find(|fly| fly.id == id).map(|fly| fly.y.x + ROW / 2.0) else { return false };
        let to = self.choose(center, is_slow);
        let calm = self.calm.get();
        let Some(hand) = &mut self.hand else { return false };
        let aims = to.filter(|to| *to != hand.to);
        hand.to = aims.unwrap_or(hand.to);
        let (spot, is_away) = (hand.to, hand.over.is_none());
        let free = hand.at[0] - hand.off[0];
        let kept = self.kept_in(at[0], free, self.sides[spot.side].room() - BESIDE);
        if let Some(fly) = self.flies.iter_mut().find(|fly| fly.id == id) {
            let together = f32::from(u8::from(spot.join && !is_away)); // away from the sidebars it is the whole part, also if it came from a tab
            if fly.tab.to != together {
                fly.tab.goes(together, How { r: 0.32, z: 1.0 }, calm);
            }
            if aims.is_some() && !is_away {
                fly.is_row = spot.before.is_some();
                fly.fit_pill();
            }
            fly.nudge = if fly.is_row { kept - free } else { 0.0 };
        }
        if let Some(to) = aims {
            self.tell(json!(["aim", to.told()]));
        }
        if is_away != was {
            for part in self.parts.iter_mut().filter(|part| part.coming.is_some()) {
                part.tab.go(if is_away { 0.0 } else { 0.6 }, FADE);
            }
        }
        self.outs(false);
        aims.is_some() || is_away != was
    }

    /// Where the left of something so wide goes, so it is not cut: inside of the sidebar that the mouse is in, and out of it only as the mouse goes away.
    pub fn kept_in(&self, mouse: f32, free: f32, wide: f32) -> f32 {
        let full = self.size.get()[0];
        let i = usize::from(mouse > full / 2.0);
        let side = &self.sides[i];
        let left = self.left_of(i, side.out.to);
        let right = left + side.room();
        let there = right - wide;
        let inside = if side.out.to > 0.0 { free.min(there + 3.0 * (mouse - right).max(0.0)).max(there - 3.0 * (left - mouse).max(0.0)) } else { free };
        inside.min(full - wide - PAD).max(PAD)
    }

    /// Leaves it where it was seen to go. If it `cancels`, or if it is out of the sidebars, it goes back to where it was.
    fn leave(&mut self, cancels: bool, clock: f64) {
        let Some(hand) = self.hand.take() else { return };
        let speed = if cancels { [0.0; 2] } else { hand.past.speed(clock) };
        let is_thrown = speed[0].hypot(speed[1]) > THROW;
        let calm = self.calm.get();
        let is_back = cancels || hand.over.is_none();
        let to = if is_back { hand.from } else { hand.to };
        let Some(at) = self.flies.iter().position(|fly| fly.id == hand.id) else { return };
        let how = if is_thrown { THROWN } else { MOVE };
        let fly = &mut self.flies[at];
        fly.is_held = false;
        for (spring, speed) in [(&mut fly.x, speed[0]), (&mut fly.y, speed[1])] {
            spring.go(spring.x, how);
            spring.v = speed;
        }
        fly.scale.go(1.0, MOVE);
        fly.up.go(0.0, MOVE);
        fly.tab.go(f32::from(u8::from(to.join)), How { r: 0.32, z: 1.0 });
        let is_favorite = to.before.is_some(); // it is a row there, and not a part where what the hand had can land
        if calm || is_favorite {
            fly.fade();
        }
        self.sides[to.side].open = true;
        if !is_favorite {
            self.lands(&hand.id);
        }
        self.tell(json!(["place", if is_back { Value::Null } else { to.told() }]));
        if calm || is_favorite {
            self.lay(false, None);
            if let Some(part) = self.parts.iter_mut().find(|part| part.group.has(&hand.id)) {
                part.alpha.x = 0.0;
                part.alpha.go(1.0, FADE);
            }
        }
        self.outs(false);
    }

    // ─── The border under a part ───

    fn pull(&mut self, id: &str, y: f32, clock: f64) {
        let Some(i) = self.parts.iter().position(|part| part.group.has(id)) else { return };
        let part = &self.parts[i];
        let below = self.parts.get(i + 1).filter(|below| below.group.side == part.group.side);
        let end = below.map_or(self.sides[part.group.side].end.x, |below| below.y.x - below.air); // where it is now, also halfway
        let mut past = Past::default();
        past.add([0.0, y], clock);
        self.pull = Some(Pull { key: part.key, had: (end - part.y.x - part.group.head()).max(0.0), from: y, y, past });
    }

    fn tug(&mut self) {
        let Some(Pull { key, had, from, y, .. }) = self.pull else { return };
        if let Some(part) = self.parts.iter_mut().find(|part| part.key == key) {
            let full = part.group.full;
            let (raw, low) = (had + y - from, full.min(LEAST_ROWS * (ROW + SPACE) - SPACE));
            part.live = Some(if raw < low { low + rubber(raw - low, 60.0) } else if raw > full { full + rubber(raw - full, 60.0) } else { raw });
        }
        self.place(false, None, Some(key));
    }

    fn let_go(&mut self, fits: bool, clock: f64) {
        let Some(pull) = self.pull.take() else { return };
        let speed = pull.past.speed(clock)[1];
        let Some(part) = self.parts.iter_mut().find(|part| part.key == pull.key) else { return };
        let (id, live) = (part.group.front.clone(), part.live.take().unwrap_or(part.group.tall()));
        let rows = if fits { f32::MAX } else { ((live + project(speed) + SPACE) / (ROW + SPACE)).round() };
        self.show(&id, rows);
        self.lay(false, Some(speed));
    }

    /// So many rows of a part, or all of them if it has no more.
    fn show(&mut self, id: &str, rows: f32) {
        let Some(group) = self.groups.iter_mut().find(|group| group.has(id)) else { return };
        let rows = LEAST_ROWS.max(rows);
        group.most = (rows < group.count()).then_some(rows);
        let told = group.most.map_or(Value::Null, |rows| Value::from(rows as i64));
        self.tell(json!(["rows", id, told]));
    }

    fn step(&mut self, id: &str, by: f32) {
        let Some(group) = self.groups.iter().find(|group| group.has(id)) else { return };
        let rows = group.seen() + by;
        self.show(id, rows);
        self.lay(true, None);
    }
}

/// The titles of a side, which the mouse presses and takes.
pub fn grabs(side: usize) -> impl Fn(&mut Ui, &mut Drag, &mut Tx) {
    move |ui, drag, tx| {
        ui.by_keys = false;
        let (at, clock) = (drag.window_point(), tx.clock());
        match drag.phase {
            Phase::Down => if let Some(id) = ui.places.head_at(side, at) {
                ui.places.press(id, at);
            },
            _ => carries(ui, drag, tx, at, clock),
        }
        tx.request_poll();
    }
}

/// What is on its way to its place, which can be caught.
pub fn catches(id: String) -> impl Fn(&mut Ui, &mut Drag, &mut Tx) {
    move |ui, drag, tx| {
        ui.by_keys = false;
        let (at, clock) = (drag.window_point(), tx.clock());
        match drag.phase {
            Phase::Down => ui.places.again(&id, at, clock),
            _ => carries(ui, drag, tx, at, clock),
        }
        tx.request_poll();
    }
}

fn carries(ui: &mut Ui, drag: &Drag, tx: &mut Tx, at: [f32; 2], clock: f64) {
    let places = &mut ui.places;
    if drag.phase == Phase::Move {
        if let Some(hand) = &mut places.hand {
            if !tx.drag_repeat() {
                hand.past.add(at, clock);
            }
            hand.at = at;
            places.follow();
            tx.live_only();
        } else if let Some((id, from)) = places.pressed.clone().filter(|(_, from)| (at[0] - from[0]).hypot(at[1] - from[1]) >= START) {
            places.lift(&id, from, clock);
            if let Some(hand) = &mut places.hand {
                hand.at = at;
            }
            places.follow();
        }
        return;
    }
    if places.hand.is_some() {
        places.leave(drag.cancelled(), clock);
    } else if let (Some((id, _)), false) = (&places.pressed, drag.cancelled()) {
        say(json!({ "act": ["part", id.as_str()] }));
    }
    places.rest();
}

/// The keys of the border that has them.
pub fn steps(id: String) -> impl Fn(&mut Ui, &KeyEvent, &mut Tx) -> bool {
    move |ui, event, tx| {
        let by = match event.key {
            Key::Up => -1.0,
            Key::Down => 1.0,
            _ => return false,
        };
        ui.places.step(&id, by);
        tx.request_poll();
        true
    }
}

/// The border under a part, that sets how many of its rows are seen.
pub fn pulls(id: String) -> impl Fn(&mut Ui, &mut Drag, &mut Tx) {
    move |ui, drag, tx| {
        ui.by_keys = false;
        let (at, clock) = (drag.window_point(), tx.clock());
        match drag.phase {
            Phase::Down => ui.places.pull(&id, at[1], clock),
            Phase::Move => if let Some(pull) = &mut ui.places.pull {
                pull.y = at[1];
                pull.past.add([0.0, at[1]], clock);
                ui.places.follow();
            },
            Phase::Up => ui.places.let_go(drag.clicks == 2, clock),
        }
        tx.request_poll();
    }
}
