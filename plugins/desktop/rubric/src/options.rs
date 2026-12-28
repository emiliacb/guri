// Rubric da27899, MIT (LICENSE). Made by build.js
//! What the plugins complete: it asks them for what is being written, and shows what they answer in a list beside the cursor.
use rune::rune_json::{Value, parse_owned};
use rune::{Align, Cx, El, Key, KeyEvent, ScrollSpec, Side, TextStyle, Tx};

use crate::cards;
use crate::field::{Field, HasField, edit};
use crate::peek;
use crate::note::{LEAVES, Manifest, Note};

/// Seconds.
pub(crate) const WAIT: f64 = 5.0;

#[derive(Default)]
pub struct Options {
    pub(crate) plugins: Vec<Manifest>,
    /// The plugin and the path of the last question, while the cursor is in it.
    asked: Option<(usize, String)>,
    /// The question that is waited for, and when it was asked. What answers another one is late.
    number: u64,
    since: f64,
    is_shut: bool,
    list: Vec<Choice>,
    /// What is seen below the list.
    help: String,
    /// What is said where there is nothing to choose.
    said: Option<Choice>,
    at: usize,
    /// Whether what is seen is of the question before, until the answer of this one comes. Then Enter waits for it.
    is_old: bool,
    waits: bool,
}

/// An answer is a list, a list with `help` below it, or only what it says where there is nothing to choose.
#[derive(Default)]
struct Answer {
    list: Vec<Choice>,
    help: String,
    said: Option<Choice>,
}

