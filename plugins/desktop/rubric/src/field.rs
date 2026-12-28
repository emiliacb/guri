// Rubric 5309372, MIT (LICENSE). Made by build.js
//! The field where a note is written. Rune draws and gives the keys, and the core has the text.
use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use std::ops::Range;
use std::rc::Rc;

use rune::text::TextHighlight;
use rune::{Cursor, Cx, Drag, El, GrowthSpec, Ime, InlineAlign, InlineBox, Key, KeyEvent, Mods, Phase, ScrollPos, ScrollSource, ScrollSpec, Span, SurfaceFit, TextDecoration, TextHelp, TextHit, TextStyle, Tx};

use crate::cards::{self, Below, Cards};
use crate::code::{self, Copies};
use crate::given::{self, Given};
use crate::grid::{cell_at, go_to_row};
use crate::note::{ERASES, InTable, Link, Look, Note, Slot, Unit, styles};
use crate::options::{self, Options};
use crate::peek::{self, Peek};
use crate::style::{Colors, Sign, Style, Styler, Theme};
use crate::tools::{self, Over, Tools};

/// Answers what is drawn for an address.
pub type Pictures = Box<dyn Fn(&str) -> Option<Picture>>;

pub struct Field {
    pub note: Note,
    /// The marks are always seen.
    pub shows_marks: bool,
    pub theme: Theme,
    /// The key of the element of the app that scrolls, if the field is as high as its text. Without it the field fills its place, and scrolls.
    pub scroller: Option<String>,
    /// The height where the field stops growing, in points. It is as high as its text up to there, and then it scrolls.
    pub limit: Option<f32>,
    /// What is seen while there is no text.
    pub hint: String,
    /// Whether a press on a link opens it. If not, it puts the cursor there.
    pub opens_links: bool,
    /// The cursor is not drawn, as when the keys that are pressed do something else.
    pub hides_cursor: Cell<bool>,
    /// The addresses of the links that lead to nothing, each with what is said of it under the mouse.
    pub missing: HashMap<String, String>,
    /// What is drawn for the address of a picture. It is seen as a link if there is none, or if it could not be read.
    pub picture: Pictures,
    pub(crate) options: Options,
    pub(crate) cards: Cards,
    pub(crate) peek: Peek,
    pub(crate) copies: Copies,
    /// The name of its element.
    pub(crate) key: &'static str,
    /// The names of the styles that the core gives, and what draws each one.
    styles: Vec<String>,
    styler: Styler,
    /// What is being composed, which is not yet in the text.
    composed: String,
    pub(crate) tools: Tools,
    /// The first line of the table that was scrolled last, and how far.
    slid: (usize, f32),
    pub(crate) is_focused: bool,
    /// The selection whose marks were seen when the mouse was pressed. They stay until it is left, so that what is under it does not move.
    held: Option<Option<(usize, usize)>>,
    /// The byte where the mouse was pressed.
    pressed: usize,
    /// The link that the mouse is pressing, and the byte that the first of two questions to Rune found.
    link: Option<Link>,
    before: Option<usize>,
    /// Where the first line is in the window, and how much room the lines have.
    top: f32,
    pub(crate) width: f32,
    /// Where the cursor was drawn, in the window.
    pub(crate) cursor: [f32; 4],
    /// Where the byte was drawn where what is selected starts, if the cursor is not there.
    start: (usize, [f32; 4]),
    /// The side where the up and down keys go, while no other key is pressed.
    pub(crate) column: Option<f32>,
}

/// Its place is kept by its size, in points. Without one it is the one of the image, or a place of 16 by 9 until that is known.
pub struct Picture {
    pub image: rune::Image,
    pub size: Option<[f32; 2]>,
}

/// What is seen for a picture of a line, and the bytes of the line where it is written.
pub(crate) struct Shown {
    from: usize,
    to: usize,
    pub(crate) what: What,
    /// Its words hide, as the marks do.
    is_away: bool,
}

/// A picture that the program has not is what a plugin says of it: another picture, or a card.
pub(crate) enum What {
    Picture(Picture),
    Card(Below),
}

/// How a handler finds the field in what the app has.
pub trait HasField: 'static {
    fn field(&self) -> &Field;
    fn field_mut(&mut self) -> &mut Field;
    /// The text of the field is another one now.
    fn text_changed(&mut self, _tx: &mut Tx) {}
    /// The keys go to the field now, or no more.
    fn focus_changed(&mut self, _is_focused: bool, _tx: &mut Tx) {}
    /// Enter was pressed. Answers whether the app took it, as to send. If not, it breaks the line.
    fn enter_pressed(&mut self, _tx: &mut Tx) -> bool {
        false
    }
    /// A link was pressed: its address, or the words between "[[" and "]]".
    fn link_pressed(&mut self, _link: &str, _tx: &mut Tx) {}
    /// Whether pictures that are pasted or dropped are for the app.
    fn takes_pictures(&self) -> bool {
        false
    }
    /// Pictures were pasted or dropped. The app says what is written for them, as "![](photo.png)", with `given::write_given` and the same number.
    fn pictures_given(&mut self, _number: u64, _pictures: Vec<Given>, _tx: &mut Tx) {}
    /// A plugin is asked. The app gives what it answers with `options::answered` and the same number.
    fn request(&mut self, _number: u64, _method: &str, _path: &str, _body: &str, _tx: &mut Tx) {}
    /// What the app draws for the path of a card that said `isDrawn`. Without it the card is as any other one.
    fn drawn(&self, _path: &str, _is_dark: bool) -> Option<El> {
        None
    }
}

/// Does `f`, and tells the app if the text changed.
pub(crate) fn edit<S: HasField>(state: &mut S, tx: &mut Tx, f: impl FnOnce(&mut Field, &mut Tx) -> bool) -> bool {
    let changes = state.field().note.changes;
    let done = f(state.field_mut(), tx);
    let is_changed = state.field().note.changes != changes;
    if is_changed {
        state.text_changed(tx);
    }
    if state.field().composed.is_empty() {
        options::look(state, is_changed, tx);
    }
    done
}

/// The app calls it in `App::on_ime`.
pub fn ime<S: HasField>(state: &mut S, event: &Ime, tx: &mut Tx) -> bool {
    edit(state, tx, |field, tx| field.ime(event, tx))
}

/// Writes a text where the one between two bytes was, and leaves the cursor after it.
pub fn replace<S: HasField>(state: &mut S, from: usize, to: usize, text: &str, tx: &mut Tx) {
    edit(state, tx, |field, tx| {
        field.composed.clear();
        field.lined(|field| field.note.replace(from, to, text));
        field.changed(tx);
        true
    });
}

/// Gives a style to what is selected, or takes it away if all of it has it: "bold", "italic", "strike", "code", "link", "picture", "heading-1" to "-6", "text" for no heading, "bullet", "number", "task", "quote", "fence", "table" or "rule".
/// Without a selection it is for the word or the line where the cursor is, or for what is written next. It can be undone at once.
pub fn format<S: HasField>(state: &mut S, style: &str, tx: &mut Tx) -> bool {
    state.field().composed.is_empty() && edit(state, tx, |field, tx| {
        field.lined(|field| field.note.format(style));
        field.changed(tx);
        true
    })
}

