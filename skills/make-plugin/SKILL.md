---
name: make-plugin
description: Add a provider, an agent, a path of your own or a UI to guri, or replace what any path does, with a plugin
---

A plugin is a folder with `<name>.js` and `plugin.json`, and guri works the same without it. **Make it in `~/.guri/drafts/<name>/`**, where nothing runs it. When it is ready, tell the person: the owner of guri finds it in the settings, in Plugins, reads what it does and says **Use it**. Only then does its folder go to `~/.guri/plugins/<name>/`, from where guri reads it. If it does not load, it goes back and they see the error.

To change one that is already used, copy its folder to `drafts` with the same name and edit the copy: it is another yes, and the one of before comes back to `drafts`. If there is one with that name there, move it aside before, like to `drafts/<name>.1`: guri does not read a name with a dot. If your commands run in another machine and not in the one of the gateway, you have no such folders: do the same with `call`. `PATCH /drafts/:name/files` writes the files, and with `copy` it starts from a copy of the plugin that is used, and `GET /drafts/:name/files` reads them. Only the owner can ask for it there.

**Take it away** in the same place stops using it. Never write in `~/.guri/plugins/` for somebody else, and never ask them for a yes before you say what the plugin does and which paths it replaces.

Everything that guri does is a path, like `PATCH /channels/:channel`: skills/use-paths has them all. `plugin.json` says which function of the plugin does each path, and a plugin can have any number of them, of any kind. Each one needs a `help`, one short sentence that says what it does, and its `params`, so `GET /paths` has them all. One that replaces another keeps what it had. `echo/plugin.json`:

```json
{
  "provider/echo/ask": { "function": "ask", "help": "says how much it read", "models": ["echo"] },
  "agent/parrot/ask": { "function": "ask", "help": "the same, as an agent", "color": "#22aa66" },
  "POST /dice/rolls": { "function": "roll", "by": "person bot", "slash": "roll", "as": "roll", "help": "roll a die", "params": ["sides?"] },
  "GET /dice": { "function": "rolls", "by": "person", "help": "the dice that were rolled", "view": "Dice" },
  "PATCH /channels/:channel": "rename",
  "lines/ui/open": { "function": "open", "help": "opens a UI that prints lines" }
}
```

`echo/echo.js`:

```js
import { connect } from "guri/ui";

/** @type {import("guri").Ask} */
export async function ask({ messages }) {
  return { content: [{ type: "text", text: `I read ${messages.length} messages` }], stop: "end_turn" };
}

const rolled = [];

export function roll({ sides = 6 }, { person, call }) {
  const title = `${person} got a ${1 + Math.floor(Math.random() * sides)}`;
  rolled.unshift({ id: rolled.length, title, status: "rolled" });
  call("view/refresh", { path: "GET /dice" });
  return title;
}

export const rolls = () => ({ rows: [{ id: "new", title: "Roll a die", actions: [{ title: "roll it", path: "POST /dice/rolls" }] }, ...rolled] });

export function rename(input, { before }) {
  if (input.name?.length < 3) throw new Error("that name is too short");
  return before(input);
}

export async function open({ url, unix, openTerminal }) {
  const { ask } = openTerminal();
  const { call, listen } = connect({ url, unix });
  await call("POST /sessions", { name: await ask("Username: "), password: await ask("Password: ", true) });
  const { join } = await call("GET /channels/:channel", { channel: "@parrot" });
  const print = ({ channel, author, content }) => { if (channel === join && content) console.log(`${author}: ${content.text}`); };
  (await call("GET /messages", { channel: join })).forEach(print);
  await listen((event, data) => { if (event === "message") print(data); });
  for (;;) await call("POST /messages", { channel: join, text: await ask("") });
}
```

A function gets the input of the path and who asks: `person`, `bot`, `channel`, `owner`, the name of the first person, `url`, the address of the gateway for a browser if it has one, `call(path, input)` to run any other path for them, and `before(input)`, the path that it replaced. It returns a text, or an object with a `text`.

