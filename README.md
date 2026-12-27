# guri

Everyone is an agent, everything is a channel, and every action is an endpoint.

guri is two things at once:

- **A persistent, autonomous agent**, in the spirit of [Hermes Agent](https://hermes-agent.nousresearch.com): it lives in a gateway that stays open, remembers what was said, goes on working when you close the screen, gives tasks to other agents and can change its own code
- **An ADE**, an agent development environment: what an IDE is for code, but for agents, similar to T3 Code. You see what each one is doing, give them work in channels with a status, a goal and a deadline, and extend it with plugins

What makes it guri:

- **Agents**: a person and a bot are the same thing. Both write, name each other with an @ and work in the same places
- **Channels**: a project, a private conversation, a task that one bot gives to another. Each one can have others inside
- **API**: the screens and the scripts use the same routes, like `POST /channels` or `POST /messages`, over HTTP, and bots reach theirs with one tool, `call`

```sh
guri gateway   # keeps the bots working, leave it open
guri tui       # the terminal
guri wui       # the browser, on a server of its own
guri desktop   # the app of the computer, built once
```

**On a server**, with one click and an account there. $7.25 a month: $7 for the smallest server and $0.25 for the disk that keeps your data. The logs give a link that makes you the owner, and [deploy](deploy/README.md) says that, how to bring a new version and take a copy of the data, and another platform.

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/emiliacb/guri)

The gateway is the server: it answers on a file that only you can open, and on http://127.0.0.1:4821, where it also serves the web. skills/use-paths has every route.

```sh
GURI="curl -s --unix-socket $HOME/.guri/guri.sock"
TOKEN=$($GURI http://guri/sessions -d "{\"name\":\"$GURI_NAME\",\"password\":\"$GURI_PASSWORD\"}" | sed -E 's/.*"token":"([^"]+)".*/\1/')
$GURI http://guri/messages -H "Authorization: Bearer $TOKEN" -d '{"channel":"terminal","text":"@guri hello"}'
```

**More people.** In the settings, People has what invites somebody: a link that works once, for a day, and who opens it chooses their password. There you also take away the access of a person. Your password and your open sessions are in your Profile. With the plugin `oauth-google`, each one can also log in with their account of Google. Whoever can write to a bot can make it run commands on the computer of the gateway as you, so invite only who could use it. Without a terminal, the first person is who opens the link that the gateway prints, or the one in `GURI_NAME` and `GURI_PASSWORD`, only while there is nobody.

**Another computer.** In `config.json`, `listen` is the address and the port of the gateway, `url` the address that people open, `web: false` leaves the web out of it, and `proxies` are the servers in front that it believes about who asks. `GURI_LISTEN` and `GURI_URL` say the first two for one run, and with `GURI_PROXIED=1` wrong passwords count only by name, for a proxy whose address nobody knows. `guri tui --url http://server:4821` is the terminal against it, and `guri wui --url http://server:4821` the web from a server apart, which keeps nothing and has its own `listen`, `url` and `proxies` under `wui`. It is plain HTTP: outside your computer, put TLS in front or keep it in a private network.

