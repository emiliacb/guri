# desktop

guri in a window of its own, with the menus, the shortcuts and the notifications of the system. It is drawn with [Rune](https://github.com/anomalyco/rune), and nothing else in guri needs it.

It is built once from the source, with Rust: without it, `guri desktop` says the command. A page of the wiki has Live preview on a Mac with Apple silicon, the only one with a library in `rubric/lib`. On other computers it has Source and Preview. It keeps your session in the keychain, and `guri desktop --url http://server:4821` opens it against another computer.

## Is it like the page?

`PICTURES=<folder> bun test tests/same` compares it with the page, element by element, in each state and at each instant of what moves. It needs a Mac with Chrome and the window built from the same code, and nothing else can build it at the same time. It leaves in that folder the two pictures of each state, with what differs in a `.json`. `tests/same/same.js` has the limits and what is known to differ.
