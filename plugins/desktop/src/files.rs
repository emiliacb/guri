//! The files of this computer that the person chooses or drops, and guri reads.
use rune::rune_json::{Value, json};
use rune::{FileDialogOptions, FileDialogRequest, Tx};

use crate::ui::{Ui, say, string};

/// Asks for files with the dialog of the system.
pub fn pick(what: Value, tx: &mut Tx) {
    let options = FileDialogOptions { title: string(&what, "title").to_string(), ..Default::default() };
    tx.show_file_dialog(FileDialogRequest::open_files(options), move |_: &mut Ui, choice, _| {
        if let Ok(Some(choice)) = choice {
            files(&what, &choice.paths);
        }
    });
}

pub fn files(what: &Value, paths: &[std::path::PathBuf]) {
    #[cfg(windows)]
    let seen = crate::wsl::inside; // guri reads them, in its Linux
    #[cfg(not(windows))]
    let seen = str::to_string;
    let paths: Vec<Value> = paths.iter().map(|path| Value::from(seen(&path.to_string_lossy()))).collect();
    say(json!({ "act": what.get("do").cloned().unwrap_or_default(), "files": Value::Array(paths) }));
}