/// Another line, which goes on with a list, as Enter makes it when the app does not take it. Answers whether it did: what is composed has the key.
pub fn enter<S: HasField>(state: &mut S, tx: &mut Tx) -> bool {
    state.field().composed.is_empty() && edit(state, tx, |field, tx| {
        field.lined(Field::enter);
        field.changed(tx);
        true
    })
}

impl Field {
    pub fn new(key: &'static str, text: &str, styler: Styler) -> Self {
        Self { note: Note::new(text), shows_marks: false, theme: Theme::default(), scroller: None, limit: None, hint: String::new(), opens_links: true, hides_cursor: Cell::new(false), missing: HashMap::new(), picture: Box::new(|_| None), options: Options::default(), cards: Cards::default(), peek: Peek::default(), copies: Copies::default(), key, styles: styles(), styler, composed: String::new(), tools: Tools::default(), slid: (0, 0.0), is_focused: false, held: None, pressed: 0, link: None, before: None, top: 0.0, width: 0.0, cursor: [0.0; 4], start: (0, [0.0; 4]), column: None }
    }

    /// Another text, as when a message was sent: nothing of the one before can be undone.
    pub fn open(&mut self, text: &str, tx: &mut Tx) {
        self.note.open(text);
        self.peek.close();
        self.composed.clear();
        self.options.close();
        (self.held, self.link) = (None, None);
        self.changed(tx);
    }

    /// What the app writes in place of the text, with the cursor before a byte of it. It can be undone, but it is not told to the app.
    pub fn amend(&mut self, text: &str, head: usize, tx: &mut Tx) {
        let old = self.note.lines.iter().map(|line| line.text.as_str()).collect::<Vec<_>>().join("\n");
        if old != text {
            let from = old.char_indices().zip(text.chars()).find(|((_, one), other)| one != other).map_or(old.len().min(text.len()), |((at, _), _)| at);
            let same: usize = old[from..].chars().rev().zip(text[from..].chars().rev()).take_while(|(one, other)| one == other).map(|(one, _)| one.len_utf8()).sum();
            self.note.replace(from, old.len() - same, &text[from..text.len() - same]);
        }
        self.composed.clear();
        self.options.close();
        self.note.select(head, head);
        self.changed(tx);
    }

    /// Where what is selected starts, in the window, to show something over it. There is none while the mouse is selecting more.
    pub fn selected_at(&self) -> Option<[f32; 4]> {
        let selected = self.note.selected();
        let is_ready = self.is_focused && self.held.is_none() && self.composed.is_empty() && !selected.is_empty();
        is_ready.then(|| if self.start.0 == selected.start && self.note.head != selected.start { self.start.1 } else { self.cursor })
    }

    /// The names of the styles that all that is selected has, as `format` has them.
    pub fn now(&self) -> impl Iterator<Item = &str> {
        let now = self.note.now();
        self.styles.iter().enumerate().filter(move |(i, _)| now & 1 << i != 0).map(|(_, name)| name.as_str())
    }

    /// The app shows another field in its place, and Rune says nothing more of this one.
    pub fn leave(&mut self) {
        self.is_focused = false;
        self.peek.close();
        self.composed.clear();
        self.options.close();
        (self.held, self.link) = (None, None);
    }

    /// The text of a line as it is seen, without the marks that hide.
    pub fn seen(&self, line: usize) -> String {
        self.pieces(line, self.note.look(line, self.near()), self.note.place_of(self.note.head)).iter().filter(|piece| !piece.hides).map(|piece| piece.text).collect()
    }

    pub(crate) fn near(&self) -> Option<(usize, usize)> {
        if self.shows_marks {
            return Some((0, u32::MAX as usize));
        }
        self.held.unwrap_or(self.is_focused.then_some((self.note.anchor, self.note.head)))
    }

    /// The bit of a style in what the core gives.
    pub(crate) fn bit(&self, style: &str) -> u32 {
        self.styles.iter().position(|name| *name == style).map_or(0, |bit| 1 << bit)
    }

    pub(crate) fn style_of(&self, look: &Look, colors: &Colors) -> Style {
        let mut style = Style::default();
        self.change(look.style, colors, &mut style);
        style
    }

    /// Whether a press alone opens the link that is there.
    pub(crate) fn opens(&self, link: &Range<usize>) -> bool {
        let selected = self.note.selected();
        let is_inside = self.is_focused && selected.start <= link.end && selected.end >= link.start;
        self.opens_links && !self.shows_marks && !is_inside
    }

    fn change(&self, bits: u32, colors: &Colors, style: &mut Style) {
        for (i, name) in self.styles.iter().enumerate() {
            if bits & 1 << i != 0 {
                (self.styler)(name, colors, style);
            }
        }
    }

    fn ime(&mut self, event: &Ime, tx: &mut Tx) -> bool {
        if !self.is_focused {
            return false;
        }
        match event {
            Ime::Preedit(text, ..) => {
                // What is selected goes away when it starts, as in a page.
                if !text.is_empty() && !self.note.selected().is_empty() {
                    self.lined(|field| field.write(""));
                }
                self.composed.clone_from(text);
            }
            Ime::Commit(text) => {
                self.composed.clear();
                self.lined(|field| field.write(text));
            }
            _ => return false,
        }
        self.changed(tx);
        true
    }

    /// Does what a key does beside what a plugin starts and ends, and answers whether it did something.
    pub(crate) fn pair(&mut self, key: u32) -> bool {
        self.options.plugins.iter().any(|plugin| self.note.pair(plugin, key))
    }

    fn enter(&mut self) {
        if !self.in_table(InTable::Below) {
            self.note.enter();
        }
    }

    pub(crate) fn changed(&mut self, tx: &mut Tx) {
        self.column = None;
        self.peek.close();
        self.show(tx);
    }

    fn show(&self, tx: &mut Tx) {
        tx.scroll_into_view_in(self.scroller.as_deref().unwrap_or(self.key), self.cursor_key());
        let (line, at) = self.note.place_of(self.note.head);
        let cells = self.cells(line);
        if !cells.is_empty() {
            tx.scroll_into_view_in(self.key, format!("{}:{}/cursor", self.note.lines[line].id, cell_at(&cells, at)));
        }
        tx.instant();
    }

    /// How far a table is scrolled, by its first line.
    fn slid(&self, first: usize) -> f32 {
        if self.slid.0 == first { self.slid.1 } else { 0.0 }
    }

    /// A row of a table scrolled, and takes the others with it, or is new, and goes where they are.
    fn slide(&mut self, id: u64, at: ScrollPos, tx: &mut Tx) {
        let Some(line) = self.note.lines.iter().position(|line| line.id == id) else { return };
        let rows = self.rows_of(line);
        let left = at.offset[0];
        if (left - self.slid(rows.start)).abs() < 0.5 {
            return;
        }
        if at.source == ScrollSource::None {
            return tx.scroll_to_instant(self.cells_key(line), self.slid(rows.start).min(at.max[0]), 0.0);
        }
        for other in rows.clone().filter(|&other| other != line) {
            tx.scroll_to_instant(self.cells_key(other), left, 0.0);
        }
        self.slid = (rows.start, left);
    }

