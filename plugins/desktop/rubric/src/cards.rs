// Rubric 50f003f95a3d8e0f005139e8e96b9976c0b97a3a, MIT (LICENSE). Made by build.js
//! The cards of the links: what a plugin says of a page or an address. Everything in them comes from the app, and nothing is asked to another site.
use std::collections::HashMap;

use rune::rune_json::{Value, parse_owned};
use rune::{El, Spring, SpringPair, SurfaceFit, TextStyle, Transition, Tx};

use crate::field::{Field, HasField, Picture, What};
use crate::note::Manifest;
use crate::options::{WAIT, text};
use crate::style::{Colors, movement};

/// The questions for cards have the numbers from here, and the ones for options the others.
pub(crate) const FIRST: u64 = 1 << 63;

#[derive(Default)]
pub struct Cards {
    pub(crate) plugins: Vec<Manifest>,
    known: HashMap<String, Known>,
    /// The path of each question that is waited for, and when it was asked.
    asked: HashMap<u64, (String, f64)>,
    count: u64,
    /// How high is what the app draws for each path, once it was seen.
    heights: HashMap<String, f32>,
}

/// What is known of a path. One that waits or that failed is seen with only the words of its link.
enum Known {
    Waits,
    Failed,
    /// It has no card.
    Nothing,
    Ready(Card),
}

struct Card {
    title: String,
    text: String,
    picture: Option<String>,
    is_video: bool,
    /// The address leads to a picture, which is drawn as one and not as a card.
    is_picture: bool,
    /// The app draws it.
    is_drawn: bool,
    size: Option<[f32; 2]>,
}

/// A card that is drawn below a line, with the words that it has while it waits and the address where a press on it goes.
pub struct Below {
    pub path: String,
    pub words: String,
    pub target: String,
}

impl Cards {
    pub(crate) fn is_ready(&self, path: &str) -> bool {
        matches!(self.known.get(path), Some(Known::Ready(_)))
    }
}

fn cut(text: &str, most: usize) -> String {
    text.chars().take(most).collect()
}

fn card_of(answer: &str) -> Option<Known> {
    let answer = parse_owned(answer).ok()?;
    if answer.is_null() {
        return Some(Known::Nothing);
    }
    let title = text(&answer, "title").filter(|title| !title.trim().is_empty())?;
    let side = |name| answer.get(name).and_then(Value::as_f64).map(|side| side as f32);
    let is = |name| answer.get(name).and_then(Value::as_bool) == Some(true);
    Some(Known::Ready(Card { title: cut(&title, 300), text: cut(&text(&answer, "text").unwrap_or_default(), 1000), picture: text(&answer, "picture"), is_video: is("isVideo"), is_picture: is("isPicture"), is_drawn: is("isDrawn"), size: side("width").zip(side("height")).map(|(width, height)| [width, height]) }))
}

/// The app calls `options::answered`, which gives here what is for a card.
pub(crate) fn answered<S: HasField>(state: &mut S, number: u64, answer: Option<&str>, tx: &mut Tx) {
    let cards = &mut state.field_mut().cards;
    if let Some((path, since)) = cards.asked.remove(&number) {
        let known = answer.filter(|_| tx.clock() - since <= WAIT).and_then(card_of);
        cards.known.insert(path, known.unwrap_or(Known::Failed));
    }
}

/// Asks for the card of a path, once.
pub(crate) fn ask<S: HasField>(state: &mut S, path: &str, tx: &mut Tx) {
    let cards = &mut state.field_mut().cards;
    if cards.known.contains_key(path) {
        return;
    }
    let number = FIRST + cards.count;
    cards.count += 1;
    cards.known.insert(path.into(), Known::Waits);
    cards.asked.insert(number, (path.into(), tx.clock()));
    state.request(number, "GET", path, "", tx);
}

impl Field {
    /// The path of the card of the link that a byte touches. With `is_written` only if it is known, because an address that is being written is not asked at each key.
    pub(crate) fn card_path(&self, byte: usize, is_written: bool) -> Option<String> {
        let path = self.cards.plugins.iter().find_map(|plugin| self.note.card_path(plugin, byte))?;
        let known = self.cards.known.get(&path);
        (!matches!(known, Some(Known::Nothing)) && (known.is_some() || !is_written)).then_some(path)
    }

    pub(crate) fn is_picture(&self, path: &str) -> bool {
        matches!(self.cards.known.get(path), Some(Known::Ready(card)) if card.is_picture)
    }

    /// What is drawn for a path if its answer says that it is a picture.
    pub(crate) fn picture_of(&self, path: &str) -> Option<Picture> {
        let Some(Known::Ready(card)) = self.cards.known.get(path) else { return None };
        let picture = card.picture.as_ref().filter(|_| card.is_picture).and_then(|name| (self.picture)(name))?;
        Some(Picture { size: picture.size.or(card.size), ..picture })
    }

    /// The cards below a line: of the pictures that the program has not, and of a link that is alone there.
    pub(crate) fn cards_below(&self, line: usize) -> Vec<Below> {
        if self.shows_marks || self.cards.plugins.is_empty() {
            return Vec::new();
        }
        let of_pictures = self.shown(line, &self.note.look(line, self.near())).into_iter().filter_map(|shown| if let What::Card(below) = shown.what { Some(below) } else { None });
        of_pictures.chain(self.card_of_link(line)).collect()
    }

