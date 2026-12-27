# blood-browser

A browser for the agents, [Blood Browser](https://bloodbrowser.context.dev). Ask an agent to read a page, or to click and write in one. The owner turns it on with `"plugins": { "blood-browser": {} }` in `config.json`.

It runs where the commands of the agent run. The first time that an agent uses it there, its official installer puts version v0.1.6 in `~/.local/bin`, without sudo, after checking it against its SHA-256. The installer runs only if it is the file that the plugin has the SHA-256 of. If there is already a `blood-browser` there or in `PATH`, that one is used.

It works on Linux, x86-64 with AVX2 or Arm64, with glibc 2.28 or later, and on a Mac with Apple silicon and macOS 15 or later. It needs `curl`.

Each use starts a new browser, so it keeps no session.
