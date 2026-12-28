//! Where the parts of the two sidebars are, and how they get there. The plugin says which ones each side has and in what order, and here each one goes on a spring, frame by frame.
use std::cell::Cell;

use rune::rune_json::{Value, json};
use rune::{Live, TextStyle};

use crate::draw::is;
use crate::fly::Fly;
use crate::hand::{Hand, Pull, Spot};
use crate::spring::{CLOSE, How, OPEN, FADE, Spring};
use crate::ui::{number, say, string};

pub const ROW: f32 = 32.0;
pub const SPACE: f32 = 2.0;
/// The header of a sidebar, which does not scroll. The right one beside the conversation has none, and its first title is on the line of the one of the conversation.
const TOP: f32 = 52.0;
const BARE: f32 = 10.0;
/// At each side of a title, and of what a sidebar has.
pub const PAD: f32 = 8.0;
pub const SIDE: f32 = 10.0;
/// Around the sidebars beside the conversation, and around it, the frame of the window is seen.
pub const FRAME: f32 = 8.0;
/// Over a part with a title, or under one.
pub const AIR: f32 = 14.0;
/// What the buttons of the window take of a header that starts at the left of the window.
const LIGHTS: f32 = 80.0;
/// Where a header starts over what has no column.
const START: f32 = 12.0;
/// A button, and what is after it in a header.
const BUTTON: f32 = 28.0;
const GAP: f32 = 8.0;
const TAIL: f32 = 28.0;

pub fn side_name(side: usize) -> &'static str {
    ["left", "right"][side]
}

/// What the plugin says of one or more parts that are together.
#[derive(Clone, Default)]
pub struct Group {
    pub side: usize,
    pub ids: Vec<String>,
    pub front: String,
    pub heads: Vec<Value>,
    pub tail: Value,
    pub titled: bool,
    pub bare: bool,
    pub open: bool,
    /// How many of its rows are open, to see them inside.
    pub opened: f32,
    /// What it takes of what the mouse carries, wherever it is left in it.
    pub under: Value,
    /// How tall all its rows are, and how many of them the person wants to see.
    pub full: f32,
    pub most: Option<f32>,
    /// How tall each one is.
    pub rows: Vec<f32>,
}

impl Group {
    fn read(side: usize, node: &Value) -> Self {
        let all = node.get("in").and_then(Value::as_array).unwrap_or(&[]);
        let heads: Vec<Value> = all.iter().filter(|one| string(one, "t") == "head").cloned().collect();
        let rows: Vec<f32> = node.get("rows").and_then(Value::as_array).unwrap_or(&[]).iter().filter_map(|high| number(Some(high))).collect();
        Self {
            side,
            ids: heads.iter().map(|head| string(head, "id").to_string()).collect(),
            front: string(node, "front").to_string(),
            tail: node.get("tail").cloned().unwrap_or_default(),
            titled: is(node, "titled"),
            bare: is(node, "bare"),
            open: is(node, "open"),
            opened: number(node.get("opened")).unwrap_or(0.0),
            under: node.get("under").cloned().unwrap_or_default(),
            full: rows.iter().map(|high| high + SPACE).sum::<f32>().max(SPACE) - SPACE,
            rows,
            most: number(node.get("most")),
            heads,
        }
    }

    /// What its title takes over its rows.
    pub fn head(&self) -> f32 {
        if self.bare { 0.0 } else { ROW + SPACE }
    }

    pub fn has(&self, id: &str) -> bool {
        self.ids.iter().any(|one| one == id)
    }

    /// How many rows it has, when all of them are as tall as a title.
    pub fn count(&self) -> f32 {
        ((self.full + SPACE) / (ROW + SPACE)).ceil()
    }

    /// How many of them are seen.
    pub fn seen(&self) -> f32 {
        self.most.unwrap_or(self.count()).min(self.count())
    }

    /// How much of its rows is seen when nobody pulls its border.
    pub fn tall(&self) -> f32 {
        self.most.map_or(self.full, |rows| self.full.min(rows * (ROW + SPACE) - SPACE))
    }
}

/// The title of a part between others: where it starts, how wide it is, and whether only its icon fits.
#[derive(Clone)]
pub struct Tab {
    pub id: String,
    pub x: f32,
    pub w: f32,
    pub is_icon: bool,
}

pub fn title_font() -> TextStyle {
    TextStyle::new(12.0, 600.0).lh(18.0)
}

