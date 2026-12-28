// Rubric da27899, MIT (LICENSE). Made by build.js
//! A note of the core, and a copy of its text in lines, which is what the window draws. If the core breaks, the note opens again from the copy.
use std::ops::Range;

unsafe extern "C" {
    fn rubric_open(text: *const u8, size: usize) -> u64;
    fn rubric_close(note: u64) -> bool;
    fn rubric_size(note: u64) -> i64;
    fn rubric_read(note: u64, from: u32, out: *mut u8, size: usize) -> u32;
    fn rubric_insert(note: u64, text: *const u8, size: usize, out: *mut u32, places: usize) -> u32;
    fn rubric_replace(note: u64, from: u32, to: u32, text: *const u8, size: usize, out: *mut u32, places: usize) -> u32;
    fn rubric_select(note: u64, anchor: u32, head: u32, out: *mut u32, places: usize) -> u32;
    fn rubric_move(note: u64, unit: u32, forward: bool, extend: bool, out: *mut u32, places: usize) -> u32;
    fn rubric_erase(note: u64, unit: u32, forward: bool, out: *mut u32, places: usize) -> u32;
    fn rubric_undo(note: u64, out: *mut u32, places: usize) -> u32;
    fn rubric_redo(note: u64, out: *mut u32, places: usize) -> u32;
    fn rubric_look(note: u64, first: u32, count: u32, from: u32, to: u32, out: *mut u32, room: usize) -> u32;
    fn rubric_look_in_cells(note: u64, first: u32, count: u32, from: u32, to: u32, out: *mut u32, room: usize) -> u32;
    fn rubric_cells(note: u64, at: u32, out: *mut u32, room: usize) -> u32;
    fn rubric_insert_in_cell(note: u64, text: *const u8, size: usize, out: *mut u32, places: usize) -> u32;
    fn rubric_erase_in_cell(note: u64, unit: u32, forward: bool, out: *mut u32, places: usize) -> u32;
    fn rubric_move_in_table(note: u64, unit: u32, forward: bool, extend: bool, out: *mut u32, places: usize) -> u32;
    fn rubric_in_table(note: u64, what: u32, out: *mut u32, places: usize) -> u32;
    fn rubric_to_cell(note: u64, at: u32, column: u32, out: *mut u32, places: usize) -> u32;
    fn rubric_align(note: u64, out: *mut u32, places: usize) -> u32;
    fn rubric_enter(note: u64, out: *mut u32, places: usize) -> u32;
    fn rubric_link(note: u64, at: u32, out: *mut u32, places: usize) -> u32;
    fn rubric_wait(note: u64) -> u32;
    fn rubric_settle(note: u64, number: u32, text: *const u8, size: usize, out: *mut u32, places: usize) -> u32;
    fn rubric_format(note: u64, style: *const u8, size: usize, out: *mut u32, places: usize) -> u32;
    fn rubric_now(note: u64, out: *mut u32, places: usize) -> u32;
    fn rubric_styles(out: *mut u8, room: usize) -> u32;
    fn rubric_check(manifest: *const u8, size: usize, out: *mut u8, room: usize) -> u32;
    fn rubric_question(note: u64, manifest: *const u8, size: usize, out: *mut u8, room: usize) -> u32;
    fn rubric_card(note: u64, at: u32, manifest: *const u8, size: usize, out: *mut u8, room: usize) -> u32;
    fn rubric_pair(note: u64, key: u32, manifest: *const u8, size: usize, out: *mut u32, places: usize) -> u32;
    fn rubric_options(answer: *const u8, size: usize) -> u32;
    fn rubric_choose(note: u64, manifest: *const u8, length: usize, chosen: *const u8, size: usize, out: *mut u32, places: usize) -> u32;
}

const LOST: u32 = 0;
const DONE: u32 = 1;
const HIDDEN: u32 = 1 << 31;

/// The keys of `Note::pair` that are not a letter, as `core/pairs.blood` has them.
pub const WROTE: u32 = 0;
pub const ERASES: u32 = 8;
pub const LEAVES: u32 = 13;

#[derive(Clone, Copy)]
#[repr(u32)]
pub enum Unit {
    Letter,
    Word,
    Line,
    All,
}

