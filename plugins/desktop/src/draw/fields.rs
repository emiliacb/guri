//! Draws what can be written in a line, and how tall that line is.
use rune::rune_json::{Value, json};
use rune::{CaretStyle, Color, El, Tx};

use super::{Drawing, is};
use crate::ui::{NOTE, Ui, act, number, say, string};

impl Drawing<'_> {
    /// How tall the line of a field is while nothing of it is picked.
    pub(super) fn caret_line(&self, node: &Value) -> Option<f32> {
        let name = string(node, "key");
        let (from, to) = self.ui.fields.get(name).or_else(|| self.ui.gone.get(name))?.edit.range();
        (from == to && !is(node, "long")).then(|| number(node.get("size")).unwrap_or(14.0) * 1.5)
    }

    pub(super) fn field(&self, node: &Value) -> El {
        let name = string(node, "key").to_string();
        let Some(field) = self.ui.fields.get(&name).or_else(|| self.ui.gone.get(&name)) else { return rune::el() };
        // What is picked is as tall as a line, and the caret is shorter than it. The page has both of the same height.
        let font = self.caret_line(node).map_or_else(|| self.font(node), |line| self.font(node).lh(line));
        let color = |usual| self.color(if string(node, "color") == "bad" { "bad" } else { usual });
        let mut made = rune::text_input(&field.edit, font).placeholder(string(node, "hint"), color("quiet")).caret(color("accent"), self.color("picked")).caret_blink(!self.ui.headless).caret_style(CaretStyle::new().width(1.0));
        if is(node, "away") && self.ui.by_keys {
            made = made.caret(Color::srgb(0).alpha(0.0), self.color("picked"));
        }
        if !is(node, "long") {
            made = made.single_line();
        }
        if is(node, "secret") {
            made = made.secure();
        }
        if is(node, "idle") {
            made = made.inert();
        }
        let (edited, typed) = (name.clone(), name.clone());
        made = made.on_edit_opt(move |ui: &mut Ui| ui.fields.get_mut(&edited).map(|field| &mut field.edit)).on_input_change(move |ui: &mut Ui, _| ui.typed(&typed));
        if name == NOTE {
            made = made.on_focus_change(|_: &mut Ui, is_focused, _: &mut Tx| say(json!({ "within": is_focused })));
        }
        if let Some(what) = node.get("blur").cloned() { made = made.on_focus_change(move |_: &mut Ui, is_focused, _: &mut Tx| if !is_focused { act(&what) }); }
        if let Some(what) = node.get("submit").cloned() {
            made = made.on_submit(move |_: &mut Ui, _| act(&what));
        }
        made
    }
}