    /// The name of what scrolls in a row of a table, if it does.
    fn cells_key(&self, line: usize) -> String {
        format!("{}/lines/{}/cells", self.key, self.note.lines[line].id)
    }

    fn cursor_key(&self) -> String {
        let (line, _) = self.note.place_of(self.note.head);
        format!("{}/lines/{}/cursor", self.key, self.note.lines[line].id)
    }

    fn text_selected(&self) -> String {
        if self.shows_marks { self.note.selected_text() } else { self.note.taken_text() }
    }

    /// The byte of the note where a letter that is seen is.
    pub(crate) fn byte_of(&self, id: &str, at: usize) -> Option<usize> {
        // A cell of a table has also its column.
        let (id, column) = id.split_once(':').map_or((id, None), |(id, column)| (id, column.parse::<usize>().ok()));
        let id = id.parse::<u64>().ok()?;
        let line = self.note.lines.iter().position(|line| line.id == id)?;
        let mut left = at;
        let (pieces, mut byte) = match column {
            Some(column) => {
                let cells = self.cells(line);
                let Some(cell) = cells.get(column) else { return cells.last().map(|cell| self.note.byte_of(line, cell.to)) };
                (self.cell_pieces(line, cell, self.note.place_of(self.note.head)), cell.from)
            }
            None => (self.pieces(line, self.note.look(line, self.near()), self.note.place_of(self.note.head)), 0),
        };
        for piece in &pieces {
            if left == 0 && self.sign_of(piece).is_some() {
                return Some(self.note.byte_of(line, piece.from));
            }
            if !piece.is_drawn {
                continue;
            }
            byte = piece.from + left.min(piece.size);
            if left <= piece.text.len() {
                break;
            }
            left -= piece.text.len();
        }
        Some(self.note.byte_of(line, byte))
    }

    /// The byte, or the end of its line or of its cell on that side if only marks that hide are left there. What is selected inside of one stays as it is, so that a bold word is selected without its marks.
    pub(crate) fn past(&self, byte: usize, other: usize) -> usize {
        let (line, at) = self.note.place_of(byte);
        let (other_line, other_at) = self.note.place_of(other);
        let is_selected = byte != other;
        let cursor = self.note.place_of(self.note.head);
        let cells = self.cells(line);
        let (at, pieces, ends) = if cells.is_empty() {
            if is_selected && line == other_line {
                return byte;
            }
            (at, self.pieces(line, self.note.look(line, self.near()), cursor), 0..self.note.lines[line].text.len())
        } else {
            let column = cell_at(&cells, at);
            let cell = &cells[column];
            let at = at.clamp(cell.from, cell.to);
            if is_selected && line == other_line && cell_at(&cells, other_at) == column {
                return self.note.byte_of(line, at);
            }
            (at, self.cell_pieces(line, cell, cursor), cell.from..cell.to)
        };
        let mut seen = pieces.iter().filter(|piece| piece.size > 0 && (piece.is_drawn || self.sign_of(piece).is_some()));
        let Some(first) = seen.next() else { return self.note.byte_of(line, at) };
        let last = seen.next_back().unwrap_or(first);
        let at = if at <= first.from { ends.start } else if at >= last.from + last.size { ends.end } else { at };
        self.note.byte_of(line, at)
    }

    /// What is drawn in the place of a part that hides.
    pub(crate) fn sign_of(&self, piece: &Piece) -> Option<Sign> {
        let mut style = Style::default();
        self.change(piece.style, &Colors::new(false), &mut style);
        style.sign.filter(|_| piece.hides)
    }

    /// Whether a picture is written in the line, also if there is none to draw.
    pub(crate) fn has_picture(&self, line: usize) -> bool {
        self.note.look(line, None).parts.iter().any(|part| {
            let mut style = Style::default();
            self.change(part.style, &Colors::new(false), &mut style);
            style.is_picture
        })
    }

    /// In a table they are seen as links.
    pub(crate) fn shown(&self, line: usize, look: &Look) -> Vec<Shown> {
        let is = |bits: u32, has: fn(&Style) -> bool| {
            let mut style = Style::default();
            self.change(bits, &Colors::new(false), &mut style);
            has(&style)
        };
        let mut all = Vec::new();
        if look.parts.iter().all(|part| !is(part.style, |style| style.is_picture)) || is(look.style, |style| style.is_row) {
            return all;
        }
        let mark = self.bit("mark");
        let start = self.note.byte_of(line, 0);
        let mut next = 0;
        for part in look.parts.iter().filter(|part| is(part.style, |style| style.is_picture)) {
            next = next.max(part.text.start);
            // Two that follow each other can share a part.
            while next < part.text.end {
                let Some(link) = self.note.link_at(start + next + 1).filter(|link| link.range.end > start + next) else { break };
                next = link.range.end - start;
                let from = link.range.start - start;
                let is_away = !self.near().is_some_and(|(anchor, head)| anchor.min(head) <= link.range.end && anchor.max(head) >= link.range.start);
                let can_be_drawn = |picture: &Picture| picture.image.error().is_none();
                let what = (self.picture)(&link.target).filter(can_be_drawn).map(What::Picture).or_else(|| {
                    let path = self.card_path(link.range.start + 1, !is_away).filter(|_| !self.shows_marks)?;
                    if self.is_picture(&path) {
                        return self.picture_of(&path).filter(can_be_drawn).map(What::Picture);
                    }
                    let words: String = look.parts.iter().filter(|part| part.text.start >= from && part.text.end <= next && part.style & mark == 0).map(|part| &self.note.lines[line].text[part.text.clone()]).collect();
                    Some(What::Card(Below { path, words: if words.is_empty() { link.target.clone() } else { words }, target: link.target.clone() }))
                });
                if let Some(what) = what {
                    all.push(Shown { from, to: next, what, is_away });
                }
            }
        }
        all
    }

    /// It is whole in the width of the note and in the height that the theme says, and never bigger than it is.
    fn draw_picture(&self, picture: &Picture) -> ([f32; 2], El) {
        let room = [if self.width > 0.0 { self.width } else { f32::INFINITY }.min(self.theme.widest), self.theme.picture_height];
        let size = picture.size.or_else(|| picture.image.intrinsic_size()).unwrap_or([room[1] * 16.0 / 9.0, room[1]]);
        let scale = (room[0] / size[0]).min(room[1] / size[1]).min(1.0);
        let size = size.map(|side| side * scale);
        (size, rune::el().size(size[0], size[1]).pixels_fit(picture.image.pixels(), SurfaceFit::Fit))
    }