/// What `Note::in_table` does, as `rubric_in_table` has it.
#[derive(Clone, Copy)]
#[repr(u32)]
pub enum InTable {
    Next,
    Previous,
    Below,
    LeaveDown,
    LeaveUp,
    AddRow,
    AddColumn,
    RemoveRow,
    RemoveColumn,
}

/// A cell of a row of a table, in bytes of its line: where its words start and end, and where it ends.
#[derive(Clone, Copy)]
pub struct Slot {
    pub from: usize,
    pub to: usize,
    pub end: usize,
}

pub struct Line {
    /// It stays the same while the line is there, whatever comes above it.
    pub id: u64,
    pub text: String,
    /// Its line break, or nothing in the last one.
    pub end: &'static str,
}

/// How a line looks. A style has a bit for each of the names of `styles`.
pub struct Look {
    pub style: u32,
    pub parts: Vec<Part>,
}

pub struct Part {
    pub text: Range<usize>,
    pub style: u32,
    pub hides: bool,
}

/// Something in the text that leads to `target`.
#[derive(PartialEq)]
pub struct Link {
    pub range: Range<usize>,
    pub target: String,
}

/// What a plugin says of itself, as the core reads it.
pub struct Manifest(Vec<u8>);

impl Manifest {
    pub fn new(texts: &[String]) -> Result<Self, String> {
        let fields = fields_of(texts);
        let mut why = [0; 200];
        let code = unsafe { rubric_check(fields.as_ptr(), fields.len(), why.as_mut_ptr(), why.len()) };
        if code == DONE { Ok(Self(fields)) } else { Err(String::from_utf8_lossy(&why[..(code as usize).clamp(1, why.len()) - 1]).into()) }
    }
}

/// Each text with a byte after it that no text has.
fn fields_of<'a>(texts: impl IntoIterator<Item = &'a String>) -> Vec<u8> {
    texts.into_iter().flat_map(|text| text.bytes().chain([0xff])).collect()
}

pub struct Note {
    core: u64,
    /// How many times the note was opened. A place that waits is only of one.
    opened: u64,
    next_id: u64,
    pub lines: Vec<Line>,
    pub anchor: usize,
    pub head: usize,
    /// How many times the text changed.
    pub changes: u64,
}

impl Note {
    pub fn new(text: &str) -> Self {
        let mut note = Self { core: open(text), opened: 0, next_id: 0, lines: Vec::new(), anchor: 0, head: 0, changes: 0 };
        let size = unsafe { rubric_size(note.core) };
        let bytes = read(note.core, 0, usize::try_from(size).expect("the core lost the note")).expect("the core lost the note");
        note.lines = note.lines_of(&bytes);
        note
    }

    /// Another text, with nothing to undo.
    pub fn open(&mut self, text: &str) {
        let mut other = Self::new(text);
        // The names of the lines go on, so what Rune answers late of a line that was here finds none.
        for line in &mut other.lines {
            line.id += self.next_id;
        }
        other.next_id += self.next_id;
        other.changes = self.changes + 1;
        other.opened = self.opened + 1;
        *self = other;
    }

    /// The text with its line breaks as they were.
    pub fn text(&self) -> String {
        let mut text = String::new();
        for (index, line) in self.lines.iter().enumerate() {
            text += &line.text;
            // An edit can leave together two that would be read as one, so the second one is written whole.
            let is_half = line.end == "\n" && line.text.is_empty() && index > 0 && self.lines[index - 1].end == "\r";
            text += if is_half { "\r\n" } else { line.end };
        }
        text
    }

    /// What is selected, with "\n" between its lines.
    pub fn selected_text(&self) -> String {
        self.text_in(self.selected())
    }

    /// As `selected_text`, with all of each table that is taken whole.
    pub(crate) fn taken_text(&self) -> String {
        self.text_in(self.taken().unwrap_or_else(|| self.selected()))
    }

    fn text_in(&self, selected: Range<usize>) -> String {
        let ((first, from), (last, to)) = (self.place_of(selected.start), self.place_of(selected.end));
        let lines = self.lines[first..=last].iter().enumerate();
        lines.map(|(index, line)| &line.text[if index == 0 { from } else { 0 }..if first + index == last { to } else { line.text.len() }]).collect::<Vec<_>>().join("\n")
    }

    pub fn selected(&self) -> Range<usize> {
        self.anchor.min(self.head)..self.anchor.max(self.head)
    }

