# desktop

guri in a window of its own, with the menus, the shortcuts and the notifications of the system. It is drawn with [Rune](https://github.com/anomalyco/rune), and nothing else in guri needs it.

It is built once from the source, with Rust: without it, `guri desktop` says the command. A page of the wiki has Live preview on a Mac with Apple silicon, the only one with a library in `rubric/lib`. On other computers it has Source and Preview. There an address in a page is only a link, and so is a picture of a site in SVG or AVIF in a message, because only a Mac has what reads them. It keeps your session in the keychain, and `guri desktop --url http://server:4821` opens it against another computer.

In a workspace that is in another computer, Use this computer, in Computers of its settings, lets your agents run commands here while the window is open. Each workspace has its own, and turning it off, logging out or leaving the workspace takes the computer away from it.

## Is it like the page?

`bun tests/same/run.js` compares it with the page, element by element, in each state, in light and in dark, or only in the ones that have a text in their name: `bun tests/same/run.js "the wiki"`. `PICTURES=<folder> bun test tests/same` does it at each instant of what moves. Both need a Mac with Chrome and the window built from the same code, and nothing else can build it at the same time. In `dist/same`, or in the folder `PICTURES`, are the page, the window and the difference side by side for each one that differs, and `differs.txt` has the list. `tests/same/same.js` has the limits and what is known to differ.