    /// What is drawn in a cell of a table. Its marks show only while the selection touches it.
    pub(crate) fn cell_pieces(&self, line: usize, cell: &Slot, cursor: (usize, usize)) -> Vec<Piece<'_>> {
        let (from, to) = (self.note.byte_of(line, cell.from), self.note.byte_of(line, cell.to));
        let near = self.near().filter(|&(anchor, head)| anchor.min(head) <= to && anchor.max(head) >= from);
        let text = &self.note.lines[line].text;
        let parts = self.note.look_in_cells(line, near).parts.into_iter();
        let mut pieces: Vec<Piece> = parts
            .filter_map(|part| {
                let (from, to) = (part.text.start.max(cell.from), part.text.end.min(cell.to));
                // The blanks after the words are of the bar that follows, and are seen where the cursor is.
                let mut bar = Style::default();
                self.change(part.style, &Colors::new(false), &mut bar);
                let (style, hides) = if bar.is_gap { (0, false) } else { (part.style, part.hides) };
                (from < to).then(|| Piece { text: &text[from..to], from, size: to - from, style, hides, is_drawn: !hides })
            })
            .collect();
        if pieces.is_empty() {
            pieces.push(Piece { text: "", from: cell.from, size: 0, style: 0, hides: false, is_drawn: true });
        }
        let is_here = cursor.0 == line && (cell.from..=cell.to).contains(&cursor.1);
        if is_here { self.compose(pieces, cursor.1) } else { pieces }
    }

    /// What a line is made of, with what is composed in its place.
    pub(crate) fn pieces(&self, line: usize, look: Look, (cursor, at): (usize, usize)) -> Vec<Piece<'_>> {
        let text = &self.note.lines[line].text;
        let pictures = self.shown(line, &look);
        let mut parts = look.parts;
        for part in &mut parts {
            part.hides |= pictures.iter().any(|shown| shown.is_away && shown.from <= part.text.start && part.text.end <= shown.to);
        }
        let is_blank = !parts.is_empty() && pictures.is_empty() && parts.iter().all(|part| part.hides);
        let pieces: Vec<Piece> = parts.into_iter().map(|part| Piece { text: &text[part.text.clone()], from: part.text.start, size: part.text.len(), style: part.style, hides: part.hides, is_drawn: !part.hides || is_blank }).collect();
        if cursor == line { self.compose(pieces, at) } else { pieces }
    }

    fn compose<'a>(&'a self, mut pieces: Vec<Piece<'a>>, at: usize) -> Vec<Piece<'a>> {
        if self.composed.is_empty() {
            return pieces;
        }
        let index = pieces.iter().position(|piece| piece.is_drawn && at <= piece.from + piece.size).unwrap_or(pieces.len());
        let composed = Piece { text: &self.composed, from: at, size: 0, style: pieces.get(index).map_or(0, |piece| piece.style), hides: false, is_drawn: true };
        if index == pieces.len() {
            pieces.push(composed);
            return pieces;
        }
        let cut = at - pieces[index].from;
        let after = Piece { text: &pieces[index].text[cut..], from: at, size: pieces[index].size - cut, ..pieces[index] };
        pieces[index].text = &pieces[index].text[..cut];
        pieces[index].size = cut;
        pieces.splice(index + 1..=index, [composed, after]);
        pieces
    }
}

/// A part of a line that has one style.
#[derive(Clone, Copy)]
pub(crate) struct Piece<'a> {
    pub(crate) text: &'a str,
    /// Where it starts in its line, and its bytes there. What is composed has none.
    pub(crate) from: usize,
    pub(crate) size: usize,
    pub(crate) style: u32,
    pub(crate) hides: bool,
    /// A line where everything hides is drawn without color, so it keeps its height and a place for the mouse.
    pub(crate) is_drawn: bool,
}

fn pressed<S: HasField>(state: &mut S, event: &KeyEvent, tx: &mut Tx) -> bool {
    state.field_mut().peek.close();
    // What is composed has these keys, before the list and the app.
    if !state.field().composed.is_empty() && !matches!(event.key, Key::Text(_) | Key::Command(_)) {
        return true;
    }
    let is_enter = event.key == Key::Enter && event.mods == Mods::NONE;
    options::pressed(state, event, tx) || is_enter && state.enter_pressed(tx) || edit(state, tx, |field, tx| press::<S>(field, event, tx))
}

fn press<S: HasField>(field: &mut Field, event: &KeyEvent, tx: &mut Tx) -> bool {
    field.tools.cell = None;
    if event.key == Key::Command('z') {
        if event.mods.shift { field.note.redo() } else { field.note.undo() }
        field.changed(tx);
        return true;
    }
    field.lined(|field| press_in_line::<S>(field, event, tx))
}

fn press_in_line<S: HasField>(field: &mut Field, event: &KeyEvent, tx: &mut Tx) -> bool {
    let mods = event.mods;
    let unit = if mods.cmd { Unit::Line } else if mods.alt { Unit::Word } else { Unit::Letter };
    match &event.key {
        Key::Text(text) if !mods.cmd && !mods.ctrl => field.typed(text),
        // A cell has one line.
        Key::Enter if mods.shift && !field.in_table(InTable::Below) => field.note.insert("\n"),
        Key::Enter if mods.shift => {}
        Key::Enter => field.enter(),
        Key::Tab if !mods.cmd && !mods.ctrl && !mods.alt => {
            if !field.in_table(if mods.shift { InTable::Previous } else { InTable::Next }) {
                return false;
            }
        }
        Key::Backspace if mods == Mods::NONE && field.pair(ERASES) => {}
        Key::Backspace => field.erase(unit, false),
        Key::Delete => field.erase(unit, true),
        Key::Left => field.move_by(unit, false, mods.shift),
        Key::Right => field.move_by(unit, true, mods.shift),
        Key::Up | Key::Down if mods.cmd => field.move_by(Unit::All, event.key == Key::Down, mods.shift),
        Key::Up | Key::Down => {
            if !go_to_row::<S>(field, event.key == Key::Down, mods.shift, tx) {
                go_to_line::<S>(field, event.key == Key::Down, mods.shift, tx);
            }
            return true;
        }
        Key::Home | Key::End if mods.ctrl => field.move_by(Unit::All, event.key == Key::End, mods.shift),
        Key::Home | Key::End if !field.cells(field.note.place_of(field.note.head).0).is_empty() => field.move_by(Unit::Line, event.key == Key::End, mods.shift),
        Key::Home | Key::End => {
            go_to_edge::<S>(field, event.key == Key::End, mods.shift, tx);
            return true;
        }
        Key::Command('a') => {
            field.note.move_by(Unit::All, false, false);
            field.note.move_by(Unit::All, true, true);
        }
        Key::Command(letter @ ('c' | 'x')) => {
            if field.note.selected().is_empty() {
                return true;
            }
            tx.copy(field.text_selected());
            if *letter == 'c' {
                return true;
            }
            field.erase(Unit::Letter, false);
        }
        Key::Command('v') => {
            tx.read_clipboard(given::pasted::<S>);
            return true;
        }
        _ => return false,
    }
    field.changed(tx);
    true
}