    /// What is selected, if a table is in it whole, or nothing. A table with its cells drawn that has all the words of its first and of its last cell in it is taken with what is around its words.
    fn taken(&self) -> Option<Range<usize>> {
        let selected = self.selected();
        if selected.is_empty() {
            return None;
        }
        let mut taken: Option<Range<usize>> = None;
        for end in [selected.start, selected.end] {
            let Some((table, words, is_one_cell)) = self.table_of(self.place_of(end).0) else { continue };
            // In a table of one cell its words are only words.
            if selected.start > words.start || selected.end < words.end || is_one_cell && (selected.start > table.start || selected.end < table.end) {
                continue;
            }
            let so_far = taken.unwrap_or_else(|| selected.clone());
            taken = Some(so_far.start.min(table.start)..so_far.end.max(table.end));
        }
        taken
    }

    /// The table of a line: its bytes, the ones from the words of its first cell to the ones of its last, and whether it has only one.
    fn table_of(&self, line: usize) -> Option<(Range<usize>, Range<usize>, bool)> {
        let names = styles();
        let is = |line: usize, name: &str| line < self.lines.len() && names.iter().position(|one| one == name).is_some_and(|bit| self.look(line, None).style & 1 << bit != 0);
        if !is(line, "table") {
            return None;
        }
        let (mut first, mut last) = (line, line);
        while first > 0 && !is(first, "header") {
            first -= 1;
        }
        while is(last + 1, "table") {
            last += 1;
        }
        // The rule has no cells, and can be the last line.
        let last_row = if self.cells(last).is_empty() { first } else { last };
        let (head, tail) = (self.cells(first), self.cells(last_row));
        let words = self.byte_of(first, head.first()?.from)..self.byte_of(last_row, tail.last()?.to);
        Some((self.byte_of(first, 0)..self.byte_of(last, self.lines[last].text.len()), words, first == last_row && head.len() == 1))
    }

    /// Selects all of each table that is taken whole, and answers whether there is one.
    pub(crate) fn take_tables(&mut self) -> bool {
        let Some(taken) = self.taken() else { return false };
        let (anchor, head) = if self.anchor < self.head { (taken.start, taken.end) } else { (taken.end, taken.start) };
        self.select(anchor, head);
        true
    }

    /// The line of a byte, and the byte in it.
    pub fn place_of(&self, mut byte: usize) -> (usize, usize) {
        for (index, line) in self.lines.iter().enumerate() {
            if byte <= line.text.len() {
                return (index, byte);
            }
            byte -= line.text.len() + 1;
        }
        let last = self.lines.len() - 1;
        (last, self.lines[last].text.len())
    }

    pub fn byte_of(&self, line: usize, at: usize) -> usize {
        self.lines[..line].iter().map(|line| line.text.len() + 1).sum::<usize>() + at
    }

    /// The marks that `near` touches are seen, and without it none is.
    pub fn look(&self, line: usize, near: Option<(usize, usize)>) -> Look {
        self.look_with(rubric_look, line, near)
    }

    /// The same for a table that is drawn with its cells: what is between them never shows.
    pub(crate) fn look_in_cells(&self, line: usize, near: Option<(usize, usize)>) -> Look {
        self.look_with(rubric_look_in_cells, line, near)
    }

    fn look_with(&self, look: unsafe extern "C" fn(u64, u32, u32, u32, u32, *mut u32, usize) -> u32, line: usize, near: Option<(usize, usize)>) -> Look {
        let (from, to) = near.map_or((1, 0), |(anchor, head)| (anchor.min(head), anchor.max(head)));
        let numbers = numbers_of(|out, room| unsafe { look(self.core, line as u32, 1, from as u32, to as u32, out, room) });
        if numbers.is_empty() {
            // The core lost the note, which the next edit finds out.
            return Look { style: 0, parts: vec![Part { text: 0..self.lines[line].text.len(), style: 0, hides: false }] };
        }
        let mut at = 0;
        let parts = numbers[2..].as_chunks().0.iter().map(|[size, style]| {
            let from = at;
            at += *size as usize;
            Part { text: from..at, style: style & !HIDDEN, hides: style & HIDDEN != 0 }
        });
        Look { style: numbers[0], parts: parts.collect() }
    }

