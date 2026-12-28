// Rubric 5309372, MIT (LICENSE). Made by build.js
//! What the keys and the writing do in a table, which is drawn with its cells also while the cursor is in it. The core says where the cells are.
use std::ops::Range;

use rune::Tx;

use crate::field::{Field, HasField, edit};
use crate::note::{InTable, Slot, Unit, WROTE};
use crate::options;

/// The cell of a place of a line, where a "|" is of the cell that it ends.
pub(crate) fn cell_at(cells: &[Slot], at: usize) -> usize {
    cells.iter().position(|cell| at <= cell.end).unwrap_or(cells.len() - 1)
}

impl Field {
    /// The cells of a line that is drawn with them, or none. The one of the cursor has also the blanks before it, which are still being written.
    pub(crate) fn cells(&self, line: usize) -> Vec<Slot> {
        if self.shows_marks {
            return Vec::new();
        }
        let mut cells = self.note.cells(line);
        let (cursor, at) = self.note.place_of(self.note.head);
        if cursor == line && !cells.is_empty() {
            let cell = cell_at(&cells, at);
            let cell = &mut cells[cell];
            if cell.from < cell.to {
                cell.to = at.min(cell.end).max(cell.to);
            }
        }
        cells
    }

    /// The line and the number of a cell that is drawn, but that its line has not.
    pub(crate) fn lacking(&self, key: &str) -> Option<(usize, usize)> {
        let (id, column) = key.split_once(':')?;
        let (id, column) = (id.parse::<u64>().ok()?, column.parse().ok()?);
        let line = self.note.lines.iter().position(|line| line.id == id)?;
        (column >= self.cells(line).len()).then_some((line, column))
    }

    /// Does `f`, and if the text changed it puts the columns of the table of the cursor in line, as a part of the same step to undo.
    pub(crate) fn lined<T>(&mut self, f: impl FnOnce(&mut Self) -> T) -> T {
        let changes = self.note.changes;
        let done = f(self);
        if self.note.changes != changes && !self.shows_marks {
            self.note.align();
        }
        done
    }

    /// Writes in the place of what is selected.
    pub(crate) fn write(&mut self, text: &str) {
        if self.shows_marks { self.note.insert(text) } else { self.note.insert_in_cell(text) }
    }

    /// A letter that is typed, or a few.
    pub(crate) fn typed(&mut self, text: &str) {
        let mut letters = text.chars();
        let only = letters.next().filter(|_| letters.next().is_none());
        if !only.is_some_and(|letter| self.pair(letter.into())) {
            self.write(text);
            if only.is_some() {
                self.pair(WROTE);
            }
        }
    }

    pub(crate) fn erase(&mut self, unit: Unit, forward: bool) {
        if self.shows_marks { self.note.erase(unit, forward) } else { self.note.erase_in_cell(unit, forward) }
    }

    pub(crate) fn move_by(&mut self, unit: Unit, forward: bool, extend: bool) {
        if self.shows_marks { self.note.move_by(unit, forward, extend) } else { self.note.move_in_table(unit, forward, extend) }
    }

    /// It is false if the cursor is not in a table that is drawn with its cells.
    pub(crate) fn in_table(&mut self, what: InTable) -> bool {
        // Enter writes over a table that is taken whole, as the other keys do.
        !self.shows_marks && !(matches!(what, InTable::Below) && self.note.take_tables()) && self.note.in_table(what)
    }

    /// The lines of the table of one, with its rule.
    pub(crate) fn rows_of(&self, line: usize) -> Range<usize> {
        let is_of_table = |&line: &usize| self.is_rule(line) || !self.cells(line).is_empty();
        let first = (0..line).rev().take_while(is_of_table).last().unwrap_or(line);
        first..(line..self.note.lines.len()).take_while(is_of_table).last().unwrap_or(line) + 1
    }

    /// The row after or before one, past the rule.
    fn next_row(&self, line: usize, down: bool) -> Option<usize> {
        let step = |line: usize| if down { Some(line + 1).filter(|&line| line < self.note.lines.len()) } else { line.checked_sub(1) };
        let next = step(line)?;
        let next = if self.is_rule(next) { step(next)? } else { next };
        (!self.cells(next).is_empty()).then_some(next)
    }

    /// Whether a line is the one below the first one of a table.
    pub(crate) fn is_rule(&self, line: usize) -> bool {
        let style = self.style_of(&self.note.look(line, None), &self.theme.light);
        style.is_row && style.is_rule
    }
}

/// Up and down go by the rows of a cell that folds, and then to the same column of the next row. It is false out of a table.
pub(crate) fn go_to_row<S: HasField>(field: &Field, down: bool, extend: bool, tx: &mut Tx) -> bool {
    let (line, at) = field.note.place_of(field.note.head);
    let cells = field.cells(line);
    if cells.is_empty() {
        return false;
    }
    let column = cell_at(&cells, at);
    let (start, words) = (field.note.byte_of(line, 0), cells[column]);
    let [left, top, _, height] = field.cursor;
    let x = field.column.unwrap_or(left);
    let step = field.theme.size / 2.0;
    let y = if down { top + height + step } else { top - step };
    tx.text_at_in(field.key, x, y, true, move |state: &mut S, hit, tx| {
        edit(state, tx, |field, tx| {
            let found = hit.filter(|hit| (hit.rect()[1] - top).abs() > height / 2.0).and_then(|hit| field.byte_of(hit.key()?, hit.offset()));
            let folded = found.filter(|byte| (start + words.from..=start + words.to).contains(byte));
            let next = folded.or_else(|| {
                let line = field.next_row(line, down)?;
                let cells = field.cells(line);
                let cell = cells[column.min(cells.len() - 1)];
                let mut to = (cell.from + at.saturating_sub(words.from)).min(cell.to);
                while !field.note.lines[line].text.is_char_boundary(to) {
                    to -= 1;
                }
                Some(field.note.byte_of(line, to))
            });
            if let Some(byte) = next {
                let head = field.past(byte, if extend { field.note.anchor } else { byte });
                field.note.select(if extend { field.note.anchor } else { head }, head);
            } else if !extend {
                field.in_table(if down { InTable::LeaveDown } else { InTable::LeaveUp });
            } else {
                // What is selected goes on out of the table.
                let rows = field.rows_of(line);
                let end = |line: usize| field.note.byte_of(line, field.note.lines[line].text.len());
                let head = if !down {
                    rows.start.checked_sub(1).map_or(0, end)
                } else if rows.end < field.note.lines.len() {
                    field.note.byte_of(rows.end, 0)
                } else {
                    end(rows.end - 1)
                };
                field.note.select(field.note.anchor, head);
            }
            field.changed(tx);
            field.column = Some(x);
            true
        });
        options::look(state, false, tx);
    });
    true
}