struct Choice {
    title: String,
    text: String,
    insert: String,
    /// The path that is asked with POST when it is chosen, if it has one.
    post: String,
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

fn read(answer: &str) -> Option<Answer> {
    let answer = parse_owned(answer).ok()?;
    if answer.as_array().is_some() {
        return Some(Answer { list: choices_of(&answer)?, ..Answer::default() });
    }
    let Some(options) = answer.get("options") else {
        let said = Choice { title: text(&answer, "title")?, text: text_or(&answer, "text", "")?, insert: String::new(), post: String::new() };
        return is_line(&said.title).then_some(()).filter(|_| said.text.is_empty() || is_line(&said.text)).map(|()| Answer { said: Some(said), ..Answer::default() });
    };
    let help = text_or(&answer, "help", "")?;
    (help.is_empty() || is_line(&help)).then_some(())?;
    Some(Answer { list: choices_of(options)?, help, said: None })
}

fn is_line(text: &String) -> bool {
    Note::shown_of([text, text, text]).is_some()
}

/// Nothing if any of them is wrong.
fn choices_of(answer: &Value) -> Option<Vec<Choice>> {
    let mut choices = Vec::new();
    for one in answer.as_array()? {
        let title = text(one, "title")?;
        choices.push(Choice { text: text_or(one, "text", "")?, insert: text_or(one, "insert", &title)?, post: text_or(one, "post", "")?, title });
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
    let answer = answer.filter(|_| tx.clock() - options.since <= WAIT).and_then(read).unwrap_or_default();
    (options.list, options.help, options.said) = (answer.list, answer.help, answer.said);
    options.at = 0;
    options.is_old = false;
    if std::mem::take(&mut options.waits) {
        choose(state, 0, tx);
    }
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
    if options.is_shut {
        return;
    }
    options.is_old = true;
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
        self.said = None;
        (self.is_old, self.waits) = (false, false);
    }
}

/// Answers whether the key was for the list.
pub(crate) fn pressed<S: HasField>(state: &mut S, event: &KeyEvent, tx: &mut Tx) -> bool {
    let options = &mut state.field_mut().options;
    if options.is_old && tx.clock() - options.since > WAIT {
        options.shut();
    }
    let count = options.list.len();
    let mods = event.mods;
    if count == 0 && options.said.is_none() || mods.shift || mods.alt || mods.cmd || mods.ctrl {
        return false;
    }
    match event.key {
        Key::Enter | Key::Tab if options.is_old => {
            options.waits = true;
            return true;
        }
        Key::Enter | Key::Tab if options.said.is_some() => {
            return edit(state, tx, |field, tx| {
                let Some((plugin, _)) = &field.options.asked else { return false };
                let is_done = field.note.pair(&field.options.plugins[*plugin], LEAVES);
                field.changed(tx);
                is_done
            });
        }
        Key::Down | Key::Up if count == 0 => return false,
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
    let mut post = String::new();
    edit(state, tx, |field, tx| {
        let options = &mut field.options;
        let (Some((plugin, _)), true) = (&options.asked, at < options.list.len()) else { return false };
        let chosen = options.list.swap_remove(at);
        post = chosen.post;
        let plugin = *plugin;
        options.shut();
        field.lined(|field| field.note.choose(&field.options.plugins[plugin], &chosen.insert));
        field.changed(tx);
        true
    });
    if !post.is_empty() {
        let options = &mut state.field_mut().options;
        options.number += 1; // what it answers is of no question
        let number = options.number;
        options.number += 1;
        state.request(number, "POST", &post, "", tx);
    }
}

/// Whether a list or what an answer says is seen, which has Enter, Tab, Escape and the arrows before the app.
pub fn is_seen(field: &Field) -> bool {
    !field.options.list.is_empty() || field.options.said.is_some()
}

/// The list of what can be chosen, or the card of the link under the mouse, while there is one. The app puts it at the root of its view, so that nothing cuts it.
pub fn options<S: HasField>(state: &S, cx: &mut Cx<S>) -> Option<El> {
    let field = state.field();
    let options = &field.options;
    if !is_seen(field) {
        return peek::draw(field, cx);
    }
    let theme = field.theme;
    let colors = if cx.system_dark() { theme.dark } else { theme.light };
    let font = |size: f32| TextStyle::new(theme.size * size, 400.0).family(theme.font).lh((theme.size * theme.height).round());
    let quiet = |words: &str| rune::text(words).font(font(0.8).lh((theme.size * 1.2).round())).color(colors.quiet).truncate();
    let rows = options.list.iter().enumerate().map(|(index, choice)| {
        let row = rune::col().key(index.to_string()).role("option").a11y_selected(index == options.at).w_full().px(theme.size * 0.6).py(theme.size * 0.2).radius(5.0);
        let row = if index == options.at { row.fill(colors.fill) } else { row.hover(colors.fill) };
        let row = row.child(rune::text(choice.title.as_str()).font(font(1.0)).color(colors.text).truncate());
        let row = if choice.text.is_empty() { row } else { row.child(quiet(&choice.text)) };
        row.on_press(move |state: &mut S, tx: &mut Tx| choose(state, index, tx))
    });
    let rows = rune::col().key("rubric-options").role("listbox").w_full().max_h(theme.size * 16.0).scroll(ScrollSpec::default()).padding(4.0).children(rows);
    let list = rune::col().key("rubric-list").max_w(theme.size * 24.0).fill(colors.back).border(1.0, colors.line).radius(theme.radius).shadow(4.0, 16.0, rune::Color::srgb(0).alpha(0.12)).preserve_focus_on_press(true);
    let list = match &options.said {
        Some(said) => list.child(rune::col().key("rubric-said").px(theme.size * 0.8).py(theme.size * 0.4).child(quiet(&said.title)).child(rune::text(said.text.as_str()).font(font(1.0)).color(colors.text).truncate())),
        None => list.child(rows),
    };
    let help = (options.said.is_none() && !options.help.is_empty()).then(|| rune::col().w_full().child(rune::el().w_full().h(1.0).fill(colors.line)).child(rune::el().px(theme.size * 0.9).py(theme.size * 0.4).child(quiet(&options.help))));
    Some(list.children(help).anchored_rect(field.cursor, Side::Bottom, Align::Start, 0.0))
}