    /// The cells of a line, or none if it is not a row of a table.
    pub(crate) fn cells(&self, line: usize) -> Vec<Slot> {
        let start = self.byte_of(line, 0);
        let numbers = numbers_of(|out, room| unsafe { rubric_cells(self.core, start as u32, out, room) });
        numbers.as_chunks().0.iter().map(|places| places.map(|place| place as usize - start)).map(|[_, from, to, end]| Slot { from, to, end }).collect()
    }

    /// The link that a byte touches.
    pub fn link_at(&self, byte: usize) -> Option<Link> {
        let mut out = [0_u32; 4];
        let code = unsafe { rubric_link(self.core, byte as u32, out.as_mut_ptr(), out.len()) };
        let [from, to, target_from, target_to] = out.map(|place| place as usize);
        if code == DONE { Some(Link { range: from..to, target: String::from_utf8(read(self.core, target_from, target_to - target_from)?).ok()? }) } else { None }
    }

    pub fn insert(&mut self, text: &str) {
        self.act(|core, out| unsafe { rubric_insert(core, text.as_ptr(), text.len(), out, 5) });
    }

    /// Gives a style to what is selected, or takes it away.
    pub fn format(&mut self, style: &str) {
        self.act(|core, out| unsafe { rubric_format(core, style.as_ptr(), style.len(), out, 5) });
    }

    /// The styles that all that is selected has, with a bit for each of the names of `styles`.
    pub fn now(&self) -> u32 {
        let mut out = 0;
        unsafe { rubric_now(self.core, &mut out, 1) };
        out
    }

    /// Does what the Enter key does.
    pub fn enter(&mut self) {
        self.act(|core, out| unsafe { rubric_enter(core, out, 5) });
    }

    pub fn replace(&mut self, from: usize, to: usize, text: &str) {
        self.act(|core, out| unsafe { rubric_replace(core, from as u32, to as u32, text.as_ptr(), text.len(), out, 5) });
    }

    /// The path that a plugin is asked where the cursor is.
    pub fn question(&self, plugin: &Manifest) -> Option<String> {
        path_of(|out, room| unsafe { rubric_question(self.core, plugin.0.as_ptr(), plugin.0.len(), out, room) })
    }

    /// The path that the plugin is asked for the card of the link that a byte touches.
    pub fn card_path(&self, plugin: &Manifest, byte: usize) -> Option<String> {
        path_of(|out, room| unsafe { rubric_card(self.core, byte as u32, plugin.0.as_ptr(), plugin.0.len(), out, room) })
    }

