//! The name of a key with what is held with it, like "cmd+shift+k", as the plugin writes them.
use rune::{Key, KeyEvent};

/// The main key of this system. Rune sets `cmd` for it, besides the one that it is: `logo` on a Mac, and `ctrl` in the others.
pub const MAIN: &str = if cfg!(target_os = "macos") { "cmd" } else { "ctrl" };

/// With Option a Mac writes a symbol, so then the letter is `base`, the one that the key has alone.
pub fn chord(event: &KeyEvent, base: Option<char>) -> Option<String> {
    let key = match &event.key {
        Key::Enter => "enter".to_string(),
        Key::Escape => "escape".to_string(),
        Key::Tab => "tab".to_string(),
        Key::Up => "up".to_string(),
        Key::Down => "down".to_string(),
        Key::Left => "left".to_string(),
        Key::Right => "right".to_string(),
        Key::PageUp => "pageup".to_string(),
        Key::PageDown => "pagedown".to_string(),
        Key::Backspace => "backspace".to_string(),
        Key::Command(letter) => letter.to_lowercase().to_string(),
        Key::Text(text) if text == " " => "space".to_string(),
        Key::Text(text) => base.filter(|_| event.mods.alt).map_or(text.to_lowercase(), |letter| letter.to_string()),
        _ => return None,
    };
    let is_typed = key.chars().count() == 1 && !event.mods.logo && !event.mods.ctrl && !event.mods.alt; // its Shift is already in it
    let held = [("cmd+", event.mods.logo), ("ctrl+", event.mods.ctrl), ("alt+", event.mods.alt), ("shift+", event.mods.shift && !is_typed)];
    Some(held.iter().filter(|(_, is)| *is).map(|(name, _)| *name).collect::<String>() + &key)
}

/// The key of a chord, to press it without a window. "main" is the main key of this system.
pub fn event_of(name: &str) -> KeyEvent {
    let mut mods = rune::Mods::NONE;
    let mut key = name;
    while let Some((held, rest)) = key.split_once('+').filter(|(_, rest)| !rest.is_empty()) {
        let held = if held == "main" { MAIN } else { held };
        mods.cmd |= held == MAIN;
        match held {
            "cmd" => mods.logo = true,
            "ctrl" => mods.ctrl = true,
            "alt" => mods.alt = true,
            _ => mods.shift = true,
        }
        key = rest;
    }
    let key = match key {
        "enter" => Key::Enter,
        "escape" => Key::Escape,
        "tab" => Key::Tab,
        "up" => Key::Up,
        "down" => Key::Down,
        "left" => Key::Left,
        "right" => Key::Right,
        "pageup" => Key::PageUp,
        "pagedown" => Key::PageDown,
        "backspace" => Key::Backspace,
        "space" => Key::Text(" ".into()),
        letter if mods.cmd => Key::Command(letter.chars().next().unwrap_or(' ')),
        text => Key::Text(text.into()),
    };
    KeyEvent { key, mods }
}
