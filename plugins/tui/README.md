# tui

guri in the terminal: `guri tui`, or `guri tui --url https://guri.example.com` against another computer. `?` with nothing written shows all the keys.

- The main key is always Ctrl or Option, because Cmd does not arrive to a terminal
- What is new is told as each terminal can, or with its bell. Inside tmux, `set -g focus-events on` lets guri know if you are looking, or it tells you what you are already reading