    /// How many options of an answer are shown, from the title, the text and what is written of each one. Nothing if any of them is wrong.
    pub fn shown_of<'a>(texts: impl IntoIterator<Item = &'a String>) -> Option<usize> {
        let fields = fields_of(texts);
        (unsafe { rubric_options(fields.as_ptr(), fields.len()) } as usize).checked_sub(1)
    }

    /// Writes what was chosen where its question is.
    pub fn choose(&mut self, plugin: &Manifest, chosen: &str) {
        self.act(|core, out| unsafe { rubric_choose(core, plugin.0.as_ptr(), plugin.0.len(), chosen.as_ptr(), chosen.len(), out, 5) });
    }

    /// Keeps the place of the cursor for what `settle` writes later, and answers its number. It is lost if the note is opened again.
    pub fn wait(&mut self) -> u64 {
        self.opened << 32 | u64::from(unsafe { rubric_wait(self.core) })
    }

    /// Writes in a place that waited, and the cursor stays in its words.
    pub fn settle(&mut self, number: u64, text: &str) {
        if number >> 32 == self.opened {
            self.act(|core, out| unsafe { rubric_settle(core, number as u32, text.as_ptr(), text.len(), out, 5) });
        }
    }

    pub fn select(&mut self, anchor: usize, head: usize) {
        self.act(|core, out| unsafe { rubric_select(core, anchor as u32, head as u32, out, 5) });
    }

    pub fn move_by(&mut self, unit: Unit, forward: bool, extend: bool) {
        self.act(|core, out| unsafe { rubric_move(core, unit as u32, forward, extend, out, 5) });
    }

    pub fn erase(&mut self, unit: Unit, forward: bool) {
        self.act(|core, out| unsafe { rubric_erase(core, unit as u32, forward, out, 5) });
    }

    /// As `insert`, but in a table what is written stays in the cell of the cursor.
    pub(crate) fn insert_in_cell(&mut self, text: &str) {
        // A table that is taken whole has no cell where the words could stay.
        if self.take_tables() {
            return self.insert(text);
        }
        self.act(|core, out| unsafe { rubric_insert_in_cell(core, text.as_ptr(), text.len(), out, 5) });
    }

    /// As `erase`, but in a table only words go away.
    pub(crate) fn erase_in_cell(&mut self, unit: Unit, forward: bool) {
        // The selection that is undone to is the one that was there.
        if let Some(taken) = self.taken() {
            return self.replace(taken.start, taken.end, "");
        }
        self.act(|core, out| unsafe { rubric_erase_in_cell(core, unit as u32, forward, out, 5) });
    }

    /// As `move_by`, but in a table it goes from one cell to the next one.
    pub(crate) fn move_in_table(&mut self, unit: Unit, forward: bool, extend: bool) {
        self.act(|core, out| unsafe { rubric_move_in_table(core, unit as u32, forward, extend, out, 5) });
    }

    /// Goes to another cell, or changes the rows or the columns. It is false if the cursor is not in a table.
    pub(crate) fn in_table(&mut self, what: InTable) -> bool {
        self.act(|core, out| unsafe { rubric_in_table(core, what as u32, out, 5) })
    }

    /// Goes to a cell of a row, and writes it if the row has not so many.
    pub(crate) fn to_cell(&mut self, line: usize, column: usize) {
        let at = self.byte_of(line, 0) as u32;
        self.act(|core, out| unsafe { rubric_to_cell(core, at, column as u32, out, 5) });
    }

    /// Puts the columns of the table of the cursor in line, as a part of the last edit.
    pub(crate) fn align(&mut self) {
        self.act(|core, out| unsafe { rubric_align(core, out, 5) });
    }

    pub fn undo(&mut self) {
        self.act(|core, out| unsafe { rubric_undo(core, out, 5) });
    }

    pub fn redo(&mut self) {
        self.act(|core, out| unsafe { rubric_redo(core, out, 5) });
    }

    /// Does what a key does beside what a plugin starts and ends. It answers whether it did something.
    pub fn pair(&mut self, plugin: &Manifest, key: u32) -> bool {
        self.act(|core, out| unsafe { rubric_pair(core, key, plugin.0.as_ptr(), plugin.0.len(), out, 5) })
    }

    /// Answers whether it was done.
    fn act(&mut self, call: impl FnOnce(u64, *mut u32) -> u32) -> bool {
        let mut out = [0_u32; 5];
        let code = call(self.core, out.as_mut_ptr());
        let [at, removed, added, anchor, head] = out.map(|place| place as usize);
        let is_lost = code == LOST || code == DONE && !self.copy(at, removed, added);
        if is_lost {
            eprintln!("the core lost the note, so it opens again");
            unsafe { rubric_close(self.core) };
            self.core = open(&self.text());
            self.opened += 1;
            unsafe { rubric_select(self.core, self.anchor as u32, self.head as u32, out.as_mut_ptr(), 5) };
        } else if code == DONE {
            (self.anchor, self.head) = (anchor, head);
        }
        !is_lost && code == DONE
    }

    /// Changes the lines that the core changed. It is false if the core lost the note.
    fn copy(&mut self, at: usize, removed: usize, added: usize) -> bool {
        if removed == 0 && added == 0 {
            return true;
        }
        let Some(bytes) = read(self.core, at, added) else { return false };
        let (first, from) = self.place_of(at);
        let (last, to) = self.place_of(at + removed);
        let mut lines = self.lines_of(&bytes);
        lines[0].id = self.lines[first].id;
        lines[0].text.insert_str(0, &self.lines[first].text[..from]);
        let end = lines.last_mut().expect("a text has a line");
        end.text += &self.lines[last].text[to..];
        end.end = self.lines[last].end;
        self.lines.splice(first..=last, lines);
        self.changes += 1;
        true
    }

    fn lines_of(&mut self, bytes: &[u8]) -> Vec<Line> {
        let first = self.next_id;
        let lines = bytes.split_inclusive(|byte| end_of(*byte).is_some());
        let mut lines: Vec<Line> = lines
            .zip(first..)
            .map(|(line, id)| {
                let end = line.last().and_then(|byte| end_of(*byte));
                Line { id, text: String::from_utf8_lossy(&line[..line.len() - usize::from(end.is_some())]).into(), end: end.unwrap_or("") }
            })
            .collect();
        if lines.last().is_none_or(|line| !line.end.is_empty()) {
            lines.push(Line { id: first + lines.len() as u64, text: String::new(), end: "" });
        }
        self.next_id += lines.len() as u64;
        lines
    }
}