pub fn tab_width(title: &str) -> f32 {
    rune::text::content_widths(title, &[], title_font()).1.ceil() + 2.0 * PAD
}

fn tabs_of(group: &Group, room: f32) -> Vec<Tab> {
    let wide: Vec<f32> = group.heads.iter().map(|head| tab_width(string(head, "label"))).collect();
    let room = room - TAIL - 18.0;
    let is_full = group.ids.len() > 1 && wide.iter().sum::<f32>() > room;
    let icons = 23.0 * (group.ids.len() as f32 - 1.0);
    let mut x = 0.0;
    group.ids.iter().zip(wide).map(|(id, w)| {
        let is_icon = is_full && *id != group.front;
        let w = if is_icon { 23.0 } else if is_full { w.min(room - icons) } else { w };
        x += w;
        Tab { id: id.clone(), x: x - w, w, is_icon }
    }).collect()
}

/// What the frames change of a part without drawing the window again.
pub struct Seen {
    pub at: Live<[f32; 2]>,
    pub press: Live<f32>,
    pub alpha: Live<f32>,
    pub head: Live<f32>,
    pub folded: Live<f32>,
    pub turn: Live<f32>,
    pub cap: Live<[f32; 4]>,
    pub border: Live<[f32; 2]>,
    pub coming: Live<f32>,
    pub coming_at: Live<[f32; 2]>,
    pub left: Live<f32>,
}

pub struct Part {
    pub key: u64,
    pub group: Group,
    pub y: Spring,
    pub press: Spring,
    /// Where it was pressed, in parts of its size.
    pub origin: [f32; 2],
    /// 1 when it is folded.
    pub fold: Spring,
    /// 1 when its arrow points up.
    pub up: Spring,
    /// How it moves if the person just opened or closed one of its rows.
    pub folding: Option<How>,
    pub alpha: Spring,
    pub head: Spring,
    pub air: f32,
    /// How tall its rows are while its border is pulled.
    pub live: Option<f32>,
    /// How much of them is drawn. The next part goes over what is not seen any more.
    pub shown: f32,
    /// How far its rows scroll.
    pub roll: f32,
    /// What it has is in the hand, or on its way.
    pub is_hole: bool,
    pub tabs: Vec<Tab>,
    /// The tab that would be there if the hand left it now, and the one that went.
    pub coming: Option<String>,
    pub tab: Spring,
    pub left: Option<(Value, f32, Spring)>,
    pub seen: Seen,
}

impl Part {
    fn new(key: u64, group: Group) -> Self {
        let fold = f32::from(u8::from(!group.open));
        Self {
            key, group, y: Spring::new(0.0, 0.1), press: Spring::new(1.0, 0.0005), origin: [0.5; 2], fold: Spring::new(fold, 0.004), up: Spring::new(1.0 - fold, 0.004), folding: None, alpha: Spring::new(1.0, 0.01), head: Spring::new(1.0, 0.01),
            air: 0.0, live: None, shown: 0.0, roll: 0.0, is_hole: false, tabs: Vec::new(), coming: None, tab: Spring::new(1.0, 0.01), left: None,
            seen: Seen { at: Live::new([0.0; 2]), press: Live::new(1.0), alpha: Live::new(1.0), head: Live::new(1.0), folded: Live::new(0.0), turn: Live::new(std::f32::consts::PI * (1.0 - fold)), cap: Live::new([0.0; 4]), border: Live::new([0.0; 2]), coming: Live::new(1.0), coming_at: Live::new([0.0; 2]), left: Live::new(0.0) },
        }
    }

    pub fn size(&self) -> f32 {
        if self.group.open { self.group.head() + self.live.unwrap_or(self.group.tall()) } else { ROW }
    }

    /// Before which of its rows something goes, by where its middle is.
    pub fn row_at(&self, middle: f32) -> usize {
        let mut top = self.y.x + self.group.head() - self.roll;
        for (i, tall) in self.group.rows.iter().enumerate() {
            if middle < top + tall / 2.0 {
                return i;
            }
            top += tall + SPACE;
        }
        self.group.rows.len()
    }

    pub fn is_full(&self) -> bool {
        self.tabs.iter().any(|tab| tab.is_icon)
    }
}

