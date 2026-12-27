//! Which title of a page is read, as it scrolls.

use rune::rune_json::{Value, json};
use rune::{El, ElementInfo, Tx};

use crate::ui::{Ui, number, say, string};

/// The page of a node with `spy`: each time that it moves, the titles are looked at again.
pub fn spied(made: El, node: &Value) -> El {
    let Some(spy) = node.get("spy").cloned() else { return made };
    made.on_scroll_offset_state(move |_: &mut Ui, at, tx: &mut Tx| {
        let (spy, is_end, is_scrolled) = (spy.clone(), at.max[1] - at.offset[1] < 1.0, at.offset[1] > 0.0);
        tx.read_elements(move |ui: &mut Ui, all, _| ui.reading(all, &spy, is_end, is_scrolled));
        tx.live_only();
    })
}

impl Ui {
    /// Says which title of a page is read, if the plugin does not know it: the last one that is over the top of what is seen, and where its scroll is.
    fn reading(&self, all: &[ElementInfo], spy: &Value, is_end: bool, is_scrolled: bool) {
        let shown = || all.iter().filter(|one| !one.exiting);
        let rect = |key: &str| shown().find(|one| one.key.as_deref() == Some(key)).map(|one| one.rect);
        let Some([_, top, ..]) = rect(string(spy, "page")) else { return };
        let count = number(spy.get("count")).unwrap_or(0.0) as usize;
        let is_over = |[_, y, ..]: [f32; 4]| y <= top + 48.0;
        // The note draws only the lines that are seen, so its headings are told apart by the last line that is over.
        let lines = &self.note.note.lines;
        let lowest = shown().filter(|one| is_over(one.rect) && one.path.contains("/note/")).filter_map(|one| {
            let id = one.key.as_deref().filter(|key| one.path.ends_with(&format!("/lines/{key}")))?;
            Some((one.rect[1], id))
        }).max_by(|one, other| one.0.total_cmp(&other.0));
        let over = lowest.and_then(|(_, id)| lines.iter().position(|line| line.id.to_string() == id));
        let passed = match over {
            Some(over) => self.headings().take_while(|line| *line <= over).count().saturating_sub(1),
            None => (0..count).filter(|at| rect(&format!("heading {at}")).is_some_and(is_over)).last().unwrap_or(0),
        };
        let now = json!([passed as i64, is_end, is_scrolled]);
        if spy.get("was").map(Value::to_string) != Some(now.to_string()) {
            say(json!({ "act": ["read", passed as i64, is_end, is_scrolled] }));
        }
    }
}
