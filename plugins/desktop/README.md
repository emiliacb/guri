# desktop

guri in a window of its own, with the menus, the shortcuts and the notifications of the system. It is drawn with [Rune](https://github.com/anomalyco/rune), and nothing else in guri needs it.

The app of the [releases](https://github.com/emiliacb/guri/releases/latest) has it built, with guri inside: it uses the gateway of this computer, and opens one if there is none, which closes with it. `.github/workflows/app.yml` builds it for macOS and Linux, and makes the release when somebody pushes a tag like `v0.1.0`. On a Linux with X11 it needs `libxkbcommon-x11-0`. There is none for Windows, where guri does not run.

From the source it is built once, with Rust: without it, `guri desktop` says the command. A page of the wiki has Live preview on a Mac with Apple silicon, the only one with a library in `rubric/lib`. On other computers it has Source and Preview. There an address in a page is only a link, and so is a picture of a site in SVG or AVIF in a message, because only a Mac has what reads them. It keeps your session in the keychain, and `guri desktop --url http://server:4821` opens it against another computer.

In a workspace that is in another computer, Use this computer, in Computers of its settings, lets your agents run commands here while the window is open. Each workspace has its own, and turning it off, logging out or leaving the workspace takes the computer away from it.

What you say is written in the field as in the page, and plugins/voice says how. macOS and Windows ask the first time if guri can use the microphone. In Linux it comes from PulseAudio, PipeWire or ALSA.

## Is it like the page?

`bun tests/same/run.js` compares it with the page, element by element, in each state, in light and in dark, or only in the ones that have a text in their name: `bun tests/same/run.js "the wiki"`. `PICTURES=<folder> bun test tests/same` does it at each instant of what moves. Both need a Mac with Chrome and the window built from the same code, and nothing else can build it at the same time. In `dist/same`, or in the folder `PICTURES`, are the page, the window and the difference side by side for each one that differs, and `differs.txt` has the list. `tests/same/same.js` has the limits and what is known to differ.