pub struct Side {
    /// Whether the plugin shows it, over the conversation or beside it, and how wide it is.
    pub open: bool,
    pub over: bool,
    pub wide: f32,
    /// How much of it is out.
    pub out: Spring,
    /// How much room the conversation gives it. While a part is in the hand this does not change.
    pub give: Spring,
    /// Whether the conversation already left it its room.
    pub is_in: bool,
    /// The last one that there was, which is seen until it goes.
    pub tree: Option<Value>,
    pub end: Spring,
    /// The line between its links and its lists, and how much of it is seen.
    pub divider: Spring,
    pub shade: Spring,
    /// What its parts need, and what they have while something moves.
    pub tall: f32,
    pub drawn: f32,
    pub at: f32,
    pub seen: f32,
    /// The scroll on its way, to the `goal` if there is one. What gets shorter does not take the scroll with it at once.
    pub roll: Option<(Spring, Option<f32>)>,
    pub most: f32,
    pub out_at: Live<[f32; 2]>,
    pub alpha: Live<f32>,
    pub end_at: Live<[f32; 2]>,
    pub divider_at: Live<[f32; 2]>,
    pub divider_shade: Live<f32>,
}

impl Side {
    fn new() -> Self {
        Self { open: false, over: false, wide: 264.0, out: Spring::new(0.0, 0.1), give: Spring::new(0.0, 0.1), is_in: false, tree: None, end: Spring::new(0.0, 0.1), divider: Spring::new(0.0, 0.1), shade: Spring::new(0.0, 0.01), tall: 0.0, drawn: 0.0, at: 0.0, seen: 0.0, roll: None, most: 0.0, out_at: Live::new([0.0; 2]), alpha: Live::new(1.0), end_at: Live::new([0.0; 2]), divider_at: Live::new([0.0; 2]), divider_shade: Live::new(0.0) }
    }
    /// How wide what is in it is.
    pub fn room(&self) -> f32 {
        self.wide - self.frame() - 2.0 * SIDE
    }
    /// What it has of the frame of the window, at its side and over it.
    pub fn frame(&self) -> f32 {
        if self.over { 0.0 } else { FRAME }
    }
    /// How far past the edge it begins, for its shadow not to be seen.
    pub fn spare(&self) -> f32 {
        if self.over { 32.0 } else { 0.0 }
    }
    /// Where the scroll will be.
    pub fn goal(&self) -> f32 {
        self.roll.as_ref().map_or(self.at, |(spring, _)| spring.to)
    }
}

pub struct Places {
    pub sides: [Side; 2],
    pub parts: Vec<Part>,
    /// The ones that go away.
    pub gone: Vec<Part>,
    pub flies: Vec<Fly>,
    pub hand: Option<Hand>,
    pub pull: Option<Pull>,
    /// The part that is pressed, where, and whether it is in the hand since then.
    pub pressed: Option<(String, [f32; 2])>,
    /// The one that the keys carry.
    pub held: Option<String>,
    pub groups: Vec<Group>,
    /// How many things the hand said, so a plan from before the last one is not used.
    pub said: u64,
    went: u64,
    reveals: Option<String>,
    keys: u64,
    pub size: Cell<[f32; 2]>,
    /// Whether the person asked for less motion.
    pub calm: Cell<bool>,
    pub last: Option<f64>,
    pub start_at: Live<[f32; 2]>,
    pub path_at: Live<[f32; 2]>,
    pub tools_at: Live<[f32; 2]>,
    pub mid_at: Live<[f32; 2]>,
    pub veil: Live<f32>,
}

impl Default for Places {
    fn default() -> Self {
        Self { sides: [Side::new(), Side::new()], parts: Vec::new(), gone: Vec::new(), flies: Vec::new(), hand: None, pull: None, pressed: None, held: None, groups: Vec::new(), said: 0, went: 0, reveals: None, keys: 0, size: Cell::new([0.0; 2]), calm: Cell::new(false), last: None, start_at: Live::new([0.0; 2]), path_at: Live::new([0.0; 2]), tools_at: Live::new([0.0; 2]), mid_at: Live::new([0.0; 2]), veil: Live::new(0.0) }
    }
}

fn find<'a>(node: &'a Value, kind: &str) -> Option<&'a Value> {
    if string(node, "t") == kind {
        return Some(node);
    }
    node.get("in").and_then(Value::as_array).unwrap_or(&[]).iter().find_map(|child| find(child, kind))
}

impl Places {
    /// Says what the hand did, with a number that the plan that knows it will have.
    pub fn tell(&mut self, act: Value) {
        self.said += 1;
        say(json!({ "act": act, "n": self.said as i64 }));
    }

