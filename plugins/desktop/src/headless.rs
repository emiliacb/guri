//! The same window without a screen, for the tests: it also hears lines that press keys, click and ask for a picture.
use std::io::BufRead;
use std::sync::Arc;

use rune::rune_json::{Value, json, parse_owned};
use rune::{App, ImageCache};
use rune::tooling::{HeadlessStepper, HeadlessStepperConfig};

use crate::SPEAKS;
use crate::chord::event_of;
use crate::ui::{Ui, number, say, string};

pub fn run(app: App<Ui>, size: (f32, f32), dark: bool) -> Result<(), String> {
    let mut stepper = HeadlessStepper::new(app, HeadlessStepperConfig { size: Some(size), scale: 2.0, dark, ..Default::default() })?;
    stepper.state_mut().headless = true;
    stepper.state_mut().cache.get_or_insert_with(|| ImageCache::new(Arc::new(|| {}))); // only a window runs the setup of the app
    stepper.step_frame()?;
    say(json!({ "ready": true, "speaks": SPEAKS }));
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
                    _ => {}
                }
            }
        }
        stepper.step_frame()?;
        let Some(test) = message.get("test") else { continue };
        stepper.update(|_, _| {}); // an image is read apart, and here nobody wakes the view when it is
        for _ in 0..30 {
            stepper.step_frame()?;
        }
        if let Some(file) = test.get("picture").and_then(Value::as_str) {
            let picture = stepper.step_and_read_rgba()?.0;
            let png = rune::encode_png_rgba8(picture.width, picture.height, &picture.bytes).map_err(|error| format!("{error:?}"))?;
            std::fs::write(file, png).map_err(|error| error.to_string())?;
        }
        let tree = if test.get("tree").is_some() { stepper.runtime().accessibility_json() } else { Value::Null };
        say(json!({ "tested": test.get("id").cloned().unwrap_or_default(), "tree": tree }));
    }
    Ok(())
}
