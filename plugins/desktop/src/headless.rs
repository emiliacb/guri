//! The same window without a screen, for the tests: it also hears lines that press keys, click and ask for a picture.
use std::io::BufRead;
use std::sync::Arc;

use rune::rune_json::{Value, json, parse_owned};
use rune::{App, ImageCache};
use rune::tooling::{HeadlessStepper, HeadlessStepperConfig};

use crate::chord::event_of;
use crate::compare::compare;
use crate::ui::{Ui, number, say, string};

/// Of what moves, until nothing does. What never ends does not count.
const STEP: f64 = 0.05;
const MOST_STEPS: usize = 20;

pub fn run(app: App<Ui>, size: (f32, f32), dark: bool) -> Result<(), String> {
    let mut stepper = HeadlessStepper::new(app, HeadlessStepperConfig { size: Some(size), scale: 2.0, dark, ..Default::default() })?;
    stepper.state_mut().headless = true;
    stepper.runtime_mut().use_clipboard(&rune::clipboard::memory()); // never the one of who runs the tests
    stepper.state_mut().cache.get_or_insert_with(|| ImageCache::new(Arc::new(|| {}))); // only a window runs the setup of the app
    stepper.step_frame()?;
    crate::ready();
    let mut held = false; // whether the time only goes on when a line says how much
    for line in std::io::stdin().lock().lines() {
        let line = line.map_err(|error| error.to_string())?;
        let message = parse_owned(&line).unwrap_or_default();
        match message.get("test") {
            None => stepper.update(|ui, tx| ui.hear(&line, tx)),
            Some(test) => {
                let at = |name: &str| number(test.get(name)).unwrap_or(0.0);
                let runtime = stepper.runtime_mut();
                match string(test, "do") {
                    "click" => match runtime.find(string(test, "key")) {
                        Some((x, y)) => {
                            runtime.pointer_down(x, y);
                            runtime.pointer_up(x, y);
                        }
                        None => say(json!({ "missing": string(test, "key") })),
                    },
                    "down" => runtime.pointer_down(at("x"), at("y")),
                    "up" => runtime.pointer_up(at("x"), at("y")),
                    "wheel" => runtime.wheel(at("x"), at("y"), at("by")),
                    "move" => runtime.pointer_move(at("x"), at("y")),
                    "drag" => {
                        runtime.pointer_down(at("x"), at("y"));
                        runtime.pointer_move(at("tox"), at("toy"));
                        runtime.pointer_up(at("tox"), at("toy"));
                    }
                    "key" => runtime.key(event_of(string(test, "key"))),
                    "write" => for letter in string(test, "text").chars() {
                        runtime.key(event_of(&letter.to_string()));
                    },
                    "compose" => { runtime.ime(rune::Ime::Preedit(string(test, "text").into(), None, vec![])); }
                    "commit" => { runtime.ime(rune::Ime::Commit(string(test, "text").into())); }
                    "blur" => {
                        runtime.window_focus(false);
                        runtime.window_focus(true);
                    }
                    "still" => { runtime.set_system_reduced_motion(true); }
                    "light" => runtime.set_system_dark(false),
                    "dark" => runtime.set_system_dark(true),
                    "size" => stepper.resize((at("x"), at("y")), 2.0)?,
                    "hold" => held = true,
                    "go on" => held = false,
                    _ => {}
                }
            }
        }
        let test = message.get("test");
        if test.is_some_and(|test| test.get("compare").is_some()) {
            // it is of the last frame
        } else if held {
            stepper.step_by(0.0)?;
            for _ in 0..test.and_then(|test| number(test.get("frames"))).unwrap_or(0.0) as usize {
                stepper.step_by(1.0 / 60.0)?;
            }
            let pass = f64::from(test.and_then(|test| number(test.get("pass"))).unwrap_or(0.0)) / 1000.0;
            let steps = (pass / STEP).ceil().max(1.0); // the sidebars go on for STEP at most in each frame
            for _ in 0..steps as usize {
                stepper.step_by(pass / steps)?;
            }
        } else {
            stepper.step_frame()?;
            if test.is_some() {
                for _ in 0..MOST_STEPS {
                    if !stepper.runtime().animating() && stepper.runtime().next_wake().is_none() {
                        break;
                    }
                    stepper.step_by(STEP)?;
                }
            }
        }
        let Some(test) = test else { continue };
        if let Some(file) = test.get("picture").and_then(Value::as_str) {
            let picture = stepper.read_rgba_buffer()?;
            let png = rune::encode_png_rgba8(picture.width, picture.height, &picture.bytes).map_err(|error| format!("{error:?}"))?;
            std::fs::write(file, png).map_err(|error| error.to_string())?;
        }
        let differs = match test.get("compare") {
            Some(asked) => compare(stepper.read_rgba_buffer()?, asked)?,
            None => Value::Null,
        };
        let tree = if test.get("tree").is_some() { stepper.runtime().accessibility_json() } else { Value::Null };
        say(json!({ "tested": test.get("id").cloned().unwrap_or_default(), "tree": tree, "differs": differs, "clock": stepper.runtime().clock(), "moves": stepper.runtime().animating() || stepper.runtime().next_wake().is_some_and(|wake| wake.is_zero()) }));
    }
    Ok(())
}