/// Up and down go by what is seen, because one line of the text can be folded in many.
/// Goes to the end of the row that is seen, or to its start.
fn go_to_edge<S: HasField>(field: &Field, forward: bool, extend: bool, tx: &mut Tx) {
    let [left, top, _, height] = field.cursor;
    let x = if forward { left + field.width } else { left - field.width };
    tx.text_at_in(field.key, x, top + height / 2.0, true, move |state: &mut S, hit, tx| {
        let field = state.field_mut();
        let Some(byte) = hit.and_then(|hit| field.byte_of(hit.key()?, hit.offset())) else { return };
        let (line, at) = field.note.place_of(byte);
        let text = &field.note.lines[line].text;
        // The place after the space where a line folds is seen in the next row.
        let is_fold = forward && at < text.len() && text[..at].ends_with(' ');
        let head = field.past(byte - usize::from(is_fold), if extend { field.note.anchor } else { byte });
        field.note.select(if extend { field.note.anchor } else { head }, head);
        field.changed(tx);
        options::look(state, false, tx);
    });
}

fn go_to_line<S: HasField>(field: &mut Field, down: bool, extend: bool, tx: &mut Tx) {
    let [left, top, _, height] = field.cursor;
    let x = field.column.unwrap_or(left);
    let step = field.theme.size / 2.0;
    let y = if down { top + height + step } else { top - step };
    // The pictures and the card below the words of a line have no words of the text. If the first place is in them, the second is past them.
    let line = field.note.place_of(field.note.head).0;
    let with_pictures = if down { Some(line) } else { line.checked_sub(1) };
    let shown = with_pictures.map_or(Vec::new(), |line| field.shown(line, &field.note.look(line, field.near())));
    let height: f32 = shown.iter().filter(|shown| !shown.is_away).map(|shown| if let What::Picture(picture) = &shown.what { field.draw_picture(picture).0[1] } else { 0.0 }).sum();
    let height = height + with_pictures.map_or(0.0, |line| field.cards_below(line).iter().map(|below| cards::height(field, below)).sum());
    tx.text_at_in(field.key, x, y, true, move |state: &mut S, hit, _| {
        let found = hit.filter(|hit| (hit.rect()[1]..hit.rect()[1] + hit.rect()[3]).contains(&y));
        state.field_mut().before = found.and_then(|hit| state.field().byte_of(hit.key()?, hit.offset()));
    });
    tx.text_at_in(field.key, x, if down { y + height } else { y - height }, true, move |state: &mut S, hit, tx| {
        let field = state.field_mut();
        let next = hit.and_then(|hit| field.byte_of(hit.key()?, hit.offset()));
        let found = field.before.or(next);
        let head = found.map_or(field.note.head, |head| field.past(head, if extend { field.note.anchor } else { head }));
        // Nothing is above the first line, nor below the last one: there it goes to the end.
        let is_last = if down { head <= field.note.head } else { head >= field.note.head };
        if is_last {
            field.note.move_by(Unit::All, down, extend);
        } else {
            field.note.select(if extend { field.note.anchor } else { head }, head);
        }
        field.show(tx);
        field.column = Some(x);
        options::look(state, false, tx);
    });
}

/// The link that has a point of the window in one of its letters, and where its row is.
pub(crate) fn link_under<S: HasField>(field: &Field, [x, y]: [f32; 2], tx: &mut Tx, then: impl FnOnce(&mut S, Option<(Link, [f32; 4])>, &mut Tx) + 'static) {
    // Beyond the last letter of a line Rune answers with its end, so the letter under the mouse is told by its two sides.
    let side = field.theme.size * 0.3;
    let byte_of = |field: &Field, hit: &Option<TextHit>| hit.as_ref().and_then(|hit| field.byte_of(hit.key()?, hit.offset())).map(|byte| field.past(byte, byte));
    // One inside of the other would come after the next move of the mouse.
    tx.text_at_in(field.key, x - side, y, false, move |state: &mut S, hit, _| state.field_mut().before = byte_of(state.field(), &hit));
    tx.text_at_in(field.key, x + side, y, false, move |state: &mut S, hit, tx| {
        let field = state.field();
        let found = field.before.zip(byte_of(field, &hit)).and_then(|(before, after)| {
            let link = field.note.link_at(after).or_else(|| field.note.link_at(before))?;
            (before < link.range.end && after > link.range.start).then_some((link, hit?.rect()))
        });
        then(state, found, tx);
    });
}

/// The link that the mouse opens: one where the cursor is not, or any with the command key. With alt the cursor goes in it.
fn find_link<S: HasField>(field: &Field, drag: &Drag, tx: &mut Tx, then: impl FnOnce(&mut S, Option<Link>, &mut Tx) + 'static) {
    let mods = drag.press_mods;
    link_under(field, drag.window_point(), tx, move |state: &mut S, found, tx| {
        let field = state.field();
        let link = found.map(|(link, _)| link).filter(|link| (field.opens(&link.range) || field.opens_links && mods.cmd) && !mods.alt && !mods.shift);
        then(state, link, tx);
    });
}

fn dragged<S: HasField>(state: &mut S, drag: &mut Drag, tx: &mut Tx) {
    let field = state.field_mut();
    match drag.phase {
        Phase::Down => {
            field.tools.cell = None;
            field.peek.close();
            field.held = Some(field.near());
            find_link(field, drag, tx, |state: &mut S, link, _| state.field_mut().link = link);
            select_to::<S>(field, drag, tx);
        }
        Phase::Up => {
            field.held = None;
            if drag.cancelled() {
                field.link = None;
            } else if field.link.is_some() {
                find_link(field, drag, tx, |state: &mut S, found, tx| {
                    if let Some(link) = state.field_mut().link.take().filter(|link| found.as_ref() == Some(link)) {
                        state.link_pressed(&link.target, tx);
                    }
                });
            }
        }
        _ if drag.clicks == 1 => select_to::<S>(field, drag, tx),
        _ => {}
    }
}

fn select_to<S: HasField>(field: &Field, drag: &Drag, tx: &mut Tx) {
    let (is_down, clicks, extends, [x, y]) = (drag.phase == Phase::Down, drag.clicks, drag.press_mods.shift, drag.window_point());
    tx.text_at_in(field.key, x, y, true, move |state: &mut S, hit, tx| {
        let field = state.field_mut();
        if field.link.is_some() {
            return;
        }
        if is_down {
            tx.focus(field.key, false);
        }
        if is_down && clicks > 1 {
            // The first press can show marks, which move the word that this one is for.
            field.note.select(field.pressed, field.pressed);
            let unit = if clicks == 2 { Unit::Word } else { Unit::Line };
            let (line, at) = field.note.place_of(field.pressed);
            let (before, after) = field.note.lines[line].text.split_at(at);
            let is_word = |letter: char| letter.is_alphanumeric() || letter == '_';
            let is_at_end = before.ends_with(is_word) && !after.starts_with(is_word);
            field.note.move_by(unit, !is_at_end, false);
            field.note.move_by(unit, is_at_end, true);
            let (line, at) = field.note.place_of(field.pressed);
            let cells = field.cells(line);
            if !cells.is_empty() {
                // In a table it stays in the cell, and a third press takes all its words.
                let cell = cells[cell_at(&cells, at)];
                let [from, to] = [cell.from, cell.to].map(|at| field.note.byte_of(line, at));
                let [anchor, head] = if clicks == 2 { [field.note.anchor, field.note.head].map(|byte| byte.clamp(from, to)) } else { [from, to] };
                field.note.select(anchor, head);
            }
            field.changed(tx);
            options::look(state, false, tx);
            return;
        }
        let lacking = hit.as_ref().filter(|_| is_down && !extends).and_then(|hit| field.lacking(hit.key()?));
        if let Some((line, column)) = lacking {
            edit(state, tx, |field, tx| {
                field.note.to_cell(line, column);
                field.pressed = field.note.head;
                field.changed(tx);
                true
            });
            return;
        }
        let Some(head) = hit.and_then(|hit| field.byte_of(hit.key()?, hit.offset())) else { return };
        if is_down {
            field.pressed = head;
        }
        let anchor = if extends { field.note.anchor } else { field.pressed };
        field.note.select(field.past(anchor, head), field.past(head, anchor));
        field.changed(tx);
        options::look(state, false, tx);
    });
}

