//! Takes a Windows with nothing to one where guri can open in a Linux of its own. Only with std, so its tests run in any system, with false programs.
use std::fs::{self, File};
use std::io::{self, Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

const WSL: &str = "wsl.exe";
/// The name of its Linux. Not only `guri`, which a person can have given to one of theirs: this one is written over, and deleted with guri.
const LINUX: &str = "guri-desktop";
/// What WSL says when Windows makes no virtual machines.
const NO_MACHINES: [&str; 3] = ["HCS_E_HYPERV_NOT_INSTALLED", "0x80370102", "WSL_E_VIRTUAL_MACHINE_PLATFORM_REQUIRED"];
const RUN: &str = r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run";
/// What the file `installing` says: that the computer has to restart, or that an import began and did not end.
const RESTART: &str = "restart";
const IMPORT: &str = "import";

pub struct Windows {
    /// The folder System32.
    pub system: PathBuf,
    /// The program that is only there when WSL is installed. The one of System32 is always there, and without WSL it can wait for a key.
    pub wsl: PathBuf,
    /// Where the Linux is, and the file `installing`.
    pub own: PathBuf,
    /// The Linux that came with the window.
    pub tar: PathBuf,
    pub downloads: PathBuf,
    pub is_arm: bool,
    /// Whether the firmware has the virtualization turned off.
    pub is_off: bool,
}

/// Where it is, which is what the window shows.
#[derive(Clone, Debug, PartialEq)]
pub enum Now {
    Arm,
    First,
    Installing,
    Restart,
    Firmware,
    Importing,
    Updating,
    Failed(String),
    Ready,
}

enum Look {
    /// With the version of guri that it has, if it has one whole.
    Linux(String),
    /// It was imported now, so it has no version yet.
    New,
    NoLinux,
    NoWsl,
    NoMachines(String),
    Other(String),
}

/// `C:\a` as Linux sees it. Anything else stays as it is, and is not found there.
pub fn inside(path: &str) -> String {
    match path.split_once(r":\") {
        Some((disk, rest)) if disk.len() == 1 && disk.as_bytes()[0].is_ascii_alphabetic() => format!("/mnt/{}/{}", disk.to_lowercase(), rest.replace('\\', "/")),
        _ => path.to_string(),
    }
}

/// Where the mark of a file of Downloads goes. Without `\\?\` Windows writes the one of a name like "a.exe." in another file.
pub fn mark_of(downloads: &str, name: &str) -> Option<String> {
    let is_name = !name.is_empty() && !name.contains(['/', '\\', ':']) && name != "." && name != "..";
    is_name.then(|| format!(r"\\?\{downloads}\{name}:Zone.Identifier"))
}

fn has_no_machines(text: &str) -> bool {
    NO_MACHINES.iter().any(|code| text.contains(code))
}

impl Windows {
    /// Says that a file came from the internet, as a browser does, so Windows asks before it opens a program.
    pub fn mark(&self, name: &str) -> io::Result<()> {
        let mark = mark_of(&self.downloads.to_string_lossy(), name).ok_or(io::ErrorKind::InvalidInput)?;
        fs::metadata(mark.trim_end_matches(":Zone.Identifier"))?; // or this would make the file
        fs::write(mark, "[ZoneTransfer]\r\nZoneId=3\r\n")
    }

    /// By its whole path and from its folder, so nothing that is in Downloads is opened in its place.
    fn command(&self, program: &str) -> Command {
        let mut command = Command::new(self.system.join(program.split('/').collect::<PathBuf>()));
        command.current_dir(&self.system).env("WSL_UTF8", "1").stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped());
        #[cfg(windows)]
        std::os::windows::process::CommandExt::creation_flags(&mut command, 0x0800_0000); // CREATE_NO_WINDOW
        command
    }

    /// What it says, or why it failed.
    fn run(&self, program: &str, args: &[&str], mut input: impl Read) -> Result<String, String> {
        let mut child = self.command(program).args(args).spawn().map_err(|error| format!("{program}: {error}"))?;
        let _ = io::copy(&mut input, &mut child.stdin.take().expect("it is a pipe")); // one that ended says why
        let output = child.wait_with_output().map_err(|error| format!("{program}: {error}"))?;
        let text = |bytes: &[u8]| String::from_utf8_lossy(bytes).replace('\0', "").trim().to_string(); // an old WSL speaks UTF-16
        let said = text(&output.stdout);
        if output.status.success() {
            return Ok(said);
        }
        let all = format!("{said}\n{}", text(&output.stderr)).trim().to_string();
        Err(if all.is_empty() { format!("{program} ended with {}", output.status) } else { all })
    }

    fn wsl(&self, args: &[&str]) -> Result<String, String> {
        self.run(WSL, args, io::empty())
    }

    /// Runs something of the Linux as its root.
    fn root(&self, args: &[&str], input: impl Read) -> Result<String, String> {
        self.run(WSL, &[&["-d", LINUX, "-u", "root", "--exec"], args].concat(), input)
    }

    /// With the box of Windows that asks for permission. Nothing of the person goes in the line. 1641 and 3010 say that it went well and Windows has to restart.
    pub fn as_administrator(&self, program: &str, args: &[&str]) -> Result<String, String> {
        let line = format!("$code = (Start-Process -FilePath '{}' -ArgumentList '{}' -Verb RunAs -Wait -PassThru -ErrorAction Stop).ExitCode; if ($code -notin 0, 1641, 3010) {{ '{program} {} ended with ' + $code; exit 1 }}", self.system.join(program).display(), args.join("','"), args.join(" "));
        self.run("WindowsPowerShell/v1.0/powershell.exe", &["-NoProfile", "-NonInteractive", "-Command", &line], io::empty())
    }

    fn step(&self) -> String {
        fs::read_to_string(self.own.join("installing")).unwrap_or_default()
    }

    fn write_step(&self, step: &str) -> Result<(), String> {
        fs::create_dir_all(&self.own).and_then(|()| fs::write(self.own.join("installing"), step)).map_err(|error| format!("{}: {error}", self.own.display()))
    }

    fn forget_step(&self) -> Result<(), String> {
        match fs::remove_file(self.own.join("installing")) {
            Err(error) if error.kind() != io::ErrorKind::NotFound => Err(format!("{}: {error}", self.own.display())),
            _ => Ok(()),
        }
    }

    /// The end of the .tar.gz, which has the sum and the size of what is inside.
    fn version(&self) -> Result<String, String> {
        let mut end = [0; 8];
        let read = File::open(&self.tar).and_then(|mut tar| {
            tar.seek(SeekFrom::End(-8))?;
            tar.read_exact(&mut end)
        });
        read.map_err(|error| format!("{}: {error}", self.tar.display()))?;
        Ok(end.iter().map(|byte| format!("{byte:02x}")).collect())
    }

    fn look(&self) -> Look {
        if !self.wsl.is_file() {
            return Look::NoWsl;
        }
        match self.wsl(&["-d", LINUX, "--exec", "cat", "/etc/guri-id"]) {
            Ok(version) => Look::Linux(version),
            Err(text) if text.contains("WSL_E_DISTRO_NOT_FOUND") => Look::NoLinux,
            Err(text) if has_no_machines(&text) => Look::NoMachines(text),
            Err(text) if text.contains("Wsl/") || text.contains("0x8") => Look::Other(text),
            Err(_) => Look::Linux(String::new()), // it is of cat: an import leaves no version, and the update writes it
        }
    }

    /// Looks, and puts the Linux if it is not there and it may. Only then WSL says that Windows makes no virtual machines: of a Linux that it does not have, it only says that.
    fn find(&self, may: bool, was_cut: bool, show: &mut dyn FnMut(Now)) -> Result<Look, String> {
        let look = self.look();
        if !may || !matches!(look, Look::NoLinux) {
            return Ok(look);
        }
        show(Now::Importing);
        match self.import(was_cut) {
            Ok(()) => Ok(Look::New),
            Err(text) if has_no_machines(&text) => Ok(Look::NoMachines(text)),
            Err(text) => Err(text),
        }
    }

    /// Goes on until guri can open or the person has to do something. Only with `pressed`, which is their permission, it installs anything or asks for an administrator.
    pub fn prepare(&self, pressed: bool, show: &mut dyn FnMut(Now)) -> Now {
        self.go_on(pressed, show).unwrap_or_else(Now::Failed)
    }

    fn go_on(&self, pressed: bool, show: &mut dyn FnMut(Now)) -> Result<Now, String> {
        if self.is_arm {
            return Ok(Now::Arm);
        }
        let step = self.step();
        let was_cut = step == IMPORT;
        let mut look = self.find(pressed || !step.is_empty(), was_cut, show)?;
        if self.is_off && matches!(look, Look::NoMachines(_)) {
            return Ok(Now::Firmware);
        }
        if matches!(look, Look::NoWsl | Look::NoMachines(_)) {
            if step == RESTART && !pressed {
                self.forget_step()?; // once: what the restart did not solve is for the person
                return Err(match look {
                    Look::NoMachines(text) => text,
                    _ => "Windows did not leave WSL2 in this computer. Its updates, in Settings, can have what is missing.".into(),
                });
            }
            if !pressed {
                return Ok(Now::First);
            }
            show(Now::Installing);
            self.as_administrator(WSL, &["--install", "--no-distribution"])?;
            look = self.find(true, was_cut, show)?;
            if matches!(look, Look::NoWsl) {
                self.as_administrator(WSL, &["--update"])?;
                look = self.find(true, was_cut, show)?;
            }
            if matches!(look, Look::NoWsl | Look::NoMachines(_)) {
                self.write_step(RESTART)?;
                return Ok(Now::Restart);
            }
        }
        match look {
            Look::New => self.update()?,
            Look::Linux(version) => {
                self.forget_step()?; // from here it can have data
                if version != self.version()? {
                    show(Now::Updating);
                    self.update()?;
                }
            }
            Look::NoMachines(text) | Look::Other(text) => return Err(text),
            Look::NoLinux | Look::NoWsl => return Ok(Now::First),
        }
        self.ready()?;
        Ok(Now::Ready)
    }

    /// `was_cut` says that the one of the run before did not end, and only then what it left can be taken away: guri never opened in it.
    fn import(&self, was_cut: bool) -> Result<(), String> {
        let disk = self.own.join("ext4.vhdx");
        if !was_cut && disk.exists() {
            return Err(format!("There is a disk of guri that Windows does not know, and it can have your messages: {}\nThe README of guri says how to bring it back.", disk.display()));
        }
        self.write_step(IMPORT)?;
        let (own, tar) = (self.own.to_string_lossy(), self.tar.to_string_lossy());
        let args = ["--import", LINUX, &own, &tar, "--version", "2"];
        let mut done = self.wsl(&args);
        // Here the code says that it is registered and not whole. When a Linux opens it says it also of a good one that is busy.
        if was_cut && done.as_ref().is_err_and(|text| text.contains("E_ILLEGAL_STATE_CHANGE")) {
            self.wsl(&["--unregister", LINUX])?;
            self.write_step(IMPORT)?; // the folder can go with it
            done = self.wsl(&args);
        }
        self.forget_step()?;
        done.map(|_| ())
    }

    /// Writes only the programs. The version goes at the end, so one that is cut is done again.
    fn update(&self) -> Result<(), String> {
        let tar = File::open(&self.tar).map_err(|error| format!("{}: {error}", self.tar.display()))?;
        self.root(&["flock", "/home/guri", "tar", "-xzC", "/", "usr/local"], tar)?;
        self.ready()?;
        self.root(&["tee", "/etc/guri-id"], self.version()?.as_bytes())?;
        self.wsl(&["--terminate", LINUX]).map(|_| ()) // it reads its wsl.conf when it starts
    }

    fn ready(&self) -> Result<String, String> {
        self.root(&["/usr/local/bin/guri-ready"], format!("{}\n", inside(&self.downloads.to_string_lossy())).as_bytes())
    }

    /// The gateway, which speaks with the window by its pipes.
    pub fn open(&self) -> Command {
        let mut command = self.command(WSL);
        command.args(["-d", LINUX, "--cd", "~", "--exec", "/usr/local/bin/guri-open"]);
        command
    }

    /// Restarts the computer, and then Windows opens `program`.
    pub fn restart(&self, program: &Path, into_firmware: bool) -> Result<String, String> {
        self.run("reg.exe", &["add", RUN, "/v", "guri", "/t", "REG_SZ", "/d", &format!("\"{}\"", program.display()), "/f"], io::empty())?;
        if into_firmware { self.as_administrator("shutdown.exe", &["/r", "/fw", "/t", "0"]) } else { self.run("shutdown.exe", &["/r", "/t", "0"], io::empty()) }
    }

    /// It opened, so Windows does not open it any more.
    pub fn opened(&self) {
        let _ = self.run("reg.exe", &["delete", RUN, "/v", "guri", "/f"], io::empty()); // it is almost never there
    }

    /// With all that the person has in it.
    pub fn delete(&self) -> Result<String, String> {
        self.wsl(&["--unregister", LINUX])
    }
}