- **A provider** is `provider/<name>/ask`. It offers its `models`: a bot creates another one with any of them when a person asks for it, and guri calls the function for each of its steps. To use a tool, return a `tool_use` block with `stop: "tool_use"`: guri runs it and asks again. With `"key": { "name", "title", "url" }` guri asks for that API key when the gateway opens, keeps it in the keychain and passes it in `key`. `"secrets": ["NAME"]` keeps an environment variable away from the commands of the bots.
- **An agent** is `agent/<name>/ask`: @parrot is there the first time that the gateway opens with the plugin, and the function answers for it. Its model has its name, or the first of its `models`. If it is a program with tools of its own, add `agent/<name>/turn`: where each agent has its machine, guri runs the program there once for the whole turn, as `Whole` in src/guri.js says, and plugins/claude is an example.
- **The account of each person**, instead of a key: add next to `ask` a path `account`, like `"agent/parrot/account": { "function": "read", "help": "reads the account", "title": "Parrot", "command": "parrot login" }`. guri asks each person for theirs, the function gets what they pasted in `text` and returns the account or throws what is wrong, and each step gets in `account` the one of who asks. An error with `badAccount` makes guri ask for it again. plugins/claude is an example.
- **A secret of each person**, for a service that a path of yours uses: `call("secret/save", { name: "echo/<what>" })` asks for it, and the person writes it in their settings, in an option of type `secret` that a path of yours with `"settings": "accounts"` gives, whose `change` is `PUT /agents/:name/accounts/:model` with `echo/<what>` as the model. `call("secret/read", { name })` returns it, or nothing if it is missing, and `secret/save` with a `secret` keeps one that you got, or forgets it with null. When the person writes another one or takes it away there, your path `echo/forget`, if you have it, runs before with its `name`, like to end a login in the service. It is encrypted with the password of the person, so it can only be read after they log in: never write one in a message, in a file or in an error.
- **A path of your own**, like `POST /dice/rolls`. With a method its name is its route, and the gateway answers it over HTTP like the ones of the core: what the route names with a colon comes in the input with the rest. `by` says who reaches it from outside: a `person` from any screen or script, and with `slash` also by writing `/roll 20`; a `bot` with `call`, or with `as` as the tool `roll`; a `guest` before logging in; the `owner`, who is the first person. Without a method, like `dice/roll`, it is only a command and a tool. With `"direct": "roll sides?"` instead of `slash`, the screens ask for the route when a person writes `/roll 20` and show its `text` only to them, so the answer never stays in a channel. People have few /commands, because they can ask a bot for the rest: add one only for what a bot cannot do. Without `by` only the code of guri and of the plugins can run it: leave it out of anything that gives or spends a key or an account.
- **Something to show**, like `GET /dice`: with `"view": "Dice"`, its title, a route that a person can reach is a view. It returns plain data, `{ title?, rows }`, and each UI shows it as it wants: the plugin does not know any UI, and never names one. tui and wui make a tab of it. A row has an `id` that no other one has and a `title`, and it can have a `text`, a `status` that groups it, more rows in `inside`, and `actions`: `{ title, path, input?, key?, confirm? }`. Enter or a click does the first one and `key`, one character, any of them. It asks for that route for the person who is looking, so they have to be able to reach it, after asking what `confirm` says. With `"path": "GET /channels/:channel"` it takes them to the `channel` of its input. With `"chats": true` it is asked for again when a chat with a goal changes. When what it returns changes for another reason, run `view/refresh` with its path, but not from the view itself: it is asked for again by the screens where it is seen, and also after an action and when the person goes to another channel, which is in `channel`. Next to `view`, `icon` is the name of its icon, `"place": "center"` makes it a link over the channels that opens in the centre, `order` is a number, and `channel` the path of a channel that is only seen there. `"kind": "board"` returns `{ kind, columns: [{ title, cards }] }`, where a card can have an `image` or a `link` below its `note`, and `"kind": "pages"` `{ kind, pages, page }`, as `View` in src/guri.js says.
- **Something to change**, in the settings of every screen: a route with `"settings": "accounts"`, for each person, `"settings": "plugins"`, for the owner, or `"settings": "agent"`, which is asked for once for each agent, with its name in `agent`, and goes with the options of that agent, returns `{ title?, options }`, and only who its `by` lets reach it sees them. An option is `{ name, title, help?, type, value, change: { path, input?, field? } }`, and `Option` in src/settings.js says the types and what each one has. A screen changes it by asking for that path with `input` and the new value in `field`, so it has to be a route that the person can reach, and the path checks the value. The value of a secret only says whether there is one. After a change that nobody made in the settings, run `view/refresh` with `GET /settings`. What is of the plugin and not of a person can be in `plugins` of config.json: `call("config/save", { name, values })` keeps it there, and never a secret.
- **What it is**: `"about": { "title": "Echo", "help": "Says how much it read" }` in plugin.json is what the settings say of the plugin, next to its switch. `"fields": ["address", "folder"]` are the names that it reads of what `plugins` of config.json has for it, and guri tells the owner of any other one there. `"needs": ["address"]` are the ones that it must have before it can be turned on. If it replaces a path of the core, say in `"loses"`, in plain words, what happens to people when they turn it off: they read it before.
- **Replacing a path**: say it again. The last one wins, your plugins after the included ones, and it keeps what you do not say, like `by`.
- **A bridge**, to talk with the bots from another service: `bridge/<name>/open` and `bridge/<name>/send`. The gateway runs `open` once and it listens until `signal` ends. If it throws, guri opens it again after a while, or never if it is a `Fatal`. It gives what arrives to `receive({ id, from, name, text, images, to, refuse })` and waits for it: when it returns, the message is saved and the service can forget it. When it throws, the service has to give it again. `send({ to, text, id })` takes an answer there: it throws a `Fatal` only if that answer can never arrive, and with any other error guri sends it again, with the same `id`. If the service only takes messages for some hours after the person wrote, say how many in `hours`, next to `function`. The same `send` also takes there, with an `id` that starts with `away-`, that there is something new, to who asked for that. With `bridge/<name>/typing`, which gets `{ to }` and `signal`, it can show that a bot is on it.
  - **Whoever can write to a bot can run commands**, and `from` is all that says who writes: be sure of it, and give only what that person wrote now, in a place where only they are. For the rest, like what they forward, give `refuse` with the reason.
  - Give everything to `receive` and answer nothing yourself: guri knows who linked their account in the settings, and that /unlink ends it, tells them what is wrong, and says nothing to anybody else. `images` are functions that return base64, so what a stranger sends is never downloaded. `to` is anything that fits in JSON, and `from` if it is missing.
  - No error can have the key in its text: guri shows it.