/// The line and the byte in it of the cursor, and of the two ends of what is selected, and how wide the columns of the tables are.
pub(crate) struct Places {
    cursor: (usize, usize),
    from: (usize, usize),
    to: (usize, usize),
    /// By the first line of each table. They are measured when one of its lines is drawn.
    columns: RefCell<HashMap<usize, Rc<Columns>>>,
    is_dark: bool,
    copy: Option<code::Button>,
    /// The cell that the buttons of a table are for, after the first line of that table.
    over: Option<(usize, Over)>,
}

/// How wide the words of each column are, and the longest one of them. If these do not fit the table scrolls.
#[derive(Default)]
pub(crate) struct Columns {
    pub(crate) whole: Vec<f32>,
    pub(crate) least: Vec<f32>,
    pub(crate) is_wide: bool,
}

impl Columns {
    /// Makes room for the cells of one more line of the table.
    pub(crate) fn add(&mut self, field: &Field, line: usize, whole: &Style, places: &Places, colors: &Colors) {
        for (column, cell) in field.cells(line).iter().enumerate() {
            let words = words(field, &field.cell_pieces(line, cell, places.cursor), whole, line, places, colors);
            let width = |room| rune::text::measure(&words.text, &words.spans, font(whole, &field.theme), room).0.ceil();
            if column == self.whole.len() {
                self.whole.push(field.theme.size * NARROW);
                self.least.push(field.theme.size * NARROW);
            }
            self.whole[column] = self.whole[column].max(width(None));
            self.least[column] = self.least[column].max(width(Some(1.0)));
        }
    }

    /// Says how much room the table has.
    pub(crate) fn fit(&mut self, room: f32, size: f32) {
        let least: f32 = self.least.iter().map(|width| width + size * SIDE * 2.0 + 2.0).sum();
        self.is_wide = room > 0.0 && least > room;
    }
}

/// What Rune needs to draw the words of some pieces.
pub(crate) struct Words {
    pub(crate) text: String,
    pub(crate) spans: Vec<Span>,
    pub(crate) decorations: Vec<TextDecoration>,
    helps: Vec<TextHelp>,
    pub(crate) highlights: Vec<TextHighlight>,
    pub(crate) signs: Vec<(usize, Sign)>,
    cursor: usize,
    /// Where what is selected starts, if it is in this line.
    start: Option<usize>,
}

impl Words {
    pub(crate) fn draw(self, id: String, whole: &Style, theme: &Theme, colors: &Colors) -> El {
        let ink = whole.color.unwrap_or(colors.text);
        rune::text(self.text).key(id).font(font(whole, theme)).color(ink).wrap_anywhere().spans(self.spans).text_decorations(self.decorations).text_helps(self.helps).text_highlights(self.highlights)
    }
}

pub(crate) fn font(whole: &Style, theme: &Theme) -> TextStyle {
    let size = theme.size * whole.size;
    TextStyle::new(size, whole.weight).family(theme.font).lh(size * theme.height)
}

pub(crate) fn words(field: &Field, pieces: &[Piece], whole: &Style, index: usize, places: &Places, colors: &Colors) -> Words {
    let ink = whole.color.unwrap_or(colors.text);
    let cursor_at = places.cursor.1;
    let low = if places.from.0 < index { 0 } else if places.from.0 == index { places.from.1 } else { usize::MAX };
    let high = if places.to.0 > index { usize::MAX } else if places.to.0 == index { places.to.1 } else { 0 };
    let start = field.note.byte_of(index, 0);
    let over = field.peek.over.as_ref().filter(|link| field.opens(link));
    let mut words = Words { text: String::new(), spans: Vec::new(), decorations: Vec::new(), helps: Vec::new(), highlights: Vec::new(), signs: Vec::new(), cursor: 0, start: None };
    for piece in pieces {
        let mut style = Style { size: 1.0, ..whole.clone() };
        field.change(piece.style, colors, &mut style);
        let from = words.text.len();
        if let Some(sign) = field.sign_of(piece) {
            words.signs.push((from, sign));
        }
        if !piece.is_drawn {
            continue;
        }
        words.text.push_str(piece.text);
        let range = from..words.text.len();
        let is_composed = piece.size == 0 && !piece.text.is_empty();
        if piece.from <= cursor_at && cursor_at <= piece.from + piece.size && (words.cursor == 0 || is_composed) {
            words.cursor = if is_composed { words.text.len() } else { from + cursor_at - piece.from };
        }
        if range.is_empty() {
            continue;
        }
        let at = start + piece.from;
        if style.is_link && let Some(says) = field.note.link_at(at + 1).and_then(|link| field.missing.get(link.target.trim())) {
            style.color = Some(colors.quiet);
            words.helps.push(TextHelp::new(range.clone(), says));
        }
        if !piece.hides && (style.is_link || over.is_some_and(|link| link.start <= at && at + piece.size <= link.end)) {
            let is_over = over.is_some_and(|link| link.start <= at && at + piece.size <= link.end);
            words.decorations.push(TextDecoration::underline(range.clone()).color(if is_over { style.color.unwrap_or(ink) } else { colors.quiet }).thickness(1.0).offset(0.5));
        }
        let mut span = Span::new(from, words.text.len()).weight(style.weight).size(field.theme.size * whole.size * style.size).color(if piece.hides { ink.alpha(0.0) } else { style.color.unwrap_or(ink) });
        if style.is_italic {
            span = span.italic();
        }
        if style.is_mono {
            span = span.mono();
        }
        if let (Some(fill), None, false) = (style.fill, whole.fill, piece.hides) {
            span = span.bg(fill, 0.0);
        }
        words.spans.push(span);
        if style.is_struck && !piece.hides {
            words.decorations.push(TextDecoration::strikethrough(range.clone()));
        }
        if is_composed {
            words.highlights.push(TextHighlight::new(range, colors.accent.alpha(0.15)).radius(0.0));
            continue;
        }
        let (low, high) = (low.max(piece.from), high.min(piece.from + piece.size));
        if low < high {
            if places.from.0 == index {
                words.start.get_or_insert(from + low - piece.from);
            }
            words.highlights.push(TextHighlight::new(from + low - piece.from..from + high - piece.from, colors.selection.unwrap_or(colors.accent.alpha(0.3))).radius(0.0));
        }
    }
    words
}

