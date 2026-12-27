//! What the mouse takes: the edge of a sidebar, one of its rows, and a card that goes to a column.
use rune::rune_json::{Value, json, parse_owned};
use rune::{Color, Cursor, Drag, El, Phase, Shadow, Tx};

use crate::ui::{Ui, act, say, string};

/// What the mouse can do with a node when it takes it, or leaves something in it, which has the color `lit` meanwhile.
pub fn drag(node: &Value, mut made: El, ui: &Ui, lit: Color) -> El {
    let follow = |what: Value| move |ui: &mut Ui, drag: &mut Drag, _: &mut Tx| {
        ui.by_keys = false;
        let step = match drag.phase {
            Phase::Down => "down",
            Phase::Move => "move",
            Phase::Up => if drag.cancelled() { "back" } else { "up" },
        };
        say(json!({ "act": what.clone(), "step": step, "by": f64::from(drag.dx), "down": f64::from(drag.dy), "clicks": drag.clicks }));
    };
    if let Some(what) = node.get("shifts").cloned() {
        made = made.on_drag(follow(what)); // without moving it is still a click
    }
    if let Some(what) = node.get("pull").cloned() {
        made = made.on_drag(follow(what)).cursor(Cursor::ResizeEw).focusable(false).preserve_focus_on_press(true);
    }
    if let Some(what) = node.get("carries").cloned() {
        made = made.drag_payload(what.to_string()).drag_preview_opacity(0.95);
    }
    if let Some(what) = node.get("takes").cloned() {
        let key = string(node, "key").to_string();
        let mine = key.clone();
        made = made.on_payload_hover(move |ui: &mut Ui, hover, _| {
            if hover.over() {
                ui.over = key.clone();
            } else if ui.over == key {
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
