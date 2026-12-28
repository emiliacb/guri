// Rubric da27899, MIT (LICENSE). Made by build.js
//! What changed between two texts of a note, over how both look. The app says which lines and words are other ones, and nothing can be written here.
use std::cell::{Cell, RefCell};
use std::collections::{HashMap, HashSet};
use std::ops::Range;
use std::rc::Rc;

use rune::rune_json::{Value, parse_owned};
use rune::text::TextHighlight;
use rune::{Align, Cursor, El, InlineAlign, InlineBox, Key, KeyEvent, Mods, ScrollPos, ScrollSource, TextDecoration, TextStyle, Tx};

use crate::field::{ABOVE, Columns, Field, Piece, Places, SIDE, draw_sign, font, words};
use crate::style::{Colors, Style, Styler, Theme};

#[derive(Clone, Copy, PartialEq, Eq)]
enum Is {
    Same,
    Folded,
    Added,
    Removed,
}

impl Is {
    fn is_change(self) -> bool {
        matches!(self, Self::Added | Self::Removed)
    }
}

/// Some lines that follow each other, and the bytes of the words that changed in each one of them.
struct Part {
    is: Is,
    count: usize,
    words: Vec<Vec<Range<usize>>>,
}

pub struct Changes {
    pub theme: Theme,
    /// The part that is marked: a folded one, or the first one of a change.
    pub chosen: Option<usize>,
    /// The folded parts whose lines are seen.
    pub opened: HashSet<usize>,
    key: String,
    before: Field,
    after: Field,
    parts: Vec<Part>,
    width: Rc<Cell<f32>>,
    /// How far each table is scrolled, by its first line.
    slid: Rc<RefCell<HashMap<usize, f32>>>,
}

/// A line that is seen.
struct Line<'a> {
    field: &'a Field,
    index: usize,
    is: Is,
    part: usize,
    words: &'a [Range<usize>],
    whole: Style,
    /// The rule of a table goes with its header, so it is only seen if it alone changed.
    is_away: bool,
}

impl Line<'_> {
    fn is_cells(&self) -> bool {
        self.whole.is_row && !self.whole.is_rule
    }
}

impl Changes {
    /// `what` is what `createChanges` takes in a page, as JSON: `before`, `after` and `parts`, where the words are as JavaScript counts. `key` is the name of its element, and in it the lines of each part are in `part` and its number.
    pub fn new(key: &str, what: &str, styler: Styler) -> Result<Self, String> {
        let what = parse_owned(what).map_err(|error| error.to_string())?;
        let field = |name: &str| what.get(name).and_then(Value::as_str).map(|text| Field::new("changes", text, styler)).ok_or(format!("the changes have no {name}"));
        let (before, after) = (field("before")?, field("after")?);
        let (mut old, mut new) = (0, 0);
        let mut parts = Vec::new();
        for part in what.get("parts").and_then(Value::as_array).ok_or("the changes have no parts")? {
            let is = match part.get("is").and_then(Value::as_str) {
                Some("same") => Is::Same,
                Some("folded") => Is::Folded,
                Some("added") => Is::Added,
                Some("removed") => Is::Removed,
                _ => return Err("a part of the changes says no known thing".into()),
            };
            let count = part.get("count").and_then(Value::as_u64).ok_or("a part of the changes has no count")? as usize;
            let (its, first) = if is == Is::Removed { (&before, old) } else { (&after, new) };
            let texts = its.note.lines.iter().skip(first).take(count);
            let of_lines = part.get("words").and_then(Value::as_array).into_iter().flatten();
            let words = texts.zip(of_lines).map(|(line, words)| words.as_array().into_iter().flatten().filter_map(|range| {
                let [from, to] = range.as_array()? else { return None };
                Some(byte_in(&line.text, from.as_u64()?)..byte_in(&line.text, to.as_u64()?))
            }).collect()).collect();
            old += if is == Is::Added { 0 } else { count };
            new += if is == Is::Removed { 0 } else { count };
            parts.push(Part { is, count, words });
        }
        if (old, new) != (count_of(&before), count_of(&after)) {
            return Err("the parts of the changes are not the lines of their texts".into());
        }
        Ok(Self { theme: Theme::default(), chosen: None, opened: HashSet::new(), key: key.into(), before, after, parts, width: Rc::default(), slid: Rc::default() })
    }

