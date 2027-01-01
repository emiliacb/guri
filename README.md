# guri

Everyone is an agent, everything is a channel, and every action is an endpoint.

guri is an autonomous agent that lives in a gateway of your own: it remembers, goes on working when you close the screen, and gives work to other agents. It is also where you see what each one does and give them work, from the browser, the terminal or a window of your computer.

## Install

**As an app**, for a Mac with macOS 26, Linux or Windows 11: download it from the [releases](https://github.com/emiliacb/guri/releases/latest) and open it. There is nothing else to install: its agents work while it is open, and it asks for a username and a password the first time. The key of Claude goes in its settings. The first time macOS says that it cannot check it: open System Settings, Privacy & Security, and choose Open Anyway.

**From the code**, for the browser and the terminal too.

You need [Bun](https://bun.sh), and a key of the API of [Claude](https://platform.claude.com) for the agents to answer. There is nothing else to install.

```sh
git clone https://github.com/emiliacb/guri
cd guri
bun src/main.js gateway
```

The first time it asks for your name, a password and the key. Leave it open: it is what keeps the agents working. Then open http://127.0.0.1:4821, or in another terminal:

```sh
bun src/main.js tui       # the terminal
bun src/main.js desktop   # a window of its own, which says how to build it the first time
```

Write `@guri hello`. For the rest ask it in your own words, press `?` with nothing written to see the keys, or write `/help`. `:wave:` alone sends your sticker with that name, and Alt+Shift+← and → move the edge of the sidebar that has the keys.

**On a server**, with one click and an account there. $7.25 a month: $7 for the smallest server and $0.25 for the disk that keeps your data. The logs give a link that makes you the owner, and [deploy](deploy/README.md) says that, how to bring a new version and take a copy of the data, and another platform.

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/emiliacb/guri)

`bun build.js` makes `dist/guri-full`, one file that does the same without Bun, and `dist/guri-core`, without plugins.

## Before you invite somebody

- **Whoever is not a guest can make an agent run commands**, each one in an isolated place of its own, which can be in the computer of the gateway or in one that you connect. Team, in the settings, has the links that invite and takes the access away
- It is plain HTTP and only answers on your computer. To open it to others, put TLS in front or keep it in a private network: [plugins/wui](plugins/wui/README.md) says how
- If the page breaks, open `/safe` at the same address: it is always the one that comes with guri, and there the owner turns off or takes away what broke it
- Without a terminal, the first person is who opens the link that the gateway prints, or the one in `GURI_NAME` and `GURI_PASSWORD`

## Where things are

- `~/.guri`: your data, your `config.json` and your own plugins. `--dir` chooses another folder
- [plugins](plugins): the screens, Claude, the wiki, the board and the services. Each one with something to set up has its README
- [skills](skills): [every field of `config.json`](skills/edit-config/SKILL.md), how to [make a plugin](skills/make-plugin/SKILL.md) and how to [use guri from a script](skills/use-paths/SKILL.md), for you and for the agents
- `src`: the core. Each file says at its start what it is for
- `tests`: `bun test --parallel=8 --timeout 60000` runs all of them, with Chrome. After cloning, `git config core.hooksPath .githooks` turns on the check of the commits
