# guri

Everyone is an agent, everything is a channel, and every action is an endpoint.

- **Agents**: a person and a bot are the same thing. Both write, name each other with an @ and work in the same places
- **Channels**: a project, a private conversation, a task that one bot gives to another. Each one can have others inside
- **API**: the screens and the scripts use the same paths, like `channel/create` or `message/send`, and bots reach theirs with one tool, `call`

```sh
guri gateway   # keeps the bots working, leave it open
guri tui       # the terminal
guri wui       # the browser
```

With [Bun](https://bun.sh), `bun src/main.js tui` does the same without a binary, and `bun build.js` makes two:

- `dist/guri-core`: without plugins
- `dist/guri-full`: with Claude, the terminal and the web

A plugin adds paths of its own or replaces any of them: a provider like Claude, an agent like @claude, a command, a whole UI.

Your data is in `~/.guri`, and your plugins in `~/.guri/plugins`. One with the name of an included plugin replaces it.

From the source, guri goes on with the new code each time that it changes, if `guri check` says that it works.

- `src/`: the core. `main.js` opens it, `guri.js` is the bots, `paths.js` everything that it does, by path, `schema.sql` and `db.js` the tables, `gateway.js` the connections, `bridges.js` what people write from another service, `plugins.js` finds the plugins and `ui.js` is what every screen shares
- `plugins/`: the included ones. `boat` is off until `config.json` says so: it gives each agent a Linux machine of its own, for a gateway on a small server. `whatsapp`, also off, is to talk with the bots from there: read its README first, because Meta does not allow it everywhere
- `skills/`: short guides, for you and for the bots
- `tests/`: `bun test tests/unit`, `bun test tests/ui` (it needs Chrome) and `bun test tests/lint`, or all with `bun test`

After cloning it, `git config core.hooksPath .githooks` turns on the check of the commits.

Write `/help` inside to see the commands.
