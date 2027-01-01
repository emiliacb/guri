//! What is written in the fields, by the person or by the plugin. The plugin sends a text whole, with how many times the person had changed the one that it comes from.
use rune::Tx;
use rune::rune_json::{Value, json};
use rubric_window::HAS_CORE;

use crate::ui::{DRAFT, Ui, byte_of, plain, say, string, utf16_of};

impl Ui {
    pub fn typed(&mut self, name: &str) {
        let Some(field) = self.fields.get_mut(name) else { return };
        field.typed += 1;
        let text = &field.edit.text;
        say(json!({ "typed": name, "text": text.as_str(), "before": utf16_of(text, field.edit.focus) as i64, "n": field.typed as i64 }));
    }

    /// Tells the plugin where the cursor of the messages is when it moved, which can be without a letter.
    pub fn tell_cursor(&self) {
        let before = if HAS_CORE { utf16_of(&plain(&self.draft), self.draft.note.head) } else { self.fields.get(DRAFT).map_or(0, |field| utf16_of(&field.edit.text, field.edit.focus)) };
        if self.cursor.replace(before) != before {
            say(json!({ "cursor": DRAFT, "before": before as i64 }));
        }
    }

    /// One with a `step` puts a part where the person is writing: it can be undone alone, it waits for a letter that is half written, which would be lost, and its `step` is given back if it is late.
    /// The ones that wait go in their order, and a whole text takes their place.
    pub fn set(&mut self, value: &Value, tx: &mut Tx) {
        let (name, text) = (string(value, "field"), string(value, "text"));
        let step = value.get("step");
        if step.is_none() && name == DRAFT {
            self.waits.clear();
        }
        let is_draft = HAS_CORE && name == DRAFT;
        let (typed, is_composing) = match self.fields.get(name) {
            _ if is_draft => (self.typed, self.composing),
            Some(field) => (field.typed, field.edit.is_composing()),
            None => return,
        };
        if step.is_some() && (is_composing || !self.waits.is_empty()) {
            return self.waits.push(value.clone());
        }
        if value.get("n").and_then(Value::as_u64).is_some_and(|n| n < typed) {
            if let Some(step) = step {
                say(json!({ "late": step.clone() }));
            }
            return;
        }
        let at = value.get("before").and_then(Value::as_u64).map_or(text.len(), |before| byte_of(text, before as usize));
        if is_draft {
            return if text.is_empty() { self.draft.open("", tx) } else { self.draft.amend(text, at, tx) };
        }
        let Some(field) = self.fields.get_mut(name) else { return };
        if field.edit.text != text {
            if step.is_some() { field.edit.replace_text_recorded(text) } else { field.edit.amend_text(text) }
        }
        if text.is_empty() {
            field.edit.clear_history(); // a message that was sent does not come back, as in the field of Rubric
        }
        field.edit.anchor = at;
        field.edit.focus = at;
    }
}