/// How many times the size of the text are the space at the sides of a cell, the one above and below its words, and the narrowest column.
pub(crate) const SIDE: f32 = 0.5;
pub(crate) const ABOVE: f32 = 0.15;
const NARROW: f32 = 2.5;

/// A line of a table: each cell has its borders, and is as wide as the widest one of its column, or less if they do not fit. A line is drawn only when it is near, so in a table that scrolls each one does, all at the same place.
fn row<S: HasField>(field: &Field, index: usize, first: usize, columns: &Columns, whole: &Style, places: &Places, colors: &Colors) -> El {
    let (note, theme) = (&field.note, &field.theme);
    let id = note.lines[index].id;
    let height = (theme.size * whole.size * theme.height).floor(); // a cursor higher than its line would make it higher
    let cells = field.cells(index);
    let cursor = (places.cursor.0 == index && field.is_focused).then(|| cell_at(&cells, places.cursor.1));
    let around = theme.size * SIDE * 2.0 + 2.0; // with room for the borders, so that the words do not fold
    let buttons = |column: usize| places.over.filter(|(table, (_, over))| *table == index && *over == column).map(|(_, over)| tools::of_column::<S>(field, over, colors));
    let boxes = columns.whole.iter().zip(&columns.least).enumerate().map(|(column, (&whole_width, &least))| {
        let inside = if let Some(cell) = cells.get(column) {
            let mut words = words(field, &field.cell_pieces(index, cell, places.cursor), whole, index, places, colors);
            let (at, start) = (words.cursor, words.start);
            let shows_cursor = cursor == Some(column);
            if shows_cursor {
                words.highlights.extend((!field.hides_cursor.get()).then(|| TextHighlight::caret(at, colors.accent).caret_width(1.0)));
            }
            let drawn = words.draw(format!("{id}:{column}"), whole, theme, colors).w_full();
            places.mark::<S>(field, drawn, at, start, shows_cursor, height)
        } else {
            rune::text("").key(format!("{id}:{column}")).font(font(whole, theme)).w_full()
        };
        let top = if index == first { 1.0 } else { 0.0 };
        let left = if column == 0 { 1.0 } else { 0.0 };
        let cell = rune::col().w(around + if columns.is_wide { least } else { whole_width }).px(theme.size * SIDE).py(theme.size * ABOVE).border_sides([top, 1.0, 1.0, left], colors.line).child(inside);
        let cell = if index == first { cell.fill(colors.fill) } else { cell };
        let cell = tools::watch::<S>(cell.children(buttons(column).filter(|_| !columns.is_wide)), (id, column));
        if columns.is_wide { cell } else { cell.min_w(around + least).shrink() }
    });
    let of_row = places.over.filter(|(_, (over, _))| *over == id).map(|(_, over)| tools::of_row::<S>(field, over, colors));
    let place = rune::row().w_full();
    if !columns.is_wide {
        return place.children(boxes).children(of_row);
    }
    let left = field.slid(first);
    let cells = rune::row().key("cells").w_full().min_w(0.0).scroll_x().scroll_margin(theme.size * SIDE + 2.0).on_scroll_offset_state(move |state: &mut S, at, tx| state.field_mut().slide(id, at, tx)).children(boxes);
    // Out of what scrolls, which would cut them.
    let above = (0..columns.least.len()).filter_map(|column| Some((column, buttons(column)?))).map(|(column, buttons)| {
        let before: f32 = columns.least[..column].iter().map(|width| width + around).sum();
        rune::el().pin(Some(before - left), Some(0.0), None, None).size(columns.least[column] + around, 0.0).child(buttons)
    });
    place.child(cells).children(above).children(of_row)
}

/// The first line of the table of a line, and how wide its columns are.
fn columns(field: &Field, index: usize, places: &Places, colors: &Colors) -> (usize, Rc<Columns>) {
    let look = |line: usize| (line < field.note.lines.len()).then(|| field.note.look(line, None)).map(|look| field.style_of(&look, colors)).filter(|whole| whole.is_row);
    let mut first = index;
    while !places.columns.borrow().contains_key(&first) && first > 0 && look(first - 1).is_some() {
        first -= 1;
    }
    if let Some(columns) = places.columns.borrow().get(&first) {
        // What is after the end of that table is of another one.
        return (first, columns.clone());
    }
    let mut columns = Columns::default();
    for (line, whole) in (first..).map_while(|line| Some((line, look(line)?))) {
        if line == first + 1 {
            continue;
        }
        columns.add(field, line, &whole, places, colors);
    }
    columns.fit(field.width, field.theme.size);
    let columns = Rc::new(columns);
    places.columns.borrow_mut().insert(first, columns.clone());
    (first, columns)
}

impl Places {
    /// The ones of a note without a cursor.
    pub(crate) fn none(is_dark: bool) -> Self {
        Self { cursor: (usize::MAX, 0), from: (usize::MAX, 0), to: (0, 0), columns: RefCell::default(), is_dark, copy: None, over: None }
    }

    /// Puts in a text what tells where the cursor is, and where what is selected starts.
    fn mark<S: HasField>(&self, field: &Field, mut drawn: El, cursor: usize, start: Option<usize>, shows_cursor: bool, tall: f32) -> El {
        if let Some(start) = start.filter(|_| field.is_focused && field.note.head != field.note.selected().start) {
            let place = rune::el().key("start").transition(rune::Transition::none()).size(0.0, tall).on_layout(|state: &mut S, rect| {
                let field = state.field_mut();
                field.start = (field.note.selected().start, rect);
            });
            drawn = drawn.inline(start, InlineBox::new(0.0, tall).align(InlineAlign::TextCenter), place);
        }
        if shows_cursor {
            let place = rune::el().key("cursor").transition(rune::Transition::none()).size(0.0, tall).ime_cursor().on_layout(|state: &mut S, rect| state.field_mut().cursor = rect);
            drawn = drawn.inline(cursor, InlineBox::new(0.0, tall).align(InlineAlign::TextCenter), place);
        }
        drawn
    }
}

