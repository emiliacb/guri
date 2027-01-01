//! guri as an app that somebody downloaded: the system opens this program, and it opens the guri that came with it. In a computer with the source it is the other way round.
use std::io::{BufRead, BufReader, Write};
use std::path::PathBuf;
use std::process::{ChildStdin, Command, Stdio};
use std::sync::{Mutex, OnceLock};

static GURI: OnceLock<Mutex<ChildStdin>> = OnceLock::new();

/// Where `rune bundle` puts it in a Mac and in Linux.
fn find() -> Option<PathBuf> {
    let folder = std::env::current_exe().ok()?.canonicalize().ok()?.parent()?.to_path_buf();
    ["../Resources/guri", "../share/guri-desktop/guri"].iter().map(|path| folder.join(path)).find(|path| path.is_file())
}

/// Opens it, and gives what it says. Without one, who opened this program is the one who speaks.
pub fn lines() -> Box<dyn BufRead + Send> {
    let Some(guri) = find() else { return Box::new(BufReader::new(std::io::stdin())) };
    let mut child = Command::new(&guri).args(["desktop", "--gateway"]).env("GURI_WINDOW", "1").stdin(Stdio::piped()).stdout(Stdio::piped()).spawn().unwrap_or_else(|error| panic!("{}: {error}", guri.display()));
    let _ = GURI.set(Mutex::new(child.stdin.take().expect("it is a pipe")));
    Box::new(BufReader::new(child.stdout.take().expect("it is a pipe")))
}

/// Writes a line for the plugin.
pub fn write(line: &str) {
    let _ = match GURI.get() {
        Some(guri) => writeln!(guri.lock().unwrap(), "{line}"),
        None => {
            let mut out = std::io::stdout().lock();
            writeln!(out, "{line}").and_then(|()| out.flush())
        }
    };
}
