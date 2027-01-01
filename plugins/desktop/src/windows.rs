//! guri in Windows: this program is all that runs there, and the rest is in the Linux that wsl.rs prepares.
use std::io::{BufRead, BufReader, Read};
use std::path::{Path, PathBuf};
use std::sync::mpsc::{Receiver, Sender, channel};
use std::sync::{Mutex, PoisonError};
use std::thread;
use std::time::{Duration, Instant};

use rune::{AppHandle, MessageButton, MessageDialog};
use rune_update::win_install::{close_running, folders, run_if_asked_with_product};

use crate::app;
use crate::screens::{screen, theme};
use crate::ui::Ui;
use crate::wsl::{Now, Windows};

/// A guri that breaks sooner is not opened again by itself.
const STEADY: Duration = Duration::from_secs(10);
/// How much is kept of what it says when it breaks.
const MOST_SAID: usize = 4_000;
const ARM64: u16 = 0xAA64;
const PF_VIRT_FIRMWARE_ENABLED: u32 = 21;
const DRIVE_FIXED: u32 = 3;

/// Who waits for the button of the screen, while there is no guri.
static PRESSED: Mutex<Option<Sender<()>>> = Mutex::new(None);

#[link(name = "kernel32")]
unsafe extern "system" {
    fn GetCurrentProcess() -> isize;
    fn IsWow64Process2(process: isize, own: *mut u16, machine: *mut u16) -> i32;
    fn IsProcessorFeaturePresent(feature: u32) -> i32;
    fn GetDriveTypeW(root: *const u16) -> u32;
}

fn is_arm() -> bool {
    let (mut own, mut machine) = (0, 0);
    unsafe { IsWow64Process2(GetCurrentProcess(), &raw mut own, &raw mut machine) != 0 && machine == ARM64 }
}

/// With a hypervisor that runs already the firmware has it on, whatever Windows says of it.
fn is_off() -> bool {
    let has_hypervisor = std::arch::x86_64::__cpuid(1).ecx >> 31 == 1;
    !has_hypervisor && unsafe { IsProcessorFeaturePresent(PF_VIRT_FIRMWARE_ENABLED) } == 0
}

/// Linux only has the fixed disks, and one of Downloads can be in another place.
fn downloads() -> Option<PathBuf> {
    let is_fixed = |path: &PathBuf| {
        let root: Vec<u16> = path.to_string_lossy().chars().take(3).collect::<String>().encode_utf16().chain([0]).collect();
        unsafe { GetDriveTypeW(root.as_ptr()) == DRIVE_FIXED }
    };
    folders::downloads().filter(is_fixed).or_else(|| Some(folders::profile()?.join("Downloads")))
}

fn here() -> Option<Windows> {
    let from = |name: &str| std::env::var_os(name).map(PathBuf::from);
    Some(Windows {
        system: from("SystemRoot")?.join("System32"),
        wsl: from("ProgramFiles")?.join("WSL").join("wsl.exe"),
        own: folders::local_app_data()?.join("guri"),
        tar: std::env::current_exe().ok()?.parent()?.join("guri.tar.gz"),
        downloads: downloads()?,
        is_arm: is_arm(),
        is_off: is_off(),
    })
}

/// What the setup.exe and the Uninstall of Windows ask for, and whether this is the only window.
pub fn starts() -> bool {
    let asked: Vec<String> = std::env::args().skip(1).collect();
    if asked == ["--uninstall"] {
        let answer = MessageDialog::warning("Also delete your messages, agents and files?").title("Uninstall guri").detail("If you keep them, they are there when you install guri again.")
            .button(MessageButton::destructive("Delete them")).button(MessageButton::new("Keep them")).button(MessageButton::cancel("Cancel")).show();
        match answer {
            Some(0) => delete(),
            Some(1) => {}
            _ => return false,
        }
    }
    run_if_asked_with_product(|| None, || None); // it ends this program if it was one of those
    rune::single_instance("guri.desktop")
}