    /// The one that is being written has none until the cursor leaves it.
    fn card_of_link(&self, line: usize) -> Option<Below> {
        let text = &self.note.lines[line].text;
        let from = self.note.byte_of(line, text.len() - text.trim_start().len());
        let to = self.note.byte_of(line, text.trim_end().len());
        let link = self.note.link_at(from).filter(|link| (link.range.start, link.range.end) == (from, to) && !self.has_picture(line))?;
        let is_written = self.near().is_some_and(|(anchor, head)| anchor.min(head) <= to && anchor.max(head) >= from);
        Some(Below { path: self.card_path(from, is_written)?, words: link.target.clone(), target: link.target })
    }
}

/// How high the card below a line is, with the space around it.
pub(crate) fn height(field: &Field, below: &Below) -> f32 {
    field.cards.heights.get(&below.path).copied().unwrap_or(field.theme.card_height) + space(field) * 2.0
}

/// The one below a line, which the app draws if it said so.
pub(crate) fn below<S: HasField>(state: &S, below: Below, colors: &Colors, is_dark: bool) -> El {
    let field = state.field();
    let is_drawn = matches!(field.cards.known.get(&below.path), Some(Known::Ready(card)) if card.is_drawn);
    let Some(drawn) = is_drawn.then(|| state.drawn(&below.path, is_dark)).flatten() else { return draw::<S>(field, below, colors, false) };
    let path = below.path;
    let drawn = rune::col().key(format!("drawn {path}")).w_full().child(drawn).on_layout(move |state: &mut S, [.., height]| {
        state.field_mut().cards.heights.insert(path.clone(), height);
    });
    rune::el().w_full().py(space(field)).child(drawn)
}

fn space(field: &Field) -> f32 {
    (field.theme.size * 0.3).round()
}

/// The card below a line, or over the text. It asks for what it shows when it comes into view. Its size is the same before that arrives, so that nothing moves.
/// The app can draw one too, in another place, with a `path` of its own.
pub fn draw<S: HasField>(field: &Field, Below { path, words, target }: Below, colors: &Colors, is_over: bool) -> El {
    let theme = &field.theme;
    let ready = if let Some(Known::Ready(card)) = field.cards.known.get(&path) { Some(card) } else { None };
    let font = |size: f32, weight: f32| TextStyle::new(theme.size * size, weight).family(theme.font).lh((theme.size * size * 1.4).round());
    // Their keys are not of a line, so that a place in them is not one of the text.
    let title = rune::text(ready.map_or(words.as_str(), |card| &card.title)).key("title").font(font(1.0, 600.0)).color(colors.text).truncate().w_full();
    let about = ready.filter(|card| !card.text.trim().is_empty()).map(|card| rune::text(card.text.as_str()).key("text").font(font(0.88, 400.0)).color(colors.quiet).max_lines(2).w_full());
    // What arrives after the card was seen fades in.
    let arrives = if is_over { Transition::none() } else { Transition::asymmetric(Transition::opacity(), Transition::none()).springs(SpringPair::new(movement(theme.time_picture), Spring::NONE)) };
    let picture = ready.and_then(|card| (field.picture)(card.picture.as_ref()?)).filter(|picture| picture.image.error().is_none());
    let picture = picture.and_then(|picture| {
        let size = picture.size.or_else(|| picture.image.intrinsic_size())?;
        let high = theme.card_height;
        let scale = (theme.card_width.min(if field.width > 0.0 { field.width } else { f32::INFINITY }) * 0.4 / size[0]).min(high / size[1]);
        Some(rune::el().size(size[0] * scale, high).fill(colors.fill).corners([0.0, theme.radius, theme.radius, 0.0]).pixels_fit(picture.image.pixels(), SurfaceFit::Fill).key("picture").transition(arrives))
    });
    let play = ready.filter(|card| card.is_video).map(|_| {
        let side = theme.size * 1.6;
        let sign = rune::text("▶").key("play").font(TextStyle::new(theme.size * 0.8, 400.0).lh(side)).color(rune::Color::srgb(0x00ff_ffff)).align(rune::Align::Center).w_full();
        rune::el().size(side, side).radius(side / 2.0).fill(rune::Color::srgb(0).alpha(0.55)).child(sign).pin(None, None, Some(theme.size * 0.5), Some(theme.size * 0.5))
    });
    let said = rune::col().key(if ready.is_some() { "ready" } else { "waits" }).transition(arrives).grow(1.0).min_w(0.0).shrink().px(theme.size * 0.9).py(theme.size * 0.6).gap(theme.size * 0.2).child(title).children(about);
    let card = rune::row().key(format!("card {path}")).role("link").label(words).w_full().max_w(theme.card_width).h(theme.card_height).fill(colors.card.unwrap_or(colors.back)).border(1.0, colors.line).radius(theme.radius).cursor(rune::Cursor::Pointer).preserve_focus_on_press(true);
    let card = card.on_mount(move |state: &mut S, tx| ask(state, &path, tx)).on_press(move |state: &mut S, tx: &mut Tx| {
        state.field_mut().peek.close();
        state.link_pressed(&target, tx);
    });
    let press = movement(theme.time_press);
    let card = card.press_scale(0.98).press_motion(press, press);
    let card = if is_over { card.shadow(4.0, 16.0, rune::Color::srgb(0).alpha(0.12)) } else { card };
    rune::el().w_full().py(space(field)).child(card.child(said).children(picture).children(play))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_card_keeps_only_the_start_of_a_long_text() {
        let answer = format!(r#"{{ "title": "{}", "text": "{}" }}"#, "😀".repeat(5000), "ñ".repeat(5000));
        let Some(Known::Ready(card)) = card_of(&answer) else { panic!("no card") };
        assert_eq!((card.title, card.text), ("😀".repeat(300), "ñ".repeat(1000)));
    }
}
