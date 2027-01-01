//! What wsl.rs does in a Windows made of false programs. Each one writes down how it was called, and gives the next of the answers.
#![allow(dead_code)]
#[path = "../../plugins/desktop/src/wsl.rs"]
mod wsl;

use std::fs;
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use wsl::{Now, Windows, inside};

const FALSE: &str = r#"#!/bin/sh
here=$(cat "$(dirname "$0")/here" 2>/dev/null || cat "$(dirname "$0")/../../here")
{ printf '%s' "$(basename "$0")"; for one in "$@"; do printf '|%s' "$one"; done; } >> "$here/calls"
read=$(head -c 200 | tr '\n' '$')
echo "${read:+ < $read}" >> "$here/calls"
n=$(($(cat "$here/n" 2>/dev/null || echo 0) + 1)); echo $n > "$here/n"
[ "$WSL_UTF8 $(pwd)" = "1 $here/System32" ] || { echo "started from $(pwd)"; exit 9; }
[ -f "$here/$n.do" ] && . "$here/$n.do"
[ -f "$here/$n" ] && { cat "$here/$n"; exit "$(cat "$here/$n.code")"; }
exit 0
"#;

const VERSION: &str = "3132333435363738";
const LOOK: &str = "wsl.exe|-d|guri-desktop|--exec|cat|/etc/guri-id";
const INSTALL: &[&str] = &["wsl.exe", "--install", "--no-distribution"];
const UPDATE_WSL: &[&str] = &["wsl.exe", "--update"];
const IMPORT: &str = "wsl.exe|--import|guri-desktop|HERE/own|HERE/guri.tar.gz|--version|2";
const UNREGISTER: &str = "wsl.exe|--unregister|guri-desktop";
const READY: &str = "wsl.exe|-d|guri-desktop|-u|root|--exec|/usr/local/bin/guri-ready < /mnt/d/José O'Brien & Co/Downloads$";
const UPDATE: [&str; 4] = ["wsl.exe|-d|guri-desktop|-u|root|--exec|flock|/home/guri|tar|-xzC|/|usr/local < the Linux 12345678", READY, "wsl.exe|-d|guri-desktop|-u|root|--exec|tee|/etc/guri-id < 3132333435363738", "wsl.exe|--terminate|guri-desktop"];

const NO_LINUX: &str = "There is no distribution with the supplied name.\nError code: Wsl/Service/WSL_E_DISTRO_NOT_FOUND";
const NO_MACHINES: &str = "WSL2 is not supported with your current machine configuration.\nError code: Wsl/Service/CreateInstance/CreateVm/HCS/HCS_E_HYPERV_NOT_INSTALLED";
const BUSY: &str = "Error code: Wsl/Service/CreateInstance/E_ILLEGAL_STATE_CHANGE";
const HALF: &str = "Error code: Wsl/Service/RegisterDistro/E_ILLEGAL_STATE_CHANGE";
const NO_VERSION: &str = "cat: /etc/guri-id: No such file or directory";

struct Made {
    here: PathBuf,
    windows: Windows,
    seen: Vec<Now>,
}