/// The window closes first, or it would open its Linux again.
fn delete() {
    if let Some(folder) = std::env::current_exe().ok().as_deref().and_then(Path::parent) {
        close_running(folder, Duration::from_secs(10));
    }
    if let Some(Err(why)) = here().map(|windows| windows.delete()) {
        MessageDialog::error("Windows did not delete them").detail(why).show();
    }
}

pub fn mark(name: &str) -> bool {
    here().is_some_and(|windows| windows.mark(name).is_ok())
}

/// The button of the screen. Says whether somebody waited for it.
pub fn press() -> bool {
    PRESSED.lock().unwrap_or_else(PoisonError::into_inner).as_ref().is_some_and(|pressed| pressed.send(()).is_ok())
}

/// The lines of the screens until guri opens, and then its own. Nothing if this window did not come with a guri.
pub fn lines(handle: &AppHandle<Ui>) -> Option<Receiver<String>> {
    let windows = here().filter(|windows| windows.tar.is_file())?;
    let (to, lines) = channel();
    let (pressed, presses) = channel();
    *PRESSED.lock().unwrap_or_else(PoisonError::into_inner) = Some(pressed);
    app::wait();
    let handle = handle.clone();
    thread::spawn(move || {
        if let Some(()) = run(&windows, &to, &presses) {
            return; // and the window closes, because nobody says more lines
        }
        handle.relaunch();
        loop { thread::park() }
    });
    Some(lines)
}

/// Ends when guri did, or with nothing if all has to open again.
fn run(windows: &Windows, to: &Sender<String>, presses: &Receiver<()>) -> Option<()> {
    let show = |now: &Now| { let _ = to.send(screen(now).to_string()); };
    let _ = to.send(theme().to_string());
    show(&Now::Ready);
    windows.opened();
    let mut now = windows.prepare(false, &mut |now| show(&now));
    while now != Now::Ready {
        while presses.try_recv().is_ok() {} // the second click of a double one is not for the next screen
        show(&now);
        presses.recv().ok()?;
        now = match now {
            Now::Restart | Now::Firmware => match std::env::current_exe().map_err(|error| error.to_string()).and_then(|own| windows.restart(&own, now == Now::Firmware)) {
                Ok(_) => now,
                Err(why) => Now::Failed(why),
            },
            _ => windows.prepare(true, &mut |now| show(&now)),
        };
    }
    show(&now);
    let started = Instant::now();
    let why = match gateway(windows, to) {
        Ok(0) => return Some(()),
        Ok(code) => format!("guri ended with {code}"),
        Err(why) => why,
    };
    if started.elapsed() < STEADY {
        app::wait();
        show(&Now::Failed(why));
        presses.recv().ok()?;
    }
    None
}

/// Opens it and passes what it says. Gives how it ended, or why it broke.
fn gateway(windows: &Windows, to: &Sender<String>) -> Result<i64, String> {
    let mut child = windows.open().spawn().map_err(|error| error.to_string())?;
    let mut errors = child.stderr.take().expect("it is a pipe");
    let said = thread::spawn(move || {
        let (mut kept, mut part) = (Vec::new(), [0; 1024]);
        while let Ok(read @ 1..) = errors.read(&mut part) {
            kept.extend_from_slice(&part[..read]);
            kept.drain(..kept.len().saturating_sub(MOST_SAID));
        }
        String::from_utf8_lossy(&kept).trim().to_string()
    });
    app::opens(child.stdin.take().expect("it is a pipe"));
    for line in BufReader::new(child.stdout.take().expect("it is a pipe")).lines().map_while(Result::ok) {
        if let Some(code) = line.strip_prefix(r#"{"ended":"#).and_then(|rest| rest.trim_end_matches('}').parse().ok()) {
            return Ok(code); // guri-open goes on alone until the machine of the agents closes
        }
        if !line.is_empty() {
            let _ = to.send(line);
        }
    }
    let why = said.join().unwrap_or_default();
    Err(if why.is_empty() { "The Linux of guri stopped.".into() } else { why })
}