impl Drop for Note {
    fn drop(&mut self) {
        unsafe { rubric_close(self.core) };
    }
}

/// The names of the styles, from the lowest bit on.
pub fn styles() -> Vec<String> {
    let mut names = vec![0; unsafe { rubric_styles(std::ptr::null_mut(), 0) } as usize];
    unsafe { rubric_styles(names.as_mut_ptr(), names.len()) };
    String::from_utf8_lossy(&names).split(' ').map(str::to_string).collect()
}

fn open(text: &str) -> u64 {
    let core = unsafe { rubric_open(text.as_ptr(), text.len()) };
    assert!(core != 0, "the core cannot open a note");
    core
}

/// The line break that the core writes in one byte.
fn end_of(byte: u8) -> Option<&'static str> {
    match byte {
        b'\n' => Some("\n"),
        b'\r' => Some("\r"),
        0xff => Some("\r\n"),
        _ => None,
    }
}

fn read(core: u64, from: usize, size: usize) -> Option<Vec<u8>> {
    let mut bytes = vec![0; size];
    let code = unsafe { rubric_read(core, from as u32, bytes.as_mut_ptr(), size) };
    (code == DONE).then_some(bytes)
}

/// Asks for numbers until they fit.
fn numbers_of(ask: impl Fn(*mut u32, usize) -> u32) -> Vec<u32> {
    let mut numbers = vec![0; 64];
    loop {
        let size = ask(numbers.as_mut_ptr(), numbers.len()) as usize;
        let fits = size <= numbers.len();
        numbers.resize(size, 0);
        if fits {
            return numbers;
        }
    }
}

/// Asks for a path until it fits.
fn path_of(ask: impl Fn(*mut u8, usize) -> u32) -> Option<String> {
    let mut path = vec![0; 1000];
    loop {
        let size = ask(path.as_mut_ptr(), path.len()) as usize;
        let fits = size <= path.len();
        path.resize(size, 0);
        if fits {
            return String::from_utf8(path).ok().filter(|path| !path.is_empty());
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn what_is_left_after_any_edit_has_the_same_lines_when_it_is_opened_again() {
        let mut note = Note::new("a\r\rb\n");
        note.replace(3, 4, "");
        assert_eq!(note.text(), "a\r\r\r\n");
        let mut seed = 7_usize;
        let mut next = |limit: usize| {
            seed = seed * 48271 % 2147483647;
            seed % limit
        };
        let all = ["a", "\r", "\n", "\r\n", "", "\r\r", "\n\n"];
        let texts = |note: &Note| note.lines.iter().map(|line| line.text.clone()).collect::<Vec<_>>();
        for _ in 0..3000 {
            let size = note.byte_of(note.lines.len(), 0) - 1;
            let from = next(size + 1);
            let to = size.min(from + next(4));
            note.replace(from, to, if size > 40 { "" } else { all[next(all.len())] });
            assert_eq!(texts(&Note::new(&note.text())), texts(&note), "{:?}", note.text());
        }
    }

    #[test]
    fn a_core_that_breaks_loses_the_edit_that_broke_it_and_nothing_else() {
        let mut note = Note::new("one\r\ntwo");
        note.select(5, 6);
        note.act(|core, out| unsafe { rubric_insert(core, std::ptr::null(), 5, out, 5) });
        assert_eq!((note.text().as_str(), note.anchor, note.head), ("one\r\ntwo", 5, 6));
        note.insert("ñ");
        assert_eq!((note.text().as_str(), note.anchor, note.head), ("one\r\ntño", 7, 7));
        assert_eq!(read(note.core, 4, 4).as_deref(), Some("tño".as_bytes()));
        unsafe { rubric_close(note.core) };
        note.insert("x");
        assert_eq!(note.text(), "one\r\ntño");
        note.insert("y");
        assert_eq!(note.text(), "one\r\ntñyo");
    }
}
