//! What the window shows in Windows before there is a guri that says it, with the nodes of elements.js.
use crate::wsl::Now;
use rune::rune_json::{Value, json};

/// The first colors of palette.js, until guri sends the ones of the person.
pub fn theme() -> Value {
    json!({ "theme": {
        "light": { "s1": "#c7b2aa", "s4": "#eedbd0", "text": "#321b0c", "quiet": "#573d2d", "accent": "#e56d35", "on": "#250f07" },
        "dark": { "s1": "#1f0701", "s4": "#422919", "text": "#faf1ec", "quiet": "#ddc9be", "accent": "#ff9366", "on": "#250f07" }
    } })
}

fn text(words: &str, size: f64, line: f64, weight: i64, color: &str) -> Value {
    json!({ "t": "text", "s": words, "size": size, "line": line, "weight": weight, "color": color, "wrap": true, "anywhere": true, "wide": true })
}

pub fn screen(now: &Now) -> Value {
    let (title, words, button) = match now {
        Now::Arm => ("guri does not work yet here", "guri does not work yet on Windows with an Arm processor.".to_string(), None),
        Now::First => ("Install guri", "guri works inside Linux. Windows brings one, WSL2, and guri puts its own copy there, apart from any other that you have. Windows can ask for your permission, and to restart.".into(), Some("Install")),
        Now::Installing => ("Installing…", "Windows is installing WSL2. It can take some minutes.".into(), None),
        Now::Restart => ("Restart to finish", "Restart the computer to finish. guri opens by itself after you sign in.".into(), Some("Restart now")),
        Now::Firmware => ("Turn on virtualization", "This computer has virtualization turned off. Turn it on in its settings, which open when it restarts: it is called Virtualization, VT-x, AMD-V or SVM.".into(), Some("Restart into them")),
        Now::Importing => ("Installing…", "guri is getting its Linux ready. It can take a minute.".into(), None),
        Now::Updating => ("Updating…", "guri is updating. Your messages stay.".into(), None),
        Now::Failed(why) => ("guri could not open", format!("{why}\n\nNothing was deleted."), Some("Try again")),
        Now::Ready => ("", "Opening guri…".into(), None),
    };
    let heading = (!title.is_empty()).then(|| text(title, 22.0, 28.6, 600, "text"));
    let press = button.map(|label| {
        let words = json!({ "t": "text", "s": label, "size": 14, "weight": 500, "color": "on" });
        json!({ "t": "row", "middle": true, "h": 40, "px": 13, "radius": 8, "center": true, "sinks": true, "role": "button", "label": label, "do": ["press"], "key": "press", "fill": "accent", "in": [words] })
    });
    let inside: Vec<Value> = heading.into_iter().chain([text(&words, 14.0, 21.0, 400, "quiet")]).chain(press).collect();
    let column = json!({ "t": "col", "w": 400, "gap": 14, "role": "status", "in": Value::Array(inside) });
    let page = json!({ "t": "col", "wide": true, "grow": 1, "middle": true, "center": true, "radius": 12, "fill": "page", "in": [column] });
    json!({ "part": "root", "tree": { "t": "col", "wide": true, "tall": true, "pad": 8, "drag": true, "in": [page] } })
}
