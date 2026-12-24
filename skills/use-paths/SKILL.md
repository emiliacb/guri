---
name: use-paths
description: Do from a script or from a plugin anything that guri does, by its path
---

Everything that guri does is a path that takes one object. From outside, the gateway has to be open:

```js
import { homedir } from "node:os";
import { connect } from "/path/to/ui.js"; // src/ui.js of the project, or ~/.guri/included/src/ui.js with the binary

const { call, close } = await connect(`ws+unix://${homedir()}/.guri/guri.sock`, (event, data) => {}); // view/changed has the messages
await call("session/open", { name: process.env.GURI_NAME, password: process.env.GURI_PASSWORD });
await call("status/edit", { name: "doing", key: "d" });
const { join } = await call("channel/create", { channel: "trip" });
await call("channel/edit", { channel: join, status: "doing", deadline: "2027-01-31" });
close();
```

Who asks is who logged in, never something in the input, and each path checks what they can do. Never ask for the password in a chat: the person sets it in the environment. Inside a plugin there is no connection: its functions get `call(path, input)`, which runs any path, as skills/make-plugin says.

`path/list` returns every path that there is now, also the ones of the plugins, with its `path`, `by`, `as`, `params`, `help` and `plugin`. A bot gets the same with the tool help, or with `call`. `under` leaves only the ones that start with it. These are the ones of the core, with more detail:

| Path | Who | Input, and its name as a /command and a tool |
|---|---|---|
| path/list | guest, person, bot | under. Before logging in, only the ones of a UI. /help |
| session/open | guest | name, password |
| view/open | person | channel, or null for none. Its messages arrive in the event view/changed |
| message/send | person, bot | channel, text. From a person, a text that starts with / is a command. From a bot it is a task for the bot there |
| message/take | person | id. Takes back a message of theirs that no bot has read, and returns its text |
| turn/stop | person | channel. Stops what the bots do there |
| path/call | bot | path, and input as JSON. The tool call: any path that says bot here |
| image/attach | person | data, in base64. Returns the mark that names it in a message |
| account/connect | person | model, and secret, or null to remove it |
| view/refresh | code | path. What that view returns changed: the event view/refresh says it to every screen |
| channel/enter | person | channel |
| channel/join, channel/create | person, bot | channel. /join, /create. A bot creates it in its own name, and the screen goes there only with move |
| channel/list | bot | Nothing. The channels with what they have, and the statuses |
| channel/edit | person, bot | channel, and any of status, goal, description, deadline, before. /channel field value |
| channel/rename | person, bot | name, the new last part, and channel. /rename |
| status/edit | person, bot | name, and any of pinned, collapsed, key, rename, remove, before. /status name change |
| bridge/link, bridge/unlink | person | bridge. /link gives the code to send from that service, or without a name what is linked. /unlink |
| agent/create | person, bot | name, model for a bot, and profile. /agent |
| agent/profile | person, bot | name, and profile to change it. A person only changes their own, and anybody the one of a bot. /profile |
| agent/model, agent/color | person, bot | model, color. /model, /color |
| agent/forget, agent/compact | person, bot | Only as /clear and /compact, in the channel |
| config/show | person, bot | /config |
| routine/edit | person, bot | first, in UTC, every and text, to write that text at that time in a new channel inside routines. stop, the number of one, or nothing to see them. /routine 09:00 1d check the mail, /routine stop 12 |
| session/quit | person, bot | /quit |
| message/read, message/recall, bash/run | bot | channel, words, command. The tools read, recall and bash |
| program/run | code | command, env, input, seconds, maxChars, home. Every program that runs for a bot, and what bash/run uses |
| agent/wake, agent/place | code | A bot starts a turn, and what it has to know of where it runs |
| model/ask | code | model, system, messages, tools, effort, maxTokens, seconds. The next step, from the provider or the agent that has the model |
| provider/<name>/ask, agent/<name>/ask | code | The same, with its key or the account of who asks |
| provider/<name>/account, agent/<name>/account | code | text. Returns the account as it is saved |
| bridge/<name>/open, /send, /typing | code | What connects another service, as skills/make-plugin says |
| <ui>/ui/open and the rest of a UI | code | They run in the screen, not in the gateway |

A person reaches a path from a screen, or by its name as a /command. A bot uses some as tools, and `call` with any that it can reach. The ones of code spend or give a key or an account, so only guri and the plugins run them.

A channel can be its id, its path, or @name for the private conversation with that agent, and it is the one on the screen if there is none. What moves the screen returns the id of the channel in `join`: keep that one, because the path can change. In a private conversation the status is the one of the agent. `before` is the one it goes above, or null for the end.

The events come on their own: view/changed, with all that a screen shows, view/refresh, with the path of a view that has to be asked for again, channel/move, notice/show and session/quit. The paths of the core are in src/paths.js: a new one goes there, or in a plugin.
