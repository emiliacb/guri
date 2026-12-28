//! A table: how wide each of its columns is.
use rune::rune_json::Value;
use rune::{El, GridTrack};

use super::{CODE_SIDE, Drawing, children, is, span_of};
use crate::ui::{number, string};

impl Drawing<'_> {
    /// The rows of a table, with each column as wide as in a browser: its longest word, and a part of the room that is left, as large as what it needs to be in one line.
    pub(super) fn rows(&self, node: &Value) -> (GridTrack, f32, Vec<El>) {
        let rows = children(node).chunks(number(node.get("columns")).map_or(1, |columns| columns.max(1.0) as usize));
        let mut widths = vec![(0.0_f32, 0.0_f32); rows.clone().next().map_or(0, <[Value]>::len)];
        for cells in rows.clone() {
            for (cell, width) in cells.iter().zip(&mut widths) {
                let (least, most) = self.widths(cell);
                *width = (width.0.max(least), width.1.max(most));
            }
        }
        let (least, most) = widths.iter().fold((0.0, 0.0), |(least, most), one| (least + one.0, most + one.1));
        let row = |cells: &[Value]| rune::row().children(cells.iter().zip(&widths).map(|(cell, (least, most))| self.node(cell).grow(most - least).flex_basis(*least).min_w(*least)));
        (GridTrack::minmax(GridTrack::fixed(least), GridTrack::fixed(most)), most, rows.map(row).collect())
    }

    /// Of a cell: with its longest word, and in one line or as wide as it can be.
    fn widths(&self, cell: &Value) -> (f32, f32) {
        let Some(written) = children(cell).first() else { return (0.0, 0.0) };
        let size = number(written.get("size")).unwrap_or(14.0);
        let (mut text, mut spans, mut side) = (String::new(), Vec::new(), number(cell.get("pr")).unwrap_or(0.0));
        for run in written.get("runs").and_then(Value::as_array).unwrap_or(&[]) {
            let from = text.len();
            text.push_str(string(run, "s"));
            spans.push(span_of(run, from, text.len(), size));
            if run.get("fill").is_some() {
                side += size * CODE_SIDE * 2.0;
            }
        }
        let (word, line) = rune::text::content_widths(&text, &spans, self.font(written));
        let least = if is(written, "anywhere") { 0.0 } else { word + side }.max(number(cell.get("minw")).unwrap_or(0.0));
        (least, (line + side).min(450.0).max(least))
    }
}
