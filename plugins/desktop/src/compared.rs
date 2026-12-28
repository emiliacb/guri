//! What changed in the texts of the trees, which Rubric draws.
use std::collections::HashMap;

use rubric_window::changes::Changes;
use rubric_window::style::{Styler, Theme};
use rune::El;
use rune::rune_json::{Value, json};

use crate::ui::{Ui, act, string};

/// The changes of a node, and what they were made of.
pub struct Compared {
    what: String,
    changes: Changes,
}

/// Takes what a node of kind "changes" has. The same texts are not read again when only what is chosen or opened is another.
pub fn hear(known: &mut HashMap<String, Compared>, node: &Value, theme: &Theme, styler: Styler) {
    let key = string(node, "key");
    let of = |name: &str| node.get(name).cloned().unwrap_or_default();
    let what = json!({ "before": of("before"), "after": of("after"), "parts": of("parts") }).to_string();
    if known.get(key).is_none_or(|one| one.what != what) {
        match Changes::new(key, &what, styler) {
            Ok(changes) => { known.insert(key.to_string(), Compared { what, changes }); }
            Err(error) => {
                known.remove(key);
                return eprintln!("the changes: {error}");
            }
        }
    }
    if let Some(Compared { changes, .. }) = known.get_mut(key) {
        let part = |value: &Value| value.as_u64().map(|part| part as usize);
        changes.set_theme(Theme { height: 1.5, ..*theme });
        changes.opened = of("opened").as_array().into_iter().flatten().filter_map(part).collect();
        changes.chosen = node.get("chosen").and_then(part);
    }
}

pub fn draw(known: &HashMap<String, Compared>, node: &Value, dark: bool) -> El {
    let Some(Compared { changes, .. }) = known.get(string(node, "key")) else { return rune::el() };
    let opens = node.get("opens").and_then(Value::as_array).unwrap_or(&[]).to_vec();
    changes.view(dark, move |_: &mut Ui, part, _| {
        let mut what = opens.clone();
        what.push(json!(part as i64));
        act(&Value::from(what));
    })
}