    pub fn set_theme(&mut self, theme: Theme) {
        (self.theme, self.before.theme, self.after.theme) = (theme, theme, theme);
    }

    /// Marks the change after the one that is marked, or with -1 the one before, and answers its part. It goes around at the two ends.
    pub fn go(&mut self, step: i32) -> Option<usize> {
        let is_change = |at: usize| self.parts[at].is.is_change();
        let mut starts = (0..self.parts.len()).filter(|&at| is_change(at) && (at == 0 || !is_change(at - 1)));
        let first = starts.clone().next();
        self.chosen = if step > 0 {
            starts.find(|start| self.chosen.is_none_or(|chosen| *start > chosen)).or(first)
        } else {
            let last = starts.clone().next_back();
            starts.take_while(|start| self.chosen.is_none_or(|chosen| *start < chosen)).last().or(last)
        };
        self.chosen
    }

    /// The name of the element of a part, to scroll to it.
    pub fn key_of(&self, part: usize) -> String {
        format!("{}/part {part}", self.key)
    }

    fn is_chosen(&self, part: usize) -> bool {
        self.chosen.is_some_and(|chosen| chosen == part || chosen < part && self.parts[chosen..=part].iter().all(|part| part.is.is_change()))
    }

    /// What is seen. `on_open` gets the number of a folded part that was pressed, which the app puts in `opened`.
    pub fn view<S: 'static>(&self, is_dark: bool, on_open: impl Fn(&mut S, usize, &mut Tx) + Clone + 'static) -> El {
        let mut colors = if is_dark { self.theme.dark } else { self.theme.light };
        colors.quiet = colors.text.alpha(0.72); // the one of the note is hard to read over the color of a change
        let places = Places::none(is_dark);
        let lines = self.lines(&colors);
        let gutter = self.theme.size * 1.75;
        let mut children: Vec<Vec<El>> = self.parts.iter().map(|_| Vec::new()).collect();
        let mut at = 0;
        while at < lines.len() {
            let is_folded = |part: usize| self.parts[part].is == Is::Folded && !self.opened.contains(&part);
            let table = (at..lines.len()).take_while(|&i| (lines[i].is_cells() || lines[i].is_away) && (i == at || !(lines[i - 1].part + 1..lines[i].part).any(is_folded))).count();
            if table == 0 {
                let is_code = |at: Option<usize>| at.and_then(|at| lines.get(at)).is_some_and(|line| line.whole.fill.is_some());
                let (above, below) = (is_code(at.checked_sub(1)), is_code(Some(at + 1)));
                children[lines[at].part].push(self.beside(&lines[at], self.line(&lines[at], above, below, &places, &colors), &colors));
                at += 1;
                continue;
            }
            let rows = &lines[at..at + table];
            let mut columns = Columns::default();
            for row in rows.iter().filter(|row| !row.is_away) {
                columns.add(row.field, row.index, &row.whole, &places, &colors);
            }
            columns.fit(self.width.get() - gutter, self.theme.size);
            let keys: Rc<Vec<String>> = Rc::new(rows.iter().enumerate().filter(|(_, row)| !row.is_away).map(|(i, row)| format!("{}/line {}/cells", self.key_of(row.part), at + i)).collect());
            for (i, row) in rows.iter().enumerate().filter(|(_, row)| !row.is_away) {
                let drawn = self.row::<S>(row, i == 0, (at, at + i), &keys, &columns, &places, &colors);
                children[row.part].push(self.beside(row, drawn, &colors));
            }
            at += table;
        }
        let parts = self.parts.iter().zip(children).enumerate().map(|(at, (part, children))| {
            let place = rune::col().key(format!("part {at}")).w_full();
            if part.is == Is::Folded && !self.opened.contains(&at) { place.child(self.fold(at, part.count, gutter, on_open.clone(), &colors)) } else { place.children(children) }
        });
        let width = self.width.clone();
        rune::col().key(self.key.clone()).w_full().selection_group(true).on_layout(move |_: &mut S, [_, _, room, _]| width.set(room)).children(parts)
    }

    fn lines(&self, colors: &Colors) -> Vec<Line<'_>> {
        let (mut old, mut new) = (0, 0);
        let mut lines: Vec<Line> = Vec::new();
        for (at, part) in self.parts.iter().enumerate() {
            let (field, first) = if part.is == Is::Removed { (&self.before, old) } else { (&self.after, new) };
            old += if part.is == Is::Added { 0 } else { part.count };
            new += if part.is == Is::Removed { 0 } else { part.count };
            if part.is == Is::Folded && !self.opened.contains(&at) {
                continue;
            }
            for index in first..first + part.count {
                let whole = field.style_of(&field.note.look(index, None), colors);
                let is_rule = whole.is_row && whole.is_rule;
                let has_header = || lines.iter().rev().any(|line| std::ptr::eq(line.field, field) && line.index + 1 == index && line.is == part.is);
                lines.push(Line { field, index, is: part.is, part: at, words: part.words.get(index - first).map_or(&[], Vec::as_slice), whole, is_away: is_rule && (!part.is.is_change() || has_header()) });
            }
        }
        lines
    }

    fn fold<S: 'static>(&self, part: usize, count: usize, gutter: f32, on_open: impl Fn(&mut S, usize, &mut Tx) + Clone + 'static, colors: &Colors) -> El {
        let theme = &self.theme;
        let size = theme.size * 0.88;
        let says = format!("{count} {} with no changes", if count == 1 { "line" } else { "lines" });
        let line = if self.is_chosen(part) { (2.0, colors.accent) } else { (1.0, colors.line) };
        let words = rune::text(says.clone()).font(TextStyle::new(size, 400.0).family(theme.font).lh((size * theme.height).round())).color(colors.text);
        let on_key = on_open.clone();
        let button = rune::row().w_full().px(theme.size * 0.8).py(theme.size * 0.3).fill(colors.fill).border(line.0, line.1).radius(6.0).hover_border(colors.quiet).cursor(Cursor::Pointer).focusable(true).preserve_focus_on_press(true).label(says).tab_always(true).on_key(move |state: &mut S, event: &KeyEvent, tx: &mut Tx| {
            let is_enter = event.key == Key::Enter && event.mods == Mods::NONE;
            if is_enter {
                on_key(state, part, tx);
            }
            is_enter
        }).on_press(move |state: &mut S, tx: &mut Tx| on_open(state, part, tx)).child(words);
        rune::row().w_full().pl(gutter).py(theme.size * 0.4).child(button)
    }

    /// A line with its sign at the left.
    fn beside(&self, line: &Line, drawn: El, colors: &Colors) -> El {
        let size = self.theme.size;
        let place = rune::row().w_full();
        let words = rune::col().grow(1.0).min_w(0.0).child(drawn);
        if !line.is.is_change() {
            return place.pl(size * 1.75).child(words);
        }
        let (says, ink) = if line.is == Is::Added { ("+", colors.added) } else { ("−", colors.removed) };
        let sign = rune::col().w(size * 1.25).items_center().radius(3.0);
        let (sign, ink) = if self.is_chosen(line.part) { (sign.fill(ink), colors.back) } else { (sign, ink) };
        let above = if line.is_cells() { size * ABOVE } else { 0.0 };
        let font = TextStyle::new(size * line.whole.size, 600.0).family(self.theme.font).lh(size * line.whole.size * self.theme.height);
        place.child(sign.pt(above).child(rune::text(says).font(font).color(ink).align(Align::Center))).child(rune::el().w(size * 0.5)).child(words)
    }

    fn line(&self, line: &Line, is_code_above: bool, is_code_below: bool, places: &Places, colors: &Colors) -> El {
        let (field, size) = (line.field, self.theme.size);
        let pieces = line.shown(field.pieces(line.index, field.note.look(line.index, None), (usize::MAX, 0)));
        let is_blank = !pieces.is_empty() && pieces.iter().all(|(piece, _)| piece.hides);
        let mut drawn = self.words(line, &pieces, "words".into(), places, colors).w_full();
        if let Some(fill) = line.whole.fill {
            let (top, bottom) = (if is_code_above { 0.0 } else { 6.0 }, if is_code_below { 0.0 } else { 6.0 });
            drawn = rune::col().w_full().fill(fill).corners([top, top, bottom, bottom]).child(drawn.fill_of(line, colors).px(size * 0.8));
        } else {
            drawn = drawn.fill_of(line, colors);
        }
        if line.whole.has_bar {
            drawn = drawn.border_sides([0.0, 0.0, 0.0, 3.0], colors.line).px(size * 0.8 + 3.0);
        }
        if line.whole.is_rule && is_blank {
            let across = rune::el().h(1.0).fill(colors.line).pin(Some(0.0), Some((size * self.theme.height).round() / 2.0), Some(0.0), None);
            return rune::col().w_full().child(drawn).child(across);
        }
        drawn
    }

    /// The words of a line or of a cell, with the ones that changed marked.
    fn words(&self, line: &Line, pieces: &[(Piece, bool)], key: String, places: &Places, colors: &Colors) -> El {
        let its = line.ink(colors);
        let all: Vec<Piece> = pieces.iter().map(|(piece, _)| *piece).collect();
        let theme = Theme { light: *colors, dark: *colors, ..self.theme };
        let mut words = words(line.field, &all, &line.whole, line.index, places, colors);
        let signs = std::mem::take(&mut words.signs);
        if line.is == Is::Removed && !words.text.is_empty() {
            words.decorations.push(TextDecoration::strikethrough(0..words.text.len()).color(its.alpha(0.65)).thickness(1.0));
        }
        let mut from = 0;
        for (piece, is_changed) in pieces.iter().filter(|(piece, _)| piece.is_drawn) {
            let range = from..from + piece.text.len();
            from = range.end;
            if !is_changed || piece.hides || range.is_empty() {
                continue;
            }
            for span in words.spans.iter_mut().filter(|span| span.start as usize >= range.start && span.end as usize <= range.end) {
                span.color = Some(line.whole.color.unwrap_or(colors.text));
                span.bg = None;
            }
            words.highlights.push(TextHighlight::new(range.clone(), its.alpha(0.22)).radius(3.0));
            words.decorations.push(if line.is == Is::Removed { TextDecoration::strikethrough(range).color(its).thickness(2.0) } else { TextDecoration::underline(range).color(its).thickness(1.5) });
        }
        let mut drawn = words.draw(key, &line.whole, &theme, colors).selectable(true);
        for (at, sign) in signs {
            let (width, sign) = draw_sign(sign, theme.size, colors);
            let is_changed = pieces.iter().any(|(piece, is_changed)| *is_changed && piece.hides);
            let sign = if is_changed { sign.fill(its.alpha(0.22)).radius(3.0) } else { sign };
            drawn = drawn.inline(at, InlineBox::new(width, theme.size).align(InlineAlign::TextCenter), sign);
        }
        drawn
    }

    /// A row of a table. The ones of the two texts have the same columns, and if they do not fit they scroll together.
    #[expect(clippy::too_many_arguments)]
    fn row<S: 'static>(&self, line: &Line, is_first: bool, (table, at): (usize, usize), keys: &Rc<Vec<String>>, columns: &Columns, places: &Places, colors: &Colors) -> El {
        let (field, size) = (line.field, self.theme.size);
        let cells = field.cells(line.index);
        let around = size * SIDE * 2.0 + 2.0; // with room for the borders, so that the words do not fold
        let boxes = columns.whole.iter().zip(&columns.least).enumerate().map(|(column, (&whole, &least))| {
            let inside = match cells.get(column) {
                Some(cell) => self.words(line, &line.shown(field.cell_pieces(line.index, cell, (usize::MAX, 0))), format!("cell {column}"), places, colors),
                None => rune::text("").font(font(&line.whole, &self.theme)),
            };
            let (top, left) = (if is_first { 1.0 } else { 0.0 }, if column == 0 { 1.0 } else { 0.0 });
            let cell = rune::col().w(around + if columns.is_wide { least } else { whole }).px(size * SIDE).py(size * ABOVE).border_sides([top, 1.0, 1.0, left], colors.line).child(inside.w_full());
            let cell = if is_first && !line.is.is_change() { cell.fill(colors.fill) } else { cell.fill_of(line, colors) };
            if columns.is_wide { cell } else { cell.min_w(around + least).shrink() }
        });
        let place = rune::row().key(format!("line {at}")).w_full();
        if !columns.is_wide {
            return place.children(boxes);
        }
        let (keys, slid, its) = (keys.clone(), self.slid.clone(), format!("{}/line {at}/cells", self.key_of(line.part)));
        let cells = rune::row().key("cells").w_full().min_w(0.0).scroll_x().scroll_margin(size * SIDE + 2.0).on_scroll_offset_state(move |_: &mut S, to: ScrollPos, tx| {
            let left = slid.borrow().get(&table).copied().unwrap_or(0.0);
            if (to.offset[0] - left).abs() < 0.5 {
                return;
            }
            // One that is new goes where the others are.
            if to.source == ScrollSource::None {
                return tx.scroll_to_instant(its.clone(), left.min(to.max[0]), 0.0);
            }
            slid.borrow_mut().insert(table, to.offset[0]);
            for key in keys.iter().filter(|key| **key != its) {
                tx.scroll_to_instant(key.clone(), to.offset[0], 0.0);
            }
        });
        place.child(cells.children(boxes))
    }
}