impl Made {
    /// With the answers that are not "it went well".
    fn new(name: &str, answers: &[(usize, i32, &str)]) -> Self {
        let here = std::env::temp_dir().join(format!("guri wsl {} {name} José O'Brien & Co", std::process::id()));
        let _ = fs::remove_dir_all(&here);
        let system = here.join("System32");
        fs::create_dir_all(system.join("WindowsPowerShell/v1.0")).unwrap();
        fs::create_dir_all(here.join("WSL")).unwrap();
        fs::write(system.join("here"), here.to_str().unwrap()).unwrap();
        for program in ["wsl.exe", "reg.exe", "shutdown.exe", "WindowsPowerShell/v1.0/powershell.exe"] {
            fs::write(system.join(program), FALSE).unwrap();
            fs::set_permissions(system.join(program), fs::Permissions::from_mode(0o755)).unwrap();
        }
        fs::write(here.join("WSL/wsl.exe"), "").unwrap();
        fs::write(here.join("guri.tar.gz"), "the Linux 12345678").unwrap();
        for (n, code, text) in answers {
            fs::write(here.join(n.to_string()), text).unwrap();
            fs::write(here.join(format!("{n}.code")), code.to_string()).unwrap();
        }
        let windows = Windows { system, wsl: here.join("WSL/wsl.exe"), own: here.join("own"), tar: here.join("guri.tar.gz"), downloads: r"D:\José O'Brien & Co\Downloads".into(), is_arm: false, is_off: false };
        Self { here, windows, seen: Vec::new() }
    }
    /// Something that the computer does while the call `n` runs.
    fn when(self, n: usize, what: &str) -> Self {
        fs::write(self.here.join(format!("{n}.do")), what).unwrap();
        self
    }
    fn without_wsl(self) -> Self {
        fs::remove_file(self.here.join("WSL/wsl.exe")).unwrap();
        self
    }
    fn step(self, step: &str) -> Self {
        fs::create_dir_all(&self.windows.own).unwrap();
        fs::write(self.windows.own.join("installing"), step).unwrap();
        self
    }
    fn disk(self) -> Self {
        fs::create_dir_all(&self.windows.own).unwrap();
        fs::write(self.windows.own.join("ext4.vhdx"), "").unwrap();
        self
    }
    fn prepare(&mut self, pressed: bool) -> Now {
        let seen = &mut self.seen;
        self.windows.prepare(pressed, &mut |now| seen.push(now))
    }
    fn is_at(&self) -> String {
        fs::read_to_string(self.windows.own.join("installing")).unwrap_or_default()
    }
    /// The calls since the last time.
    fn calls(&self) -> Vec<String> {
        let calls = fs::read_to_string(self.here.join("calls")).unwrap_or_default();
        let _ = fs::remove_file(self.here.join("calls"));
        calls.lines().map(|line| line.replace(self.here.to_str().unwrap(), "HERE")).collect()
    }
}

impl Drop for Made {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.here);
    }
}

fn admin(line: &[&str]) -> String {
    let (program, args, all) = (line[0], line[1..].join("','"), line.join(" "));
    format!("powershell.exe|-NoProfile|-NonInteractive|-Command|$code = (Start-Process -FilePath 'HERE/System32/{program}' -ArgumentList '{args}' -Verb RunAs -Wait -PassThru -ErrorAction Stop).ExitCode; if ($code -notin 0, 1641, 3010) {{ '{all} ended with ' + $code; exit 1 }}")
}

fn failed(text: &str) -> Now {
    Now::Failed(text.into())
}

#[test]
fn one_that_is_ready_opens_and_asks_for_nothing() {
    let mut made = Made::new("ready", &[(1, 0, VERSION)]).step("import");
    assert_eq!(made.prepare(false), Now::Ready);
    assert_eq!(made.calls(), [LOOK, READY]);
    assert_eq!((made.seen.as_slice(), made.is_at().as_str()), ([].as_slice(), ""));
}

#[test]
fn arm_does_not_install() {
    let mut made = Made::new("arm", &[]);
    made.windows.is_arm = true;
    assert_eq!([made.prepare(false), made.prepare(true)], [Now::Arm, Now::Arm]);
    assert!(made.calls().is_empty());
}

#[test]
fn the_first_time_nothing_is_done_before_the_button() {
    let mut made = Made::new("first", &[(1, 1, NO_LINUX)]);
    assert_eq!(made.prepare(false), Now::First);
    assert_eq!(made.calls(), [LOOK]);
    let mut made = Made::new("first without wsl", &[]).without_wsl();
    assert_eq!(made.prepare(false), Now::First);
    assert!(made.calls().is_empty());
}

#[test]
fn a_new_import_opens_without_a_text() {
    let mut made = Made::new("import", &[(1, 1, NO_LINUX)]);
    assert_eq!(made.prepare(true), Now::Ready);
    assert_eq!(made.calls(), [&[LOOK, IMPORT], UPDATE.as_slice(), &[READY]].concat());
    assert_eq!(made.seen, [Now::Importing]);
    assert_eq!(made.is_at(), "");
}

#[test]
fn windows_without_wsl_restarts_once_and_goes_on_by_itself() {
    let mut made = Made::new("restart", &[(2, 1, NO_LINUX), (3, 1, NO_MACHINES), (4, 1, NO_LINUX)]).without_wsl();
    made = { let path = made.windows.wsl.display().to_string(); made.when(1, &format!("touch \"{path}\"")) };
    assert_eq!(made.prepare(true), Now::Restart);
    assert_eq!(made.calls(), [admin(INSTALL), LOOK.into(), IMPORT.into()]);
    assert_eq!((made.is_at().as_str(), made.seen.as_slice()), ("restart", [Now::Installing, Now::Importing].as_slice()));
    assert_eq!(made.prepare(false), Now::Ready);
    assert_eq!(made.calls()[..2], [LOOK, IMPORT]);
}

