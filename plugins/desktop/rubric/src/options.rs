// Rubric 2e368ffcf218096e9fb0dc2dfccfde61a05bdab8, MIT (LICENSE). Made by build.js
//! What the plugins complete: it asks them for what is being written, and shows what they answer in a list beside the cursor.
use rune::rune_json::{Value, parse_owned};
use rune::{Align, Cx, El, Key, KeyEvent, ScrollSpec, Side, TextStyle, Tx};

use crate::cards;
use crate::field::{Field, HasField, edit};
use crate::peek;
use crate::note::{Manifest, Note};

/// Seconds.
pub(crate) const WAIT: f64 = 5.0;

#[derive(Default)]
pub struct Options {
    plugins: Vec<Manifest>,
    /// The plugin and the path of the last question, while the cursor is in it.
    asked: Option<(usize, String)>,
    /// The question that is waited for, and when it was asked. What answers another one is late.
    number: u64,
    since: f64,
    is_shut: bool,
    list: Vec<Choice>,
    at: usize,
}

struct Choice {
    title: String,
    text: String,
    insert: String,
}

/// Adds a plugin by its manifest, in JSON, or says why it cannot be used.
pub fn add_plugin(field: &mut Field, manifest: &str) -> Result<(), String> {
    let of = |space| parse_owned(manifest).ok().and_then(|manifest| texts_of(&manifest, space)).ok_or("the manifest is not as a plugin needs it");
    let (options, cards) = (Manifest::new(&of("complete")?)?, Manifest::new(&of("card")?)?);
    field.options.plugins.push(options);
    field.cards.plugins.push(cards);
    Ok(())
}

/// The name, the address, and what starts, what ends and the route of each thing of a space.
fn texts_of(manifest: &Value, space: &str) -> Option<Vec<String>> {
    let mut texts = vec![text(manifest, "name")?, text(manifest, "address")?];
    for one in manifest.get(space).map_or(Some(&[][..]), Value::as_array)? {
        texts.extend([text(one, "starts")?, text_or(one, "ends", "")?, text(one, "route")?]);
    }
    Some(texts)
}

pub(crate) fn text(value: &Value, name: &str) -> Option<String> {
    value.get(name)?.as_str().map(str::to_string)
}

fn text_or(value: &Value, name: &str, other: &str) -> Option<String> {
    value.get(name).map_or(Some(other), Value::as_str).map(str::to_string)
}

/// Nothing if any of them is wrong.
fn choices_of(answer: &str) -> Option<Vec<Choice>> {
    let mut choices = Vec::new();
    for one in parse_owned(answer).ok()?.as_array()? {
        let title = text(one, "title")?;
        choices.push(Choice { text: text_or(one, "text", "")?, insert: text_or(one, "insert", &title)?, title });
    }
    let shown = Note::shown_of(choices.iter().flat_map(|choice| [&choice.title, &choice.text, &choice.insert]))?;
    choices.truncate(shown);
    Some(choices)
}

/// The app calls it with what a plugin answered to the question of that number, or with nothing if it failed. It can be inside of `HasField::request`.
pub fn answered<S: HasField>(state: &mut S, number: u64, answer: Option<&str>, tx: &mut Tx) {
    if number >= cards::FIRST {
        return cards::answered(state, number, answer, tx);
    }
    let options = &mut state.field_mut().options;
    if number != options.number || options.asked.is_none() || options.is_shut {
        return;
    }
    options.list = answer.filter(|_| tx.clock() - options.since <= WAIT).and_then(choices_of).unwrap_or_default();
    options.at = 0;
}

