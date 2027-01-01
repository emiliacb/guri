# desktop

guri in a window of its own, with the menus, the shortcuts and the notifications of the system. It is drawn with [Rune](https://github.com/anomalyco/rune), and nothing else in guri needs it.

The app of the [releases](https://github.com/emiliacb/guri/releases/latest) has it built, with guri inside: it uses the gateway of this computer, and opens one if there is none, which closes with it. `.github/workflows/app.yml` builds it for macOS, Linux and Windows 11, and makes the release when somebody pushes a tag like `v0.1.0`. On a Linux with X11 it needs `libxkbcommon-x11-0`.

From the source it is built once, with Rust: without it, `guri desktop` says the command. A page of the wiki has Live preview on a Mac with Apple silicon, the only one with a library in `rubric/lib`. On other computers it has Source and Preview. There an address in a page is only a link, and so is a picture of a site in SVG or AVIF in a message, because only a Mac has what reads them. It keeps your session in the keychain, and `guri desktop --url http://server:4821` opens it against another computer.

In a workspace that is in another computer, Use this computer, in Computers of its settings, lets your agents run commands here while the window is open, and the ones of everybody who is not a guest if you are the owner of that guri. Each workspace has its own, and turning it off, logging out or leaving the workspace takes the computer away from it.

What you say is written in the field as in the page, and plugins/voice says how. macOS asks the first time if guri can use the microphone. Windows does not ask, and can have it off for all the desktop apps. In Linux it comes from PulseAudio, PipeWire or ALSA.

## In Windows

Only the window runs in Windows 11. The rest of guri is in a Linux of its own, called `guri-desktop`, in the WSL2 that Windows brings: the first time it asks with a button, and then it installs what is missing and can need a restart. It changes no other Linux that you have. The commands of its agents run in a machine inside that Linux, which needs virtualization inside virtualization: without it the agents answer and run nothing, and Computers, in the settings, says why. It does not work yet with an Arm processor.

- **Windows says that it protected your PC.** The app is not signed: More info, Run anyway. Smart App Control, which some new computers have on, does not let it open at all.
- **Your data** is in `%LOCALAPPDATA%\guri`. Uninstall asks whether to delete it too. `wsl --export guri-desktop guri.tar` makes a copy of it, with guri closed.
- **It says that there is a disk that Windows does not know.** Copy `ext4.vhdx` of that folder to another one, and `wsl --import-in-place guri-desktop <the path of the copy>` brings it back.
- **The login with another service does not come back.** The browser of Windows comes back to guri by the localhost that WSL passes to Linux: look at `localhostForwarding` in `.wslconfig`. The page is at http://127.0.0.1:4821 the same way.
- **Docker Desktop** uses the default Linux, which is the one of guri if there is no other: `wsl --set-default` changes it.
- To take WSL2 out too: `wsl --uninstall`, if nothing else uses it.

`src/wsl.rs` has the steps, and `linux/` what its Linux is made of. Debian is never updated in one that is installed: what a later version needs goes in `/usr/local`.

## Is it like the page?

`bun tests/same/run.js` compares it with the page, element by element, in each state, in light and in dark, or only in the ones that have a text in their name: `bun tests/same/run.js "the wiki"`. `PICTURES=<folder> bun test tests/same` does it at each instant of what moves. Both need a Mac with Chrome and the window built from the same code, and nothing else can build it at the same time. In `dist/same`, or in the folder `PICTURES`, are the page, the window and the difference side by side for each one that differs, and `differs.txt` has the list. `tests/same/same.js` has the limits and what is known to differ.
