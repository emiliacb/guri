//! What wsl.rs does in a real Windows with WSL2, which only app.yml has. The false one is in unit/wsl.rs.
#![cfg(windows)]
#![allow(dead_code)]
#[path = "../plugins/desktop/src/wsl.rs"]
mod wsl;

use std::fs;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::TcpStream;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::Duration;
use wsl::{Now, Windows};

/// Opens guri until the door of its first owner, asks for its page from Windows, and closes it.
fn opens(windows: &Windows) {
    let mut guri = windows.open().spawn().unwrap();
    let mut to = guri.stdin.take().unwrap();
    writeln!(to, r#"{{"ready":true,"speaks":{},"rubric":false}}"#, speaks()).unwrap();
    let mut lines = BufReader::new(guri.stdout.take().unwrap()).lines().map_while(Result::ok);
    assert!(lines.any(|line| line.contains("You are the first one here")), "{:?}", guri.wait_with_output());
    let page = (0..30).find_map(|_| {
        std::thread::sleep(Duration::from_secs(1));
        let mut page = TcpStream::connect("127.0.0.1:4821").ok()?;
        page.write_all(b"GET / HTTP/1.1\r\nHost: 127.0.0.1:4821\r\nConnection: close\r\n\r\n").ok()?;
        let mut text = String::new();
        page.read_to_string(&mut text).ok()?;
        text.contains("200 OK").then_some(())
    });
    assert!(page.is_some(), "Windows does not see http://127.0.0.1:4821");
    drop(to);
    assert!(lines.any(|line| line == r#"{"ended":0}"#), "it did not close");
    assert!(guri.wait().unwrap().success());
}

fn speaks() -> String {
    let main = fs::read_to_string("plugins/desktop/src/main.rs").unwrap();
    main.split("SPEAKS: u64 = ").nth(1).unwrap().split(';').next().unwrap().into()
}

fn powershell(line: &str) -> String {
    let output = Command::new("powershell").args(["-NoProfile", "-NonInteractive", "-Command", line]).output().unwrap();
    assert!(output.status.success(), "{}", String::from_utf8_lossy(&output.stderr));
    String::from_utf8_lossy(&output.stdout).trim().into()
}

fn prepare(windows: &Windows, pressed: bool) -> (Now, Vec<Now>) {
    let mut seen = Vec::new();
    (windows.prepare(pressed, &mut |now| seen.push(now)), seen)
}

#[test]
fn guri_lives_in_its_linux() {
    let from = |name: &str| PathBuf::from(std::env::var_os(name).unwrap());
    let here = from("RUNNER_TEMP").join("José O'Brien & Co");
    let downloads = here.join("Downloads");
    fs::create_dir_all(&downloads).unwrap();
    let tar = here.join("guri.tar.gz");
    fs::copy(Path::new("dist").join("guri.tar.gz"), &tar).unwrap();
    let windows = Windows { system: from("SystemRoot").join("System32"), wsl: from("ProgramFiles").join("WSL").join("wsl.exe"), own: here.join("own"), tar, downloads: downloads.clone(), is_arm: false, is_off: false };

    // This Windows has WSL2, so the programs of the administrator have nothing to do, and one that fails says it.
    let without = Windows { wsl: here.join("none"), own: here.join("without"), system: windows.system.clone(), tar: windows.tar.clone(), downloads: downloads.clone(), is_arm: false, is_off: false };
    assert_eq!(prepare(&without, true), (Now::Restart, vec![Now::Installing]));
    let why = windows.as_administrator("wsl.exe", &["--no-such-thing"]).unwrap_err();
    assert!(why.contains("wsl.exe --no-such-thing ended with"), "{why}");

    assert_eq!(prepare(&windows, false), (Now::First, vec![]));
    assert_eq!(prepare(&windows, true), (Now::Ready, vec![Now::Importing]));
    opens(&windows);
    assert_eq!(prepare(&windows, false), (Now::Ready, vec![]));
    opens(&windows); // and what the first one left is no problem

    let in_linux = |args: &[&str]| {
        let output = Command::new("wsl").args(["-d", "guri-desktop", "-u", "root", "--exec"]).args(args).stdin(Stdio::null()).output().unwrap();
        assert!(output.status.success(), "{output:?}");
    };
    in_linux(&["touch", "/home/guri/Downloads/invoice.exe"]);
    windows.mark("invoice.exe").unwrap();
    let mark = downloads.join("invoice.exe").display().to_string().replace('\'', "''");
    assert!(powershell(&format!("Get-Content -LiteralPath '{mark}' -Stream Zone.Identifier")).contains("ZoneId=3"));

    in_linux(&["rm", "/etc/guri-id", "/usr/local/bin/guri-ready"]);
    assert_eq!(prepare(&windows, false), (Now::Ready, vec![Now::Updating]));
    in_linux(&["test", "-d", "/home/guri/.guri"]);

    // As WSL leaves one whose import was cut: registered, and with 3, which is "installing".
    powershell("wsl --terminate guri-desktop; Get-ChildItem HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Lxss | Where-Object { $_.GetValue('DistributionName') -eq 'guri-desktop' } | Set-ItemProperty -Name State -Value 3");
    assert!(matches!(prepare(&windows, true).0, Now::Failed(_)), "it has a disk, and this run did not find a cut import");
    fs::write(windows.own.join("installing"), "import").unwrap();
    assert_eq!(prepare(&windows, false), (Now::Ready, vec![Now::Importing]));

    windows.delete().unwrap();
    assert_eq!(prepare(&windows, false).0, Now::First);
}