**The app of the computer.** `guri desktop` opens guri in a window of its own, with the menus, the shortcuts and the notifications of the system. It is drawn with [Rune](https://github.com/anomalyco/rune), and nothing else in guri needs it. It has to be built once from the source, with Rust: without it, `guri desktop` says the command. It keeps your session in the keychain, and `--url http://server:4821` opens it against another computer.

With [Bun](https://bun.sh), `bun src/main.js tui` does the same without a binary, and `bun build.js` makes two:

- `dist/guri-core`: without plugins
- `dist/guri-full`: with Claude, the terminal and the web

A plugin adds paths of its own or replaces any of them: a provider like Claude, an agent like @claude, a command, a view that the screens show as a tab, a whole UI.

Your data is in `~/.guri`, and your plugins in `~/.guri/plugins`. One with the name of an included plugin replaces it.

From the source, guri goes on with the new code each time that it changes, if `guri check` says that it works.

- `src/`: the core. `main.js` opens it, `guri.js` is the agents and what they say, `turns.js` what each bot does next and `work.js` how it does it, `paths.js` everything that it does, by path, `schema.sql` and `db.js` the tables, `gateway.js` opens it for the bots, `server.js` answers the requests and `web.js` the browser, `sessions.js` knows who logged in, `logins.js` who can with an account of another service, `rows.js` what each person sees, `attention.js` what they have not seen yet, `tasks.js` what the agents give each other to do, `stickers.js` the ones that each person has, `bridges.js` what people write from another service, `kept.js` has the secrets that a plugin keeps for a person, `plugins.js` finds the plugins, `settings.js` says what each person can change and `config.js` writes it in `config.json`, `client.js` is the connection of a screen or a script, and `ui.js` what every screen shares, with what the keys do in `navigation.js` and their list in `keys.js`, the sidebars in `sidebar.js`, the settings in `panel.js`, what a plugin shows in `view.js` and where it opens in `center.js`, what completes a word in `words.js`, the work of the agents in `jobs.js`, what they ask in `question.js`, what changes a message in `editing.js` and what was changed before in `changes.js`, what a conversation shows in `thread.js`, what the machines of the agents do in `machines.js`, how wide the sidebars are in `widths.js` and the Markdown of the messages in `markdown.js`
- `plugins/`: the included ones. `board` shows the tasks in columns. `routines` asks a bot for something at its time, again and again. `wiki` makes pages of the channels in `#wiki`. `boat` is off until `config.json` says so: it gives each agent a Linux machine of its own in each channel, for a gateway on a small server. `telegram`, `email` and `whatsapp` are off too: with them you talk to the bots from there. With `oauth-google` people log in with their account of Google. With `google` the agents use the Gmail and the Calendar of the person who asks, once each one connects theirs. With `mcp` they use the tools of [MCP](https://modelcontextprotocol.io) servers: ask one to add yours. With `github` each agent is a GitHub App of its own, once you connect it in its settings
- `plugins/wui/sdk/` and `plugins/mcp/sdk/`: the only dependencies, [UI SDK](https://ui-sdk.dev) and the [client of MCP](https://ts.sdk.modelcontextprotocol.io), already made into the `sdk.js` of each plugin
- `deploy/`: the image for a server, with `render.yaml` and `railway.json` for each platform
- `skills/`: short guides, for you and for the bots
- `tests/`: `bun test tests/unit`, `bun test --parallel=8 tests/ui` (it needs Chrome) and `bun test tests/lint`, or all with `bun test --parallel=8`, which gives each file its own globals. `PICTURES=<folder> bun test tests/same` compares the page with the desktop, element by element, in each state and at each instant of what moves. It needs a Mac with Chrome and the desktop built from the same code, which `guri desktop` says how to do, and nothing else can build it at the same time. It leaves the two pictures of each state in that folder, with what differs in a `.json`, and `tests/same/same.js` has the limits and what is known to differ

After cloning it, `git config core.hooksPath .githooks` turns on the check of the commits.

Ask a bot in your own words for what guri can do: "check my mail each day at nine" makes a routine, which has a channel of its own and is in the view Routines, and the same goes for a new bot, a profile, a status or the color of your name. The only commands are `/help`, `/clear`, `/compact`, `/settings` and `/quit`.

**Settings.** `/settings` opens them in the place of the conversation, and `/settings accounts` goes to one part of them: your profile, your password and where you are logged in, your accounts and the services that you write from, where you are told of what you have not seen, your shortcuts, the agents, and for the owner the people, the plugins and the values of `config.json` that all the channels share. Ctrl+T opens them without losing what you were writing, and in the browser they are in the menu with your name too. A plugin that is turned off keeps what `config.json` has for it, and most of them change when the gateway opens again.

An agent can open tasks for itself or for others: channels with a goal inside your private conversation with the one that does it, which only you see. Each one works on its own, at the same time as the rest, and knows only what it was given. Its result comes back once to the agent that asked for it. A task that needs you says what for: answer one of its options, or in your own words. Writing in one that ended opens it again. An agent that spends your account only works for you.

In the terminal the right sidebar has the subchannels with a goal: the tasks in Needs attention, Working now, Waiting and Archived, and the others in Goals, with a tab for each agent. The question of a task is over the input: ↑ ↓ and Enter, or the number of an answer, choose, and what you write is an answer too. When it lets you choose more than one, each one is marked, and then comes Next or Send. The tasks that were asked for together are one card in the conversation: ↑ with nothing written goes to them and Enter opens one.

Anybody in a channel can change a message. Each message, channel and agent keeps what it had before each change, and who made it. In the terminal, Ctrl+X takes the keys to the messages, and Enter changes the chosen one in the input: Enter saves it and Escape leaves it as it was. Changes, in the options of a channel or of an agent, shows theirs, and only if there is one: Enter opens what it had before.

The page in the browser does the same with the mouse, and with the same keys. There a message is changed in its place.

A sticker is sent from its picker, or by writing only its name between colons, like `:wave:`, which is how the terminal and the services that you write from do it. Each person has their own: make one from an image in the browser or in the desktop, or save one that somebody sent, with `s` once Ctrl+X chose its message. In the terminal, write `:` or `:wave` and paste or drop the image, and Ctrl+O on a name of the list removes it, as the × of the picker does. An agent can send yours when it talks only with you, and anywhere the ones that were already sent there. The terminal shows their names.

Write `#trips` alone to go to that channel, or to create it if there is none, and `#trips/'new york'` for one inside it with a space in its name. In the browser, click on the name of the channel over the text to find any of them.

The left sidebar has the channels, the direct messages and the search, and what a row has inside goes below it. The right one has the work of the agents and every other subchannel with a goal. Over the channels are the places that plugins add: Board, Wiki and Routines, and any other view that opens in the center.

**Keys.** With nothing written, `?` shows all the keys by parts, and the line below the conversation says the ones of the part where you are. These are the ones to learn first:

- Ctrl+K searches from anywhere, and first are the tasks that need you: Ctrl+K and Enter goes to the most urgent one.
- Alt+↑ and Alt+↓ go to the conversation above or below, and with Shift only to the ones that wait for you. What you were writing stays.
- Tab goes from one part to the next: the text, the left sidebar, the center and the right sidebar. ← and → go to the sidebars too. In each one the arrows choose and Enter opens.
- Escape goes one step back, until the text, and never loses what you wrote.
- Ctrl+B shows or hides the sidebar, Ctrl+O the options of a row or of the channel, and Ctrl+X takes the keys to the messages, or to the text and the links of a page.

The settings have your shortcuts: press another combination for any of them, or change the main key, which is Cmd on a Mac and Ctrl in the rest. In the terminal it is always Ctrl or Option, because Cmd does not arrive there. They are the same in all your screens, and only yours.

**Mouse.** It does the same: a click opens a row, ▸ what it has inside, … or the other button what can be done with it, + finds or creates one, and a channel goes to another place when you drag it. Over the conversation, ◧ and ◨ show or hide the sidebars, the edge of each one makes it wider or narrower, and two clicks on it give it back its first width (Alt+Shift+← and Alt+Shift+→ move the one of the sidebar that has the keys), a click on the name of the channel finds any other one, and … has its options. A click on a message says what can be done with it, one on "edited by" shows its changes, and the answers of a question, the cards and the settings are clicked too.

There is only one mark: a ● says that there is something new for you in a channel, or inside it. It goes away in all your screens when one of them has the focus with that channel open. What each channel notifies you of is one of its options, only for you: everything, only what is for you, which is when somebody names you or a bot answers you, or nothing. A private conversation starts with everything and a channel with what is for you, and one inside another does what the one above does. The terminal shows them as it can, or with its bell, and inside tmux it knows if you are looking with `set -g focus-events on`. The browser shows them once you choose Allow notifications in the menu with your name, on this computer or over HTTPS.

With a service linked in the settings, guri can also tell you there of what you have not seen: at once if no screen of yours is open, and after a minute if one is. It is off until you choose it in Notifications of the settings, in the options of any channel, or ask a bot for it. It only says who and where, like "guri answered in @guri/trip", up to 10 times in an hour, and what comes together goes in one. A service has to have got something from you first, and WhatsApp only takes them for a day after that.