#[test]
fn a_wsl_that_never_appears_ends_after_one_restart() {
    let mut made = Made::new("never", &[]).without_wsl();
    assert_eq!(made.prepare(true), Now::Restart);
    assert_eq!(made.calls(), [admin(INSTALL), admin(UPDATE_WSL)]);
    assert!(matches!(made.prepare(false), Now::Failed(_)));
    assert!(made.calls().is_empty());
    assert_eq!(made.prepare(false), Now::First); // and nobody asks for an administrator when it opens
    assert!(made.calls().is_empty());
}

#[test]
fn virtual_machines_that_never_come_end_after_one_restart() {
    // Of a Linux that is not there WSL says only that, and the import says the rest.
    let answers = [1, 4, 6, 8].map(|n| (n, 1, NO_LINUX)).into_iter().chain([2, 5, 7].map(|n| (n, 1, NO_MACHINES)));
    let mut made = Made::new("no machines", &answers.collect::<Vec<_>>());
    assert_eq!(made.prepare(true), Now::Restart);
    assert_eq!(made.calls(), [LOOK.into(), IMPORT.into(), admin(INSTALL), LOOK.into(), IMPORT.into()]);
    assert_eq!(made.prepare(false), failed(NO_MACHINES));
    assert_eq!(made.prepare(false), Now::First);
    assert_eq!(made.calls(), [LOOK, IMPORT, LOOK]);

    // And if they go away after guri was there, opening it says so.
    let mut made = Made::new("no machines any more", &[1, 3, 4].map(|n| (n, 1, NO_MACHINES)));
    assert_eq!([made.prepare(true), made.prepare(false)], [Now::Restart, failed(NO_MACHINES)]);
    assert_eq!(made.calls(), [LOOK.into(), admin(INSTALL), LOOK.into(), LOOK.into()]);
}

#[test]
fn no_to_the_box_of_windows_shows_its_text_and_asks_for_no_restart() {
    let mut made = Made::new("no", &[(1, 1, "The operation was canceled by the user.")]).without_wsl();
    assert_eq!(made.prepare(true), failed("The operation was canceled by the user."));
    assert_eq!((made.calls(), made.is_at().as_str()), (vec![admin(INSTALL)], ""));
}

#[test]
fn a_firmware_with_it_off_is_said_before_installing() {
    let mut made = Made::new("firmware", &[(1, 1, NO_LINUX), (2, 1, NO_MACHINES), (3, 1, NO_MACHINES)]);
    made.windows.is_off = true;
    assert_eq!(made.prepare(true), Now::Firmware);
    assert_eq!(made.calls(), [LOOK, IMPORT]);
    assert_eq!(made.prepare(false), Now::Firmware);
    assert_eq!(made.calls(), [LOOK]);
}

#[test]
fn a_busy_linux_is_never_unregistered() {
    for step in ["", "restart", "import"] {
        for pressed in [false, true] {
            let mut made = Made::new("busy", &[(1, 1, BUSY)]).disk().step(step);
            assert_eq!(made.prepare(pressed), failed(BUSY));
            assert_eq!(made.calls(), [LOOK]);
        }
    }
}

#[test]
fn a_half_one_that_guri_did_not_begin_is_never_unregistered() {
    for step in ["", "restart"] {
        let mut made = Made::new("not ours", &[(1, 1, NO_LINUX), (2, 1, HALF), (3, 1, NO_LINUX), (4, 1, HALF)]).step(step);
        assert_eq!([made.prepare(true), made.prepare(true)], [failed(HALF), failed(HALF)]); // nor the second time
        assert_eq!(made.calls(), [LOOK, IMPORT, LOOK, IMPORT]);
        assert_eq!(made.is_at(), "");
    }
}

#[test]
fn a_disk_that_windows_does_not_know_stops_it() {
    for step in ["", "restart"] {
        let mut made = Made::new("disk", &[(1, 1, NO_LINUX)]).disk().step(step);
        let Now::Failed(text) = made.prepare(true) else { panic!("it went on") };
        assert!(text.contains("ext4.vhdx"), "{text}");
        assert_eq!(made.calls(), [LOOK]);
    }
}

