//! The message of a person, which stays at the top while its answer is read.
use rune::rune_json::Value;
use rune::{Cursor, El};

use super::{Drawing, children, is};
use crate::motion::at_once;
use crate::ui::{Ui, act, number, string};

/// Of the screen: a longer message is read to its end before it turns small.
const TALL: f32 = 0.7;

impl Drawing<'_> {
    /// A message that stays at the top, as `sticky` does in the page. It sticks with `small` points of it in view, and its parent pushes it out.
    /// Until then what it says holds at the top while the rest goes, so it gets smaller, and the face of the small one comes over it. What
    /// does not begin as that face does, or is longer than the screen, is not held: the face takes its place.
    pub(super) fn stays(&self, node: &Value, how: &Value) -> El {
        let key = string(node, "key").to_string();
        let small = number(how.get("small")).unwrap_or(0.0);
        let full = self.ui.heights.get(&key).copied().unwrap_or(small);
        let cut = (full - small).max(0.0);
        let tall = cut > 0.0 && full > self.ui.seen[1] * TALL;
        let held = cut > 0.0 && !tall && !is(how, "swaps");

        let measured = key.clone();
        let said = self.lay(node, at_once(rune::col())).on_layout_tx(move |ui: &mut Ui, [.., high]: [f32; 4], tx| {
            if ui.heights.insert(measured.clone(), high) == Some(high) {
                tx.live_only();
            }
        });
        let said = said.children(children(node).iter().map(|child| self.node(child)));

        // It begins to be seen where the one of the page does.
        let from = if tall { (cut - 60.0).max(0.0) } else { cut * 0.7 };
        let [at, small_at, face_at] = [key.clone(), format!("small {key}"), format!("face {key}")];
        let flags = [at.clone(), small_at.clone(), face_at.clone()];
        let top = number(how.get("top")).unwrap_or(0.0);
        let mut made = at_once(rune::col()).key(format!("stays {key}")).w_full().sticky_top_showing(small.min(full)).fill(self.color("back"));
        made = made.on_drawn_layout_tx(move |ui: &mut Ui, [_, y, ..]: [f32; 4], tx| {
            // One that was passed has no face: a button for each would be found by who does not see it.
            let seen = y + full > top;
            let mut changed = false;
            for (flag, is_so) in flags.iter().zip([y < top - 0.5, y <= top - cut + 0.5, y <= top - from.max(0.5)]) {
                if ui.moved.contains(flag) != (seen && is_so) {
                    changed = true;
                    if !ui.moved.remove(flag) {
                        ui.moved.insert(flag.clone());
                    }
                }
            }
            if !changed {
                tx.live_only();
            }
        });
        made = if held { made.h(full).child(at_once(rune::col()).w_full().h(small).sticky_top(0.0).child(said)) } else { made.child(said) };
        // Only while it shrinks: at rest, what goes over its edges is seen, as the ring of the keys.
        if cut > 0.0 && self.ui.moved.contains(&key) {
            made = made.clip_y();
        }

        // Not before it is seen: over the message, even unseen, it takes the mouse from it. One with nothing to cut is small as soon as it is at the top.
        let is_due = if cut > 0.0 { self.ui.moved.contains(&face_at) } else { self.ui.moved.contains(&at) || self.ui.moved.contains(&small_at) };
        let Some(face) = how.get("face").filter(|_| is_due) else { return made };
        let mut face_of = self.node(face);
        if let Some(what) = how.get("do").cloned().filter(|_| self.ui.moved.contains(&small_at)) {
            face_of = face_of.on_press(move |_: &mut Ui| act(&what)).cursor(Cursor::Pointer);
        }
        if cut <= 0.0 {
            return made.child(face_of.pin(Some(0.0), Some(0.0), Some(0.0), None).stuck_reveal(1.0));
        }
        made.child(at_once(rune::col()).pin(Some(0.0), Some(from), Some(0.0), None).h(small).sticky_top(0.0).child(face_of.stuck_reveal(cut - from)))
    }

    /// Where one that stays is in what scrolls. It is where `center` and `reveal` go: of the one that is stuck they see it in view.
    pub(super) fn place(&self, node: &Value) -> Option<El> {
        let key = string(node, "key");
        let high = self.ui.heights.get(key)?.min(self.ui.seen[1] * TALL);
        Some(at_once(rune::col()).key(format!("place {key}")).pin(Some(0.0), Some(0.0), Some(0.0), None).h(high))
    }
}