/// Asks if what is around the cursor is another question. Only writing starts one.
pub(crate) fn look<S: HasField>(state: &mut S, is_writing: bool, tx: &mut Tx) {
    let field = state.field_mut();
    let asked = field.options.plugins.iter().enumerate().find_map(|(index, plugin)| Some((index, field.note.question(plugin)?)));
    let options = &mut field.options;
    let Some(asked) = asked.filter(|_| field.is_focused) else { return options.close() };
    if !is_writing && options.asked.is_none() || options.asked.as_ref() == Some(&asked) {
        return;
    }
    let path = asked.1.clone();
    options.asked = Some(asked);
    options.list.clear();
    if options.is_shut {
        return;
    }
    options.number += 1;
    options.since = tx.clock();
    let number = options.number;
    state.request(number, "GET", &path, "", tx);
}

impl Options {
    pub(crate) fn close(&mut self) {
        self.shut();
        self.asked = None;
        self.is_shut = false;
    }

    /// It stays closed until the cursor leaves the question.
    fn shut(&mut self) {
        self.is_shut = true;
        self.number += 1;
        self.list.clear();
    }
}

/// Answers whether the key was for the list.
pub(crate) fn pressed<S: HasField>(state: &mut S, event: &KeyEvent, tx: &mut Tx) -> bool {
    let options = &mut state.field_mut().options;
    let count = options.list.len();
    let mods = event.mods;
    if count == 0 || mods.shift || mods.alt || mods.cmd || mods.ctrl {
        return false;
    }
    match event.key {
        Key::Down => options.at = (options.at + 1) % count,
        Key::Up => options.at = (options.at + count - 1) % count,
        Key::Enter | Key::Tab => {
            let at = options.at;
            choose(state, at, tx);
            return true;
        }
        Key::Escape => {
            options.shut();
            return true;
        }
        _ => return false,
    }
    tx.scroll_into_view_in("rubric-options", options.at.to_string());
    tx.instant();
    true
}

fn choose<S: HasField>(state: &mut S, at: usize, tx: &mut Tx) {
    edit(state, tx, |field, tx| {
        let options = &mut field.options;
        let (Some((plugin, _)), true) = (&options.asked, at < options.list.len()) else { return false };
        let insert = options.list.swap_remove(at).insert;
        field.note.choose(&options.plugins[*plugin], &insert);
        options.shut();
        field.changed(tx);
        true
    });
}

/// The list of what can be chosen, or the card of the link under the mouse, while there is one. The app puts it at the root of its view, so that nothing cuts it.
pub fn options<S: HasField>(state: &S, cx: &mut Cx<S>) -> Option<El> {
    let field = state.field();
    let options = &field.options;
    if options.list.is_empty() {
        return peek::draw(field, cx);
    }
    let theme = field.theme;
    let colors = if cx.system_dark() { theme.dark } else { theme.light };
    let font = |size: f32| TextStyle::new(theme.size * size, 400.0).family(theme.font).lh((theme.size * theme.height).round());
    let rows = options.list.iter().enumerate().map(|(index, choice)| {
        let row = rune::row().key(index.to_string()).role("option").a11y_selected(index == options.at).w_full().gap(theme.size).px(theme.size * 0.6).py(2.0).radius(5.0);
        let row = if index == options.at { row.fill(colors.fill) } else { row.hover(colors.fill) };
        let row = row.child(rune::text(choice.title.as_str()).font(font(1.0)).color(colors.text).truncate().shrink()).child(rune::el().grow(1.0));
        let row = if choice.text.is_empty() { row } else { row.child(rune::text(choice.text.as_str()).font(font(0.85)).color(colors.quiet).truncate().max_w(theme.size * 9.0)) };
        row.on_press(move |state: &mut S, tx: &mut Tx| choose(state, index, tx))
    });
    let list = rune::col().key("rubric-options").role("listbox").max_h(theme.size * 16.0).max_w(theme.size * 24.0).scroll(ScrollSpec::default()).padding(4.0).fill(colors.back).border(1.0, colors.line).radius(theme.radius).shadow(4.0, 16.0, rune::Color::srgb(0).alpha(0.12));
    Some(list.preserve_focus_on_press(true).children(rows).anchored_rect(field.cursor, Side::Bottom, Align::Start, 0.0))
}