impl Line<'_> {
    fn ink(&self, colors: &Colors) -> rune::Color {
        if self.is == Is::Removed { colors.removed } else { colors.added }
    }

    /// The pieces cut where the words that changed start and end, and whether each one changed. Marks that changed are seen, or nothing would say what did.
    fn shown<'a>(&self, pieces: Vec<Piece<'a>>) -> Vec<(Piece<'a>, bool)> {
        let done = self.field.bit("done");
        let mut all = Vec::new();
        for mut piece in pieces {
            let end = piece.from + piece.size;
            if self.field.sign_of(&piece).is_some() {
                // The box of a task is drawn whole.
                all.push((piece, self.words.iter().any(|word| word.start < end && piece.from < word.end)));
                continue;
            }
            piece.style &= !done; // what is struck here is what was removed
            let mut edges = vec![piece.from, end];
            edges.extend(self.words.iter().flat_map(|word| [word.start, word.end]).filter(|edge| *edge > piece.from && *edge < end));
            edges.sort_unstable();
            for edge in edges.windows(2) {
                let text = &piece.text[edge[0] - piece.from..edge[1] - piece.from];
                all.push((Piece { text, from: edge[0], size: text.len(), ..piece }, self.words.iter().any(|word| word.start <= edge[0] && edge[0] < word.end)));
            }
        }
        let is_sign = |piece: &Piece| self.field.sign_of(piece).is_some();
        let is_only_marks = self.is.is_change() && !self.whole.is_rule && !all.is_empty() && all.iter().all(|(piece, _)| piece.hides && !is_sign(piece));
        if is_only_marks || self.whole.is_row && self.whole.is_rule || all.iter().any(|(piece, is_changed)| *is_changed && piece.hides && !is_sign(piece)) {
            for (piece, _) in all.iter_mut().filter(|(piece, _)| !is_sign(piece)) {
                (piece.hides, piece.is_drawn) = (false, true);
            }
        }
        all
    }
}

trait Tinted {
    fn fill_of(self, line: &Line, colors: &Colors) -> El;
}

impl Tinted for El {
    /// The color of a line that came or went away, light enough to read over it.
    fn fill_of(self, line: &Line, colors: &Colors) -> El {
        if line.is.is_change() { self.fill(line.ink(colors).alpha(0.07)) } else { self }
    }
}

/// An empty text has no lines, so that writing the first one removes nothing.
fn count_of(field: &Field) -> usize {
    let lines = &field.note.lines;
    if lines.len() == 1 && lines[0].text.is_empty() { 0 } else { lines.len() }
}

/// The byte of a place that is as JavaScript counts. One inside of a letter is after it.
fn byte_in(text: &str, at: u64) -> usize {
    let mut left = at as usize;
    text.char_indices().find(|(_, letter)| {
        let is_here = left == 0;
        left = left.saturating_sub(letter.len_utf16());
        is_here
    }).map_or(text.len(), |(byte, _)| byte)
}
