//! What a conversation says of where it is scrolled: that the end is far, and that the person is near what is drawn first or last.
use std::cell::Cell;

use rune::{El, Tx};
use rune::rune_json::{Value, json};

use super::is;
use crate::ui::{Ui, say, string};

/// How near the first or the last that is drawn more is asked for, in points.
const MORE: f32 = 1200.0;

/// Past the room over the first message, or what is held is the column of all of them, which does not move.
const OFF_TOP: f32 = 40.0;

pub fn scrolled(made: El, node: &Value) -> El {
    let Some(what) = node.get("scrolled").cloned() else { return made };
    let was = Cell::new(is(node, "far"));
    let [is_early, is_late] = ["early", "late"].map(|name| node.get(name).is_some());
    // Once for each tree: at the very top it stays near after it gets more.
    let [early, late] = ["early", "late"].map(|name| Cell::new(node.get(name).cloned()));
    let key = string(node, "key").to_string();
    made.scroll_anchor().on_scroll_offset_state(move |ui: &mut Ui, at, tx| {
        ui.seen = [at.offset[1], at.viewport[1]];
        let below = at.max[1] - at.offset[1];
        // At the very top or bottom what comes is shown and what was read goes, so it stays off them while there is more.
        if is_early && at.offset[1] < OFF_TOP && at.max[1] > OFF_TOP {
            tx.scroll_to_y(key.clone(), OFF_TOP);
        } else if is_late && below < 1.0 && at.max[1] > 1.0 {
            tx.scroll_to_y(key.clone(), at.max[1] - 1.0);
        }
        if at.offset[1] < MORE && let Some(what) = early.take() {
            say(json!({ "act": what }));
        }
        if below < MORE && let Some(what) = late.take() {
            say(json!({ "act": what }));
        }
        let far = below > at.viewport[1] / 2.0;
        if was.replace(far) != far {
            say(json!({ "act": what.clone(), "far": far }));
        }
        tx.live_only();
    })
}

/// What a tree with more or other messages than the one before says of the conversation.
fn kept(tree: &Value) -> Option<u64> {
    tree.get("keeps").and_then(Value::as_u64).or_else(|| tree.get("in")?.as_array()?.iter().find_map(kept))
}

/// When more are drawn at one end, what is read stays where it is, also while the person scrolls, when Rune holds nothing by itself.
pub fn keep(before: Option<&Value>, after: &Value, tx: &mut Tx) {
    if before.and_then(kept).is_none_or(|was| kept(after).is_none_or(|is| is == was)) {
        return;
    }
    tx.read_elements(|_: &mut Ui, all, tx| {
        let tops = |start: &'static str| all.iter().filter_map(move |one| Some((one.key.as_deref().filter(|key| !one.exiting && key.starts_with(start))?, one.rect[1])));
        let Some((_, top)) = tops("thread ").next() else { return };
        if let Some((key, _)) = tops("around ").filter(|(_, y)| *y >= top).min_by(|a, b| a.1.total_cmp(&b.1)) {
            tx.keep_on_screen(key);
        }
    });
}
