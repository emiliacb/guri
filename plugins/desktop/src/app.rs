//! guri as an app that somebody downloaded: the system opens this program, and it opens the guri that came with it, which in Windows is in a Linux. In a computer with the source it is the other way round.
use std::io::{BufRead, BufReader, Write};
#[cfg(not(windows))]
use std::path::PathBuf;
use std::process::ChildStdin;
#[cfg(not(windows))]
use std::process::{Command, Stdio};
use std::sync::{Mutex, PoisonError};

use rune::AppHandle;

use crate::ui::Ui;

enum Plugin {
    /// Who opened this program.
    Out,
    Guri(ChildStdin),
    /// Nobody yet, with what it will hear.
    #[cfg(windows)]
    Waits(Vec<String>),
}

static PLUGIN: Mutex<Plugin> = Mutex::new(Plugin::Out);

pub type Lines = Box<dyn Iterator<Item = String> + Send>;

/// Where `rune bundle` puts it in a Mac and in Linux.
#[cfg(not(windows))]
fn find() -> Option<PathBuf> {
    let folder = std::env::current_exe().ok()?.canonicalize().ok()?.parent()?.to_path_buf();
    ["../Resources/guri", "../share/guri-desktop/guri"].iter().map(|path| folder.join(path)).find(|path| path.is_file())
}

fn read(from: impl BufRead + Send + 'static) -> Lines {
    Box::new(from.lines().map_while(Result::ok))
}

/// Opens it, and gives what it says. Without one, who opened this program is the one who speaks.
#[cfg(not(windows))]
pub fn lines(_: &AppHandle<Ui>) -> Lines {
    let Some(guri) = find() else { return read(BufReader::new(std::io::stdin())) };
    let mut child = Command::new(&guri).args(["desktop", "--gateway"]).env("GURI_WINDOW", "1").stdin(Stdio::piped()).stdout(Stdio::piped()).spawn().unwrap_or_else(|error| panic!("{}: {error}", guri.display()));
    *PLUGIN.lock().unwrap() = Plugin::Guri(child.stdin.take().expect("it is a pipe"));
    read(BufReader::new(child.stdout.take().expect("it is a pipe")))
}

#[cfg(windows)]
pub fn lines(handle: &AppHandle<Ui>) -> Lines {
    crate::windows::lines(handle).map_or_else(|| read(BufReader::new(std::io::stdin())), |lines| Box::new(lines.into_iter()))
}

/// What the window says from now on is for the guri that will open.
#[cfg(windows)]
pub fn wait() {
    let mut plugin = PLUGIN.lock().unwrap_or_else(PoisonError::into_inner);
    *plugin = Plugin::Waits(Vec::new());
}

#[cfg(windows)]
pub fn opens(mut guri: ChildStdin) {
    let mut plugin = PLUGIN.lock().unwrap_or_else(PoisonError::into_inner);
    if let Plugin::Waits(lines) = &*plugin {
        for line in lines {
            let _ = writeln!(guri, "{line}");
        }
    }
    *plugin = Plugin::Guri(guri);
}

/// Writes a line for the plugin.
pub fn write(line: &str) {
    let _ = match &mut *PLUGIN.lock().unwrap_or_else(PoisonError::into_inner) {
        Plugin::Guri(guri) => writeln!(guri, "{line}"),
        Plugin::Out => {
            let mut out = std::io::stdout().lock();
            writeln!(out, "{line}").and_then(|()| out.flush())
        }
        #[cfg(windows)]
        Plugin::Waits(lines) => {
            if line != r#"{"act":["press"]}"# || !crate::windows::press() {
                lines.push(line.to_string());
            }
            Ok(())
        }
    };
}