#[test]
fn a_cut_import_is_taken_away_and_done_again() {
    let mut made = Made::new("cut", &[(1, 1, NO_LINUX), (2, 1, HALF)]).disk().step("import");
    assert_eq!(made.prepare(false), Now::Ready);
    assert_eq!(made.calls(), [&[LOOK, IMPORT, UNREGISTER, IMPORT], UPDATE.as_slice(), &[READY]].concat());
    assert_eq!(made.is_at(), "");
}

#[test]
fn one_that_finished_meanwhile_is_not_taken_away() {
    let exists = "Error code: Wsl/Service/RegisterDistro/ERROR_ALREADY_EXISTS";
    let mut made = Made::new("finished", &[(1, 1, NO_LINUX), (2, 1, exists)]).disk().step("import");
    assert_eq!(made.prepare(false), failed(exists));
    assert_eq!(made.calls(), [LOOK, IMPORT]);
}

#[test]
fn another_version_is_updated_and_a_cut_one_is_done_again() {
    for (code, text) in [(0, "0000000000000000"), (1, NO_VERSION)] {
        let mut made = Made::new("update", &[(1, code, text)]).disk();
        assert_eq!(made.prepare(false), Now::Ready);
        assert_eq!(made.calls(), [&[LOOK], UPDATE.as_slice(), &[READY]].concat());
        assert_eq!(made.seen, [Now::Updating]);
    }
    let mut made = Made::new("cut update", &[(1, 0, "0000000000000000"), (2, 2, "tar: no space left")]).disk();
    assert_eq!(made.prepare(false), failed("tar: no space left"));
    assert_eq!(made.calls(), [LOOK, UPDATE[0]]); // and it does not say that it has this version
}

#[test]
fn an_old_wsl_that_speaks_utf16_is_understood() {
    let wide: String = NO_LINUX.chars().flat_map(|letter| [letter, '\0']).collect();
    let mut made = Made::new("utf16", &[(1, 1, &wide)]);
    assert_eq!(made.prepare(false), Now::First);
}

#[test]
fn a_restart_opens_guri_again_once() {
    let made = Made::new("run", &[]);
    made.windows.restart(Path::new(r"C:\José O'Brien & Co\guri-desktop.exe"), false).unwrap();
    made.windows.restart(Path::new("guri"), true).unwrap();
    made.windows.opened();
    let run = r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run|/v|guri";
    assert_eq!(made.calls(), [
        format!("reg.exe|add|{run}|/t|REG_SZ|/d|\"C:\\José O'Brien & Co\\guri-desktop.exe\"|/f"), "shutdown.exe|/r|/t|0".into(),
        format!("reg.exe|add|{run}|/t|REG_SZ|/d|\"guri\"|/f"), admin(&["shutdown.exe", "/r", "/fw", "/t", "0"]),
        format!("reg.exe|delete|{run}|/f"),
    ]);
}

#[test]
fn guri_opens_by_its_whole_path() {
    let made = Made::new("open", &[]);
    made.windows.open().spawn().unwrap().wait_with_output().unwrap();
    assert_eq!(made.calls(), ["wsl.exe|-d|guri-desktop|--cd|~|--exec|/usr/local/bin/guri-open"]);
}

#[test]
fn linux_sees_only_the_paths_of_a_disk() {
    assert_eq!([r"C:\a", r"d:\My files\ñ.txt", r"\\server\share\a", r"\\?\C:\a", "/a"].map(inside), ["/mnt/c/a", "/mnt/d/My files/ñ.txt", r"\\server\share\a", r"\\?\C:\a", "/a"]);
}

#[test]
fn the_mark_goes_only_to_a_file_of_downloads() {
    assert_eq!(wsl::mark_of(r"D:\Downloads", "a.exe."), Some(r"\\?\D:\Downloads\a.exe.:Zone.Identifier".into()));
    for name in ["", ".", "..", r"..\a", "a/b", "C:a", "a:b"] {
        assert_eq!(wsl::mark_of(r"D:\Downloads", name), None, "{name}");
    }
    assert!(Made::new("mark", &[]).windows.mark("not there.exe").is_err());
}
