// Rubric 5e60f7b, MIT (LICENSE). Made by build.js
//! The buttons that add and remove the rows and the columns of a table, seen beside the cell under the mouse.
use rune::{Cursor, El, TextStyle, Tx};

use crate::field::{Field, HasField, edit};
use crate::grid::cell_at;
use crate::note::InTable;
use crate::style::Colors;

const SIDE: f32 = 18.0;
const NEAR: f32 = 60.0;

/// The cell that they are for: the id of its line, and its column.
pub(crate) type Over = (u64, usize);

/// The cell of the buttons that are seen, after the first line of its table.
pub(crate) fn over(field: &Field) -> Option<(usize, Over)> {
    let over = field.tools.cell.filter(|_| !field.shows_marks)?;
    let line = field.note.lines.iter().position(|line| line.id == over.0)?;
    let first = (0..line).rev().take_while(|&line| field.is_rule(line) || !field.cells(line).is_empty()).last();
    Some((first.unwrap_or(line), over))
}

#[derive(Default)]
pub(crate) struct Tools {
    /// The cell that the buttons are for. After a press it is the one of the cursor.
    pub(crate) cell: Option<Over>,
    /// The cell that the mouse is over, or over its buttons. There is none after a press.
    under: Option<Over>,
    /// Where the mouse was the last time that it was over one.
    place: [f32; 2],
}

impl Tools {
    /// After a press the mouse has some room to go to the buttons of the cursor. Answers whether it went away from them.
    pub(crate) fn moved(&mut self, place: [f32; 2]) -> bool {
        if self.under.is_some() {
            self.place = place;
        }
        let is_far = (place[0] - self.place[0]).hypot(place[1] - self.place[1]) > NEAR;
        let is_left = self.under.is_none() && self.cell.is_some() && is_far;
        if is_left {
            self.cell = None;
        }
        is_left
    }
}

/// Tells when the mouse is over a cell, or over the buttons of one. The next one can say that it came before this one says that it left.
pub(crate) fn watch<S: HasField>(element: El, cell: Over) -> El {
    element.on_hover_change(move |state: &mut S, is_over, _| {
        let tools = &mut state.field_mut().tools;
        if is_over {
            (tools.cell, tools.under) = (Some(cell), Some(cell));
        } else if tools.under == Some(cell) {
            (tools.cell, tools.under) = (None, None);
        }
    })
}

/// The ones of the column, above the table.
pub(crate) fn of_column<S: HasField>(field: &Field, cell: Over, colors: &Colors) -> El {
    let buttons = [button::<S>(field, cell, InTable::AddColumn, colors), button::<S>(field, cell, InTable::RemoveColumn, colors)];
    watch::<S>(rune::row().justify_center().pin(Some(0.0), Some(-SIDE - 1.0), Some(0.0), None).h(SIDE + 1.0).children(buttons), cell)
}

/// The ones of the row, at the left of the table.
pub(crate) fn of_row<S: HasField>(field: &Field, cell: Over, colors: &Colors) -> El {
    let buttons = [button::<S>(field, cell, InTable::AddRow, colors), button::<S>(field, cell, InTable::RemoveRow, colors)];
    watch::<S>(rune::col().justify_center().pin(Some(-SIDE - 1.0), Some(0.0), None, Some(0.0)).w(SIDE + 1.0).children(buttons), cell)
}

fn button<S: HasField>(field: &Field, (id, column): Over, what: InTable, colors: &Colors) -> El {
    let (sign, label) = match what {
        InTable::AddColumn => ("+", "Add a column after this one"),
        InTable::RemoveColumn => ("−", "Remove this column"),
        InTable::AddRow => ("+", "Add a row below this one"),
        _ => ("−", "Remove this row"),
    };
    let place = rune::row().key(label).role("button").label(label).size(SIDE, SIDE).items_center().justify_center().radius(4.0).border(1.0, colors.line).fill(colors.back);
    let place = place.hover_group().hover_border(colors.accent).cursor(Cursor::Pointer).preserve_focus_on_press(true);
    place.on_press(move |state: &mut S, tx: &mut Tx| {
        tx.focus(state.field().key, false);
        edit(state, tx, |field, tx| {
            let Some(line) = field.note.lines.iter().position(|line| line.id == id) else { return false };
            field.note.to_cell(line, column);
            field.in_table(what);
            let (line, at) = field.note.place_of(field.note.head);
            let cells = field.cells(line);
            field.tools.under = None;
            field.tools.cell = (!cells.is_empty()).then(|| (field.note.lines[line].id, cell_at(&cells, at)));
            field.changed(tx);
            true
        });
    }).child(rune::text(sign).font(TextStyle::new(14.0, 400.0).family(field.theme.font).lh(SIDE)).color(colors.quiet).group_color(colors.accent))
}
