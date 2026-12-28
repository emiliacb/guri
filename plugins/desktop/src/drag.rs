//! What the mouse takes: the edge of a sidebar, one of its rows, and a card that goes to a column.
use rune::rune_json::{Value, json, parse_owned};
use rune::{ActiveAppDragInfo, Color, Cursor, Drag, El, Live, Phase, Shadow, Tx};

use crate::draw::{embed, is, sides::bare};
use crate::fly::BESIDE;
use crate::places::Places;
use crate::ui::{Ui, act, say, string};

/// The place between two cards where one that is `carried` would go if it is left `y` down in this node, or nothing if it has none in this column.
fn slot(place: &Value, carried: &str, y: f32, height: f32) -> Option<u64> {
    let carried = parse_owned(carried).ok()?;
    if carried.get("column") != place.get("column") && !is(place, "any") {
        return None;
    }
    let below = string(place, "side").is_empty() && y > height / 2.0;
    Some(place.get("at")?.as_u64()? + u64::from(below))
}

/// Whether a card would stay where it is there.
fn stays(place: &Value, carried: &str, slot: u64) -> bool {
    let carried = parse_owned(carried).unwrap_or_default();
    let at = carried.get("at").and_then(Value::as_u64).unwrap_or(u64::MAX - 1);
    carried.get("column") == place.get("column") && (slot == at || slot == at + 1)
}

/// Whether something is a row of a sidebar.
fn is_row(carried: &str) -> bool {
    parse_owned(carried).is_ok_and(|carried| string(&carried, "to") == "land")
}

/// A row of a sidebar while the mouse carries it. It is not cut, whatever part of it the mouse took.
pub struct Ghost {
    tree: Value,
    wide: f32,
    /// Whether no sidebar keeps it inside, because it comes from the column beside them.
    is_free: bool,
    at: Live<[f32; 2]>,
}

impl Ghost {
    pub fn follow(&self, places: &Places, drag: &ActiveAppDragInfo) {
        if let Some([x, y]) = drag.pointer() {
            let [left, top] = drag.grab_offset();
            self.at.set([if self.is_free { x - left } else { places.kept_in(x, x - left, self.wide) }, y - top]);
        }
    }

    pub fn draw(&self, ui: &Ui, dark: bool) -> El {
        let row = embed(ui, &self.tree, dark).w_full().fill(ui.color("raised", dark)).shadow(8.0, 24.0, Color::srgb(0).alpha(if dark { 0.55 } else { 0.16 }));
        rune::el().key("ghost").pin(Some(0.0), Some(0.0), None, None).w(self.wide).opacity(0.85).live_offset(&self.at).child(row).inert()
    }
}

/// All of the window: a row that is left in a sidebar where nothing else takes it was taken out of where it was, and out of them it goes back.
pub fn takes_out(made: El) -> El {
    made.accepts_payload(|_: &Ui, carried| carried.downcast_ref::<String>().is_some_and(|carried| is_row(carried)))
        .on_payload_drop_as(|ui: &mut Ui, _: &String, at, _| {
            if ui.places.is_in_side(at.x) {
                act(&json!(["take out"]));
            }
        })
}

/// What a node says, with how what it carries begins or ends.
fn with(tells: &Value, step: &str) -> Value {
    Value::from(tells.as_array().unwrap_or(&[]).iter().cloned().chain([Value::from(step)]).collect::<Vec<_>>())
}

/// Where the line is while a wiki, which is a part, goes among the favorites.
fn wiki_line(ui: &Ui, place: &Value, at: u64) -> Option<u64> {
    let slot = ui.places.hand.as_ref().filter(|hand| hand.over.is_some())?.to.before? as u64;
    let last = ui.places.part_of("favorites")?.group.rows.len() as u64;
    (string(place, "column") == "favorites" && (slot == at || (slot == last && at + 1 == last))).then_some(slot)
}

