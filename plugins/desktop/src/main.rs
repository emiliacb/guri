//! The window of guri. The plugin starts it, or it starts guri as app.rs says. The plugin writes to its stdin a line of JSON for each thing to show, and reads from its stdout what the person did.
#![cfg_attr(windows, windows_subsystem = "windows")] // no black window behind it
mod app;
mod base64;
mod chord;
mod compared;
mod compare;
mod drag;
mod draw;
mod files;
mod fly;
mod frame;
mod hand;
mod headless;
mod microphone;
mod motion;
mod places;
mod reading;
#[cfg(windows)]
mod screens;
mod spring;
mod tooltip;
mod ui;
#[cfg(windows)]
mod windows;
#[cfg(windows)]
mod wsl;
mod written;

use rune::rune_json::{Value, json};
use rune::{App, AppHandle, AppSpec, ImageCache, Key, KeyEvent, Titlebar, Tx};

use chord::{MAIN, chord};
use rubric_window::{HAS_CORE, field};
use ui::{DRAFT, NOTE, Ui, act, say};

/// Of the lines between this program and the plugin, so an old one is not used. window.js has the same.
pub const SPEAKS: u64 = 26;

fn captured(ui: &mut Ui, event: &KeyEvent, tx: &mut Tx) -> bool {
    if ui.places.hand.is_some() {
        return event.key != Key::Escape; // the hand has the window until it leaves the part
    }
    ui.by_keys = true;
    if matches!(event.key, Key::Up | Key::Down) && tx.focused().is_some_and(|key| key.starts_with(hand::SIZE)) {
        return false; // a border has its own
    }
    let is_writing = tx.text_focused() || tx.focus_within(NOTE) || tx.focus_within(DRAFT);
    let selected = if is_writing { None } else { tx.text_selection() };
    if event.is_command('v') {
        // A field takes the text of the clipboard, and nobody takes its image. With something selected in the conversation no field has the keys.
        let writes = selected.is_some();
        tx.read_clipboard(move |_: &mut Ui, clipboard, _| match clipboard.image() {
            Some(image) if clipboard.text().is_empty() => say(json!({ "act": ["paste"], "data": base64::encode(image.png()) })),
            _ if writes => say(json!({ "act": ["write", clipboard.text()] })),
            _ => {}
        });
        return writes;
    }
    if let (Some(selection), true) = (&selected, event.is_command('c')) {
        let texts: Vec<Value> = selection.texts().iter().filter(|one| one.is_selected()).map(|one| json!({ "path": one.path(), "text": one.text(), "whole": one.is_whole() })).collect();
        say(json!({ "act": ["copy"], "text": selection.text(), "texts": Value::Array(texts) }));
        return true;
    }
    let is_selected = selected.is_some();
    let Some(name) = chord(event, tx.key_base()) else { return false };
    if ui.is_choosing(&name) {
        return false;
    }
    if let Some(mut what) = ui.keys.get("any").cloned() {
        if let Some(all) = what.as_array_mut() {
            all.push(name.into());
        }
        act(&what);
        return true;
    }
    if name == "shift+enter" && tx.focus_within(DRAFT) && HAS_CORE && field::enter(ui, tx) {
        return true; // Enter sends
    }
    if name.strip_prefix(MAIN) == Some("+x") && tx.focus_within(DRAFT) && ui.fields.get(DRAFT).is_some_and(|field| field.edit.range().0 != field.edit.range().1) {
        return false; // it cuts
    }
    let free = if is_writing { None } else { ui.keys.get(&format!("free {name}")) };
    if let Some(what) = ui.keys.get(&name).or(free) {
        act(what);
        return true;
    }
    if event.mods.logo && !event.mods.cmd && matches!(event.key, Key::Text(_)) {
        return true; // Rune would write the letter of the Super key
    }
    // A key that is for the text goes on being for it.
    let is_typed = !event.mods.cmd && !event.mods.ctrl && !matches!(event.key, Key::Command(_));
    let writes = is_selected && is_typed;
    if writes {
        say(json!({ "act": ["write", if let Key::Text(text) = &event.key { text.as_str() } else { "" }] }));
    }
    writes
}

/// The window closes with the plugin.
fn listen(handle: AppHandle<Ui>) {
    let lines = app::lines(&handle);
    std::thread::spawn(move || {
        for line in lines {
            handle.update(move |ui, tx| ui.hear(&line, tx));
        }
        handle.quit();
    });
}

/// The first thing that it says.
pub fn ready() {
    let languages = rune::system_languages().into_iter().map(Value::from).collect();
    say(json!({ "ready": true, "speaks": SPEAKS, "rubric": HAS_CORE, "languages": Value::Array(languages) }));
}

fn main() {
    #[cfg(windows)]
    if !windows::starts() {
        return;
    }
    rune::text::set_pretty_wrap(true);
    rune::set_app_id("guri.desktop"); // the one of its package, which has its icon
    let args: Vec<String> = std::env::args().skip(1).collect();
    let spec = AppSpec::<Ui> {
        min_size: Some((760.0, 420.0)),
        families: ("system-ui", "Menlo"),
        poll: Some(|ui: &mut Ui, clock, tx| ui.frame(clock, tx)),
        setup: Some(|ui: &mut Ui, waker| ui.cache = Some(ImageCache::new(waker))),
        ..AppSpec::new("guri", (1280.0, 820.0), Ui::default, draw::view)
    };
    let app = App::new(spec).titlebar(Titlebar::new(68.0)).font_smoothing(rune::FontSmoothing::Off).on_key_capture(captured).on_ime(|ui: &mut Ui, event, tx| {
        ui.composing = matches!(event, rune::Ime::Preedit(text, ..) if !text.is_empty());
        tx.request_poll(); // what waited for it is put then
        field::ime(ui, event, tx)
    });
    if args.first().is_some_and(|first| first == "--headless") {
        let side = |at: usize, or: f32| args.get(at).and_then(|side| side.parse().ok()).unwrap_or(or);
        if let Err(error) = headless::run(app, (side(1, 1280.0), side(2, 820.0)), args.iter().any(|arg| arg == "--dark")) {
            eprintln!("{error}");
            std::process::exit(1);
        }
        return;
    }
    let handle = app.handle();
    let own = handle.clone();
    handle.update(move |ui, _| ui.handle = Some(own));
    listen(handle);
    rune_notify::on_click(|click| say(json!({ "act": ["told", click.get("channel").and_then(|id| id.parse::<i64>().ok())] })));
    app.on_focus(|_, focused, _| say(json!({ "focused": focused }))).on_ready(|_| ready()).run();
}