    /// Reads the plan in a tree of the window. What the keys did is there at once.
    pub fn hear(&mut self, tree: &Value, by_keys: bool) {
        let Some(node) = find(tree, "sides") else {
            // Another screen took all the window, and what was moving is not seen any more.
            *self = Self { said: self.said, size: self.size.clone(), calm: self.calm.clone(), ..Self::default() };
            return;
        };
        if node.get("n").and_then(Value::as_u64).unwrap_or(0) < self.said {
            return;
        }
        let was_empty = self.groups.is_empty();
        let mut groups: Vec<Group> = Vec::new();
        for (i, name) in ["left", "right"].into_iter().enumerate() {
            let told = node.get(name).cloned().unwrap_or_default();
            let tree = node.get("in").and_then(Value::as_array).unwrap_or(&[]).iter().find(|one| string(one, "key") == name);
            let side = &mut self.sides[i];
            let wide = number(told.get("wide")).unwrap_or(side.wide);
            for spring in [&mut side.out, &mut side.give] {
                if spring.to == side.wide {
                    spring.x += wide - side.wide;
                    spring.to = wide;
                }
            }
            (side.wide, side.open, side.over) = (wide, is(&told, "open"), is(&told, "over"));
            match tree {
                Some(tree) => {
                    side.tree = Some(tree.clone());
                    groups.extend(find(tree, "places").and_then(|list| list.get("in")).and_then(Value::as_array).unwrap_or(&[]).iter().map(|group| Group::read(i, group)));
                }
                None => groups.extend(self.groups.iter().filter(|group| group.side == i).cloned()),
            }
        }
        self.held = node.get("held").and_then(Value::as_str).map(str::to_string);
        if self.hand.as_ref().is_some_and(|hand| node.get("carried").and_then(Value::as_str) != Some(hand.id.as_str())) {
            self.lose(); // its plugin is off now
        }
        if let (Some(hand), Some(from)) = (&mut self.hand, node.get("from").and_then(Spot::read)) {
            if hand.to == hand.from {
                hand.to = from;
            }
            hand.from = from;
        }
        let now = by_keys || was_empty;
        let went = node.get("went").and_then(Value::as_array).unwrap_or(&[]);
        if let (Some(id), Some(count)) = (went.first().and_then(Value::as_str), went.get(1).and_then(Value::as_u64)) {
            if count != self.went {
                self.went = count;
                self.reveals = Some(id.to_string());
                if !now && !self.calm.get() && groups.iter().any(|group| group.has(id)) {
                    self.send_off(id);
                }
            }
        }
        self.groups = groups;
        self.lay(now, None);
        if now {
            let carries = self.hand.is_some() || self.held.is_some();
            for side in &mut self.sides {
                side.shade.put(f32::from(u8::from(carries)));
            }
        }
        if let Some(id) = self.reveals.take_if(|_| self.hand.is_none()) {
            self.reveal(&id, now);
        }
    }

    /// Where what scrolls in a sidebar starts.
    pub fn top(&self, side: usize) -> f32 {
        let is_lined = || self.groups.iter().find(|group| group.side == 1).is_some_and(|group| !group.bare || group.front == "agents");
        self.sides[side].frame() + if side == 1 && (!self.sides[1].over || is_lined()) { BARE } else { TOP }
    }

    /// What the button of a sidebar over the conversation takes of the line of its first title.
    pub fn taken(&self, group: &Group) -> f32 {
        let is_first = group.side == 1 && self.groups.iter().find(|one| one.side == 1).is_some_and(|one| one.ids == group.ids);
        if is_first && self.sides[1].over { BUTTON + GAP } else { 0.0 }
    }

    /// Where the button and the name of the header are, with this much of each sidebar beside the conversation.
    pub fn heads(&self, left: f32) -> (f32, f32) {
        let at = (left + FRAME + START).max(LIGHTS);
        (at, at + BUTTON + GAP - 6.0) // the name is 6 inside its box
    }

    /// How much of each sidebar the tree has beside the conversation. While one moves it is not there yet, or not any more.
    pub fn beside(&self) -> [f32; 2] {
        [0, 1].map(|i| if self.sides[i].is_in { self.sides[i].wide } else { 0.0 })
    }

    /// Where the header starts in that tree, and how wide the room of its button is.
    pub fn start(&self) -> (f32, f32) {
        let [left, _] = self.beside();
        let (at, name) = self.heads(left);
        (at - left - FRAME, name - GAP - at)
    }