fn line<S: HasField>(state: &S, index: usize, places: &Places, colors: &Colors) -> El {
    let field = state.field();
    let note = &field.note;
    let look = note.look(index, field.near());
    let whole = field.style_of(&look, colors);
    let pictures = field.shown(index, &look);
    let theme = field.theme;
    let size = theme.size * whole.size;
    let height = size * theme.height;
    if whole.is_row && !field.shows_marks {
        let (first, columns) = columns(field, index, places, colors);
        if index != first + 1 {
            return row::<S>(field, index, first, &columns, &whole, places, colors);
        }
        // The rule is the border below the first line, and is seen as it is written while the cursor is in it.
        if !(field.is_focused && places.cursor.0 == index) {
            return rune::el().key(note.lines[index].id.to_string()).w_full();
        }
    }
    let pieces = field.pieces(index, look, places.cursor);
    let is_blank = !pieces.is_empty() && pictures.is_empty() && pieces.iter().all(|piece| piece.hides);
    let mut words = words(field, &pieces, &whole, index, places, colors);
    let (signs, cursor, start) = (std::mem::take(&mut words.signs), words.cursor, words.start);

    let shows_cursor = places.cursor.0 == index && field.is_focused;
    if shows_cursor {
        words.highlights.extend((!field.hides_cursor.get()).then(|| TextHighlight::caret(cursor, colors.accent).caret_width(1.0)));
    }
    let mut line = words.draw(note.lines[index].id.to_string(), &whole, &theme, colors).w_full().max_w(if whole.fill.is_some() { f32::INFINITY } else { theme.widest });
    for (at, sign) in signs {
        let (width, drawn) = draw_sign(sign, theme.size, colors);
        line = line.inline(at, InlineBox::new(width, theme.size).align(InlineAlign::TextCenter), drawn);
    }
    let (away, near): (Vec<_>, Vec<_>) = pictures.iter().partition(|shown| shown.is_away);
    for shown in away {
        let at = pieces.iter().filter(|piece| piece.is_drawn && piece.from < shown.from).map(|piece| piece.text.len()).sum();
        let What::Picture(picture) = &shown.what else { continue };
        let ([width, height], drawn) = field.draw_picture(picture);
        line = line.inline(at, InlineBox::new(width, height).align(InlineAlign::TextTop), drawn);
    }
    // As high as its line, so that this is seen whole. In small letters, or in a line that is not of whole points, that would make the line higher.
    let tall = if size < theme.size || height.fract() > 0.0 { height - 2.0 } else { height };
    line = places.mark::<S>(field, line, cursor, start, shows_cursor, tall);
    if let Some(fill) = whole.fill {
        // Lines that follow each other are one block, with round corners at its ends.
        let is_alone = |other: Option<usize>| other.filter(|&other| other < note.lines.len()).is_none_or(|other| field.style_of(&note.look(other, None), colors).fill.is_none());
        let (top, bottom) = (if is_alone(index.checked_sub(1)) { 6.0 } else { 0.0 }, if is_alone(Some(index + 1)) { 6.0 } else { 0.0 });
        line = line.fill(fill).corners([top, top, bottom, bottom]).px(theme.size * 0.8);
    }
    if whole.has_bar {
        line = line.border_sides([0.0, 0.0, 0.0, 3.0], colors.line).px(theme.size * 0.8 + 3.0);
    }
    if whole.fill.is_some() {
        // Beside the text: one inside of it would make the line higher.
        let button = places.copy.as_ref().filter(|button| button.line == index).map(|button| code::draw::<S>(field, button, height, colors));
        line = code::watch::<S>(rune::col().w_full().child(line).children(button), note.lines[index].id);
    }
    if whole.is_rule && is_blank {
        let across = rune::el().h(1.0).fill(colors.line).pin(Some(0.0), Some(height / 2.0), Some(0.0), None);
        return rune::col().w_full().child(line).child(across);
    }
    let cards: Vec<El> = field.cards_below(index).into_iter().map(|below| cards::below(state, below, colors, places.is_dark)).collect();
    let near: Vec<El> = near.iter().filter_map(|shown| if let What::Picture(picture) = &shown.what { Some(field.draw_picture(picture).1) } else { None }).collect();
    if near.is_empty() && cards.is_empty() { line } else { rune::col().w_full().child(line).children(near).children(cards) }
}

/// How wide a sign is, and what it draws.
pub(crate) fn draw_sign(sign: Sign, size: f32, colors: &Colors) -> (f32, El) {
    let (width, side) = if sign == Sign::Bullet { (size * 0.7, size * 0.3) } else { (size * 1.25, size * 0.9) };
    let shape = rune::el().size(side, side).pin(Some((width - side) / 2.0), Some((size - side) / 2.0), None, None);
    let shape = match sign {
        Sign::Bullet => shape.fill(colors.quiet).radius(side / 2.0),
        Sign::Box => shape.border(1.5, colors.quiet).radius(4.0),
        Sign::Ticked => shape.fill(colors.accent).radius(4.0).child(rune::text("✓").font(TextStyle::new(size * 0.7, 700.0).lh(side)).color(colors.back).align(rune::Align::Center).w_full()),
    };
    (width, rune::el().child(shape))
}

pub fn view<S: HasField>(state: &S, cx: &mut Cx<S>) -> El {
    let field = state.field();
    let theme = field.theme;
    let colors = if cx.system_dark() { theme.dark } else { theme.light };
    let note = &field.note;
    let places = Places { cursor: note.place_of(note.head), from: note.place_of(note.selected().start), to: note.place_of(note.selected().end), columns: RefCell::default(), is_dark: cx.system_dark(), copy: code::button(field, cx), over: tools::over(field) };
    let rows = rune::col().key("lines").w_full().on_layout(|state: &mut S, [_, top, width, _]| {
        let field = state.field_mut();
        if field.top != top {
            field.peek.close();
        }
        (field.top, field.width) = (top, width);
    }).growth(GrowthSpec::default()).virtual_rows(
        note.lines.len(),
        theme.size * theme.height,
        |state: &S, index| state.field().note.lines[index].id.to_string().into(),
        move |state: &S, index| line(state, index, &places, &colors),
    );
    let place = rune::col().key(field.key).w_full();
    let is_over_link = field.peek.over.as_ref().is_some_and(|link| field.opens(link));
    let place = if is_over_link { place.cursor(Cursor::Pointer) } else { place };
    let place = match (&field.scroller, field.limit) {
        (Some(_), _) => place,
        (None, Some(limit)) => place.max_h(limit).scroll(ScrollSpec::default()),
        (None, None) => place.h_full().scroll(ScrollSpec::default()),
    };
    let is_empty = field.composed.is_empty() && note.lines.len() == 1 && note.lines[0].text.is_empty();
    let font = TextStyle::new(theme.size, 400.0).family(theme.font).lh(theme.size * theme.height);
    let hint = is_empty.then(|| rune::text(field.hint.as_str()).font(font).color(colors.quiet).truncate().pin(Some(0.0), Some(0.0), Some(0.0), None));
    place
        .padding(theme.padding)
        .fill(colors.back)
        .focusable(true)
        .on_focus_change(|state: &mut S, is_focused, tx| {
            let field = state.field_mut();
            field.is_focused = is_focused;
            field.composed.clear();
            field.options.close();
            state.focus_changed(is_focused, tx);
        })
        .on_key(pressed::<S>)
        .on_drag(dragged::<S>)
        .on_pointer_move_local(peek::moved::<S>)
        .on_hover_change(peek::left::<S>)
        .on_drop_files(|state: &mut S, paths, tx| given::dropped(paths, state, tx))
        .accepts_drag(|state: &S, _| state.takes_pictures())
        .accepts_files(given::is_picture)
        .child(rune::col().w_full().child(rows).children(hint).children(peek::rest::<S>(field)))
}