- **Something that works on its own**: `service/<name>/open` is run once when the gateway opens. Every function gets `guri`, the program itself, in the object with `call`: only for what no path does, like writing a message with `guri.dispatch()` and waking the bots with `guri.pump()`. A field that guri does not know in a message is yours, and with `first` nobody answers it. plugins/routines is an example.
- **Another way to log in**: a route `POST /logins/<way>` with `"by": "guest person"` and `"login": "Title"`, and the screens offer it. The plugin only says which account of the service it is, by an id that never changes, and guri who comes in: only the person who linked it.
  - First it gets where to come back to, `at`, the address of a page, or `port`, of a terminal on 127.0.0.1, and returns the `url` for the browser and a `ticket`. Accept only an `at` that is in `guri.origins`, the addresses where the gateway answers a browser. From the callback take the browser to `/#login=<answer>` or to `http://127.0.0.1:<port>/?login=<answer>`.
  - Then it gets `ticket` and `answer`. For a guest return `call("login/open", { way, account, device })`, and for a person `call("login/link", { way, account, label })`. To link, it also gets the `password` at the start: give it to `call("login/check", { password })` before anything.
  - plugins/oauth-google is an example, with what has to be checked.
- **Something that is off until somebody wants it**: with `"when": "name"` the path is only there if `plugins` of config.json has `name`, even as `{}`, and the function gets that value in `settings`. Any plugin is off while it has `"enabled": false` there, whatever the rest says. It also gets `dir`, the folder of the data, and in `key` the one that the path asks for. In a key, `"env": "NAME"` is the variable that can have it, for a server without a keychain.
- **Something for the commands of the bots**, like a token that lasts an hour: replace `bash/env`, and return what `before()` gives with yours added, `{ env, secrets }`. It is asked for before each command, with who asks, wherever the commands run. The `secrets` are taken out of what a command prints, but the command can read them, so give only what can end soon. plugins/github is an example.
- **Another place to run the bots**: add a host, which people then choose next to where they write. `host/<name>/run` runs every program of a bot there, with a `title` for the screens, `"owner": true` if only the owner can use it, and a `key` if it needs one: without the key nobody can choose it. `host/<name>/place` tells the bot where it is, and `host/<name>/people` returns who can use it now, if it is not everybody: run `agent/machines/refresh` when it changes. The person who asks is `starter ?? person`. If it fails throw an error, and never run it in another place. `host/<name>/turn` is only needed for the whole agent to run there, and not only its commands: it gets a `command` and `heard`, runs it without a limit of time, calls `heard` with each line that it writes, ends it when `who.signal` does, and returns its `code` and its `errors`. That machine needs node. For one with bash, `scriptOf` of guri gives the text of a program and the one that ends it, `ranOf` what to return and `linesTo` the lines. If each bot has a machine that starts and stops, `host/<name>/wake` is called when a bot starts a turn and nothing waits for it, and `host/<name>/list` returns what all of them do, as `Machine` in src/rows.js says, and the screens say it to the person of each one: run `agent/machines/refresh` when it changes. The gateway also asks when it opens, so return what you know without asking the service for each one. plugins/boat and plugins/containers are examples.
- **A UI** is `<name>/ui/open`, and `guri lines` opens it. It gets `url` and `unix`, which say where the gateway is as `connect()` takes them, `openTerminal`, `image`, `settings`, which is what `plugins` of config.json has under its name, `plugins` and `state`, and returns the function that closes it: with it guri loads the UI again when its code changes, and `state` is what it keeps. The one above is made from scratch, with only the routes, and it never returns, so it has to be opened again. skills/use-paths says what `GET /events` sends. The views that there are come in its `view` rows, with their `path` and `title`: a UI asks for the ones that it wants to show, again after each event `refresh`, and `View` in src/guri.js says what they return. One for the browser says its page, like `"browser": "page.html"`: the gateway serves the files of its folder, and `guri <name>` can serve them from another computer with `serveWeb`, as plugins/wui does. To change a part of tui, wui or desktop, replace the whole plugin, as it says below.

Import guri with `"guri"` and `"guri/ui"`, or `"/ui.js"` in page.js.

guri reads every plugin.json when the gateway opens and each time that a screen does. From the source, the gateway opens again on its own when a plugin changes. With a binary, open it again. Which plugins are on only changes when the gateway opens.

**To replace a whole plugin that comes with guri**, like claude, or a whole screen, which is tui, wui or desktop, use its name: your folder is used instead of it. Copy all of it first to `~/.guri/drafts/`, from `~/.guri/included/plugins/` with the binary, or from `plugins/` in the project, and change only what the person asked for. Take it away in the settings to go back. If a screen does not open anymore, any other one has the settings, or move its folder out of `~/.guri/plugins/`.