/// What the mouse can do with a node when it takes it, or leaves something in it, which has the color `lit` meanwhile. The `line` is where a card would go.
pub fn drag(node: &Value, mut made: El, ui: &Ui, lit: Color, line: Color) -> El {
    let follow = |what: Value| move |ui: &mut Ui, drag: &mut Drag, _: &mut Tx| {
        ui.by_keys = false;
        let step = match drag.phase {
            Phase::Down => "down",
            Phase::Move => "move",
            Phase::Up => if drag.cancelled() { "back" } else { "up" },
        };
        say(json!({ "act": what.clone(), "step": step, "by": f64::from(drag.dx), "down": f64::from(drag.dy), "at": [f64::from(drag.x / drag.w), f64::from(drag.y / drag.h)], "clicks": drag.clicks }));
    };
    if let Some(what) = node.get("pull").cloned() {
        made = made.on_drag(follow(what)).cursor(if is(node, "aims") { Cursor::Crosshair } else { Cursor::ResizeEw }).focusable(false).preserve_focus_on_press(true);
    }
    if let Some(what) = node.get("carries").cloned() {
        made = made.drag_payload(what.to_string()).drag_preview_opacity(if node.get("tells").is_some() { 0.0 } else { 0.95 });
        if let Some(tells) = node.get("tells").cloned() {
            let (end, tree) = (tells.clone(), bare(node));
            made = made.on_payload_drag_start(move |ui: &mut Ui, _, tx| {
                ui.by_keys = false;
                if let Some(drag) = tx.active_app_drag() {
                    let ghost = Ghost { tree: tree.clone(), wide: drag.source_size()[0] - BESIDE, is_free: tells.as_array().and_then(|all| all.get(1)?.as_str()) == Some("column"), at: Live::new([0.0; 2]) };
                    ghost.follow(&ui.places, &drag);
                    ui.ghost = Some(ghost);
                }
                act(&with(&tells, "start"));
            }).on_payload_drag_end(move |ui: &mut Ui, _, _| {
                ui.ghost = None;
                act(&with(&end, "end"));
            });
        }
    }
    if let Some(to) = node.get("takes").and_then(|what| what.as_array()?.first()?.as_str()).map(|name| name.split(' ').next().unwrap_or(name).to_string()) {
        made = made.accepts_payload(move |_: &Ui, carried| carried.downcast_ref::<String>().and_then(|carried| parse_owned(carried).ok()).is_some_and(|carried| string(&carried, "to") == to));
    }
    if let (Some(what), Some(place)) = (node.get("takes").cloned(), node.get("place").cloned()) {
        let mine = place.to_string();
        let place_at = place.get("at").and_then(Value::as_u64).unwrap_or(0);
        let (here, over) = (mine.clone(), place.clone());
        made = made.on_payload_hover(move |ui: &mut Ui, hover, _| {
            if let (Some(at), Some(carried)) = (hover.point(), hover.downcast_ref::<String>()) {
                ui.over = string(&over, "in").to_string();
                let slot = slot(&over, carried, at.y, at.h).filter(|slot| !stays(&over, carried, *slot));
                ui.line = Some((here.clone(), slot));
            } else if ui.line.as_ref().is_some_and(|(at, _)| *at == here) {
                ui.line = None;
                ui.over.clear();
            }
        }).on_payload_drop_as(move |ui: &mut Ui, carried: &String, at, _| {
            ui.line = None;
            ui.over.clear();
            let mut all = what.as_array().unwrap_or(&[]).to_vec();
            all.push(parse_owned(carried).unwrap_or_default());
            all.extend(slot(&place, carried, at.y, at.h).map(Value::from));
            act(&Value::from(all));
        });
        if let Some(slot) = &ui.line.as_ref().filter(|(at, _)| *at == mine).and_then(|(_, slot)| *slot).or_else(|| wiki_line(ui, node.get("place").unwrap_or(&Value::Null), place_at)) {
            let end = if string(node.get("place").unwrap_or(&Value::Null), "side") == "under" || *slot > place_at { (None, Some(-1.0)) } else { (Some(-1.0), None) };
            made = made.child(rune::el().pin(Some(2.0), end.0, Some(2.0), end.1).h(2.0).radius(1.0).fill(line));
        }
    } else if let Some(what) = node.get("takes").cloned() {
        let key = string(node, "key").to_string();
        let mine = key.clone();
        let tells = node.get("tells").filter(|_| node.get("carries").is_none()).cloned().unwrap_or_default();
        made = made.on_payload_hover(move |ui: &mut Ui, hover, _| {
            if hover.over() {
                if ui.over != key {
                    act(&tells);
                }
                ui.over = key.clone();
            } else if ui.over == key && ui.line.is_none() {
                ui.over.clear();
            }
        }).on_payload_drop_as(move |ui: &mut Ui, carried: &String, _, _| {
            ui.over.clear();
            let mut all = what.as_array().unwrap_or(&[]).to_vec();
            all.push(parse_owned(carried).unwrap_or_default());
            act(&Value::from(all));
        });
        if ui.over == mine {
            made = made.fill(lit).box_shadow(Shadow { x: 0.0, y: 0.0, blur: 0.0, spread: 5.0, color: lit, inset: false });
        }
    }
    made
}