    pub fn part_of(&self, id: &str) -> Option<&Part> {
        self.parts.iter().find(|part| part.group.has(id))
    }

    /// Once the plan knows where it went, its place is scrolled to.
    pub fn lands(&mut self, id: &str) {
        self.reveals = Some(id.to_string());
    }

    fn is_flying(&self, id: &str) -> bool {
        self.flies.iter().any(|fly| fly.id == id && fly.fades.is_none())
    }

    /// Where the left of what a side has is, when the side is where it goes.
    pub fn left_of(&self, side: usize, out: f32) -> f32 {
        if side == 0 { out - self.sides[0].wide + self.sides[0].frame() + SIDE } else { self.size.get()[0] - out + SIDE }
    }

    /// Puts each part in its place of the plan. The ones that were there are found again, so they go on from where they are.
    pub fn lay(&mut self, now: bool, speed: Option<f32>) {
        let groups = self.groups.clone();
        let mut left: Vec<Option<Part>> = std::mem::take(&mut self.parts).into_iter().map(Some).collect();
        let hole = |all: &Self, group: &Group| group.ids.len() == 1 && all.is_flying(&group.ids[0]);
        let holes: Vec<bool> = groups.iter().map(|group| hole(self, group)).collect();
        let mut found: Vec<Option<Part>> = groups.iter().map(|_| None).collect();
        for by_first in [true, false] {
            for (i, group) in groups.iter().enumerate() {
                if found[i].is_some() {
                    continue;
                }
                let is_it = |part: &Part| (if by_first { part.group.ids[0] == group.ids[0] } else { group.ids.iter().any(|id| part.group.has(id)) }) && !(holes[i] && part.group.ids.len() > 1);
                if let Some(at) = left.iter().position(|part| part.as_ref().is_some_and(is_it)) {
                    found[i] = left[at].take();
                }
            }
        }
        let calm = self.calm.get();
        for mut part in left.into_iter().flatten() {
            if !(now || part.is_hole || calm) {
                part.alpha.go(0.0, FADE);
                self.gone.push(part);
            }
        }
        let away = self.hand.as_ref().is_some_and(|hand| hand.over.is_none());
        let mut fresh = Vec::new();
        for ((group, part), is_hole) in groups.into_iter().zip(found).zip(holes) {
            let room = self.sides[group.side].room();
            let is_new = part.as_ref().is_none_or(|part| part.group.side != group.side);
            let mut part = part.unwrap_or_else(|| {
                self.keys += 1;
                Part::new(self.keys, group.clone())
            });
            let tabs = tabs_of(&group, room - self.taken(&group));
            let coming = (group.ids.len() > 1).then(|| group.ids.iter().find(|id| self.is_flying(id)).cloned()).flatten();
            if coming != part.coming {
                if let Some(before) = part.coming.take().filter(|before| !group.has(before)) {
                    if let (false, Some(tab), Some(head)) = (now, part.tabs.iter().find(|tab| tab.id == before), part.group.heads.iter().find(|head| string(head, "id") == before)) {
                        let mut fade = Spring::new(part.tab.x, 0.01);
                        fade.go(0.0, FADE);
                        part.left = Some((head.clone(), tab.x, fade));
                    }
                }
                part.tab = Spring::new(0.0, 0.01);
                if coming.is_some() {
                    part.left = None;
                    part.tab.goes(if away { 0.0 } else { 0.6 }, FADE, now);
                }
            }
            let was = (part.group.titled, part.is_full());
            if part.group.front != group.front {
                part.shown = 0.0;
                part.roll = 0.0;
            } else if group.opened != part.group.opened {
                part.folding = Some(if group.opened < part.group.opened { CLOSE } else { OPEN });
            }
            (part.group, part.tabs, part.coming, part.is_hole) = (group, tabs, coming, is_hole);
            if !is_new && !now && was != (part.group.titled, part.is_full()) {
                part.head.x = 0.2;
                part.head.go(1.0, FADE);
            }
            fresh.push(is_new);
            self.parts.push(part);
        }
        self.place(now, speed, None);
        for (part, is_new) in self.parts.iter_mut().zip(fresh) {
            if is_new {
                part.y.put(part.y.to);
                part.fold.put(part.fold.to);
                part.up.put(part.up.to);
                part.alpha.put(1.0);
                if !part.is_hole && !now {
                    part.alpha.x = 0.0;
                }
            }
        }
        self.size_flies();
        self.outs(now);
        self.rooms(false);
        self.publish();
    }
}
