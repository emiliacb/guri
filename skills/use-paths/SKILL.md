---
name: use-paths
description: Do from a script, from curl or from a plugin anything that guri does, by its path
---

Everything that guri does is a path that takes one object. The ones that can be asked for from outside are routes of the gateway, like `PATCH /channels/:channel`, over HTTP: on the file `~/.guri/guri.sock`, which only the user who started the gateway can open, and on `http://127.0.0.1:4821` when it serves the web. What a route names with a colon goes in the address, and the rest in the query of a GET or in a JSON body. The answer is JSON, and an error is `{ "error" }` with the status 400, 401, 403, 404, 409, 413 or 429.

```sh
GURI="curl -s --unix-socket $HOME/.guri/guri.sock" # or GURI="curl -s", with http://127.0.0.1:4821 instead of http://guri
TOKEN=$($GURI http://guri/sessions -d "{\"name\":\"$GURI_NAME\",\"password\":\"$GURI_PASSWORD\"}" | sed -E 's/.*"token":"([^"]+)".*/\1/')
$GURI http://guri/messages -H "Authorization: Bearer $TOKEN" -d '{"channel":"terminal","text":"@guri hello"}'
$GURI "http://guri/messages?channel=terminal" -H "Authorization: Bearer $TOKEN"
$GURI -N http://guri/events -H "Authorization: Bearer $TOKEN" # what changes, until you stop it
```

`POST /sessions` gives the token of a session, which says who asks in every other request, in `Authorization: Bearer` and never in an address. From JavaScript, `connect()` does the same and keeps the token:

```js
import { homedir } from "node:os";
import { connect } from "/path/to/client.js"; // src/client.js of the project, or ~/.guri/included/src/client.js with the binary

const { call } = connect({ unix: `${homedir()}/.guri/guri.sock` }); // or { url: "http://server:4821" }, for one on another computer
await call("POST /sessions", { name: process.env.GURI_NAME, password: process.env.GURI_PASSWORD });
await call("PUT /statuses/:name", { name: "doing" });
const { join } = await call("POST /channels", { channel: "trip" });
await call("PATCH /channels/:channel", { channel: join, status: "doing", deadline: "2027-01-31" });
await call("DELETE /sessions/:id", { id: "current" });
```

Who asks is who logged in, never something in the input, and each path says in `by` the lowest role that can use it: `anyone` who did not log in, `guest`, `member`, `admin` or `owner`. A `bot` does for a person only what their role lets them, and with only that word they have to be a member. Never ask for the password in a chat: the person sets it in the environment. Inside a plugin there is no connection: its functions get `call(path, input)`, which runs the paths of its `uses`, as the guide make-plugin says.

In a turn that runs in its machine, a bot has the same routes at `$GURI_URL`, with `Authorization: Bearer $GURI_TOKEN`, only until the turn ends. It acts as the bot, for the person of the turn, and reaches what says `bot` here, but for `path/call` and `bash/run`; one without a method is `POST /<its name>`. `GET /events` is not there.

`GET /paths` returns every path that there is now, also the ones of the plugins, with its `path`, `by`, `slash`, `as`, `params`, `help` and `plugin`. A bot gets the same with the tool help, or with `call`. `under` leaves only the ones that have it in their path. These have more detail here:

| Path | Who | Input, and how else it is reached |
|---|---|---|
| GET /paths | anyone, bot | under. Before logging in, and for a guest, only the ones that they can use. /help |
| GET /health | anyone | Nothing. The gateway is running, and its name if it has one |
| GET /name | anyone | Nothing. Only the name, if it has one. It is the only path that a page of another address can read |
| POST /sessions | anyone | name, password, and device, a name for where you are. Returns the token |
| GET /sessions | guest | Where they are logged in |
| DELETE /sessions/:id | guest | The id of one of theirs, `current` for this one, or `others` |
| PUT /sessions/current/password | guest | password. In a session that began without it, opens the accounts that they connected. Without it, a request that needs one answers 403 with `account.locked` |
| GET /sessions/current/push | guest | ui, the plugin of the screen, like `wui`. Whether this session is told of what is new while that screen is closed, in `on`, and the `key` that a browser needs for it |
| PUT /sessions/current/push | guest | ui, and to, where the browser is told. With `press: true` it begins now, and a screen says that only when the person asks for it. Without it, what this person had turned on goes on, also if another session of theirs had it. With `login: true` they just logged in there, and what anybody else had turned on there ends. With message, the screen has told them up to that one. Without to it ends. Returns `on` |
| DELETE /logins/:way | guest | Stops logging in with that service. Their other sessions are closed |
| POST /logins/<way> | anyone, member | Of a plugin, as the guide make-plugin says. Logs in with another service, or links it to who is logged in |
| POST /invites | admin | name, or nothing for somebody new, and role, `admin`, `member` or `guest`, below the one of who invites: a member without it. Returns the `code`, the `link` that carries it, and `expires`. It works once. Only the owner gives a new password to somebody who had one |
| POST /invites/read | anyone | code, of an invitation. `first`: there is no owner yet, and who uses it will be |
| PUT /owner | owner | name and password, the one of who asks. That person is the owner from then on, and who asks an admin. No plugin and no bot can |
| PUT /agents/:name/role | admin | role, as in an invitation, for somebody below who asks. It counts at once |
| PUT /agents/:name/password | anyone | password, with the code of an invitation, or with old, the one that they have. Their other sessions are closed, and the accounts that they log in with are taken away |
| DELETE /agents/:name/password | admin | That person, who is below who asks, cannot log in anymore, and what they linked ends |
| DELETE /channels/:channel/members/:name | admin | Takes somebody below who asks out of a channel, and of the ones inside it |
| GET /events | guest | The stream below |
| PUT /screens/:screen | guest | channel and message: what that screen has in front of them, while it has the focus, up to that message, which is not new anymore on any screen. Without a channel, nothing. The number is in `hello` |
| GET /messages | guest, bot | channel, and after or before an id, or q, some words. The last 500 that they can read, oldest first. `images` has the width and the height of the ones that its text names, `opens` is true in the first message of a chat, and `quote` who wrote the message that it answers and the start of what it says now, or only its id if it is not there or you cannot read it. For a bot: the last ones of a channel, as it reads them, or with q the old ones that have those words |
| POST /messages | guest, bot | channel, text, and from a person maybe host, where what it asks for runs: one of the `hosts` in their row of GET /agents. Also once, a whole number that you make for each message: if no answer came, send it again with the same one and it is not written twice. From a person, a text that starts with / is a command, and quote has the id of the message of that channel that it answers: if a bot wrote it, it answers. With quote and thread true it goes to a channel inside, which has the id of that message in `source` and is made with the first answer. In a private conversation it is a chat whose goal is that answer. From a bot, the bot there does what it says |
| PATCH /messages/:id | guest, bot | text, and in from how many versions it had when they read it, 1 without `edited`. It changes a message of anybody in a channel that they are in, or for a guest only their own. If there are more by now it is a 409 and nothing is saved. It wakes no bot and notifies nobody |
| GET /messages/:id/log | guest, bot | Each change of a message, oldest first: `at`, `by` and in `was` what the fields that changed had before |
| DELETE /messages/:id | guest | Deletes a message of theirs for everybody, and returns its text. With unread, only if no bot has read it. The first message of a chat stays |
| PUT /messages/:id/offer | member | accept, and to accept it the to and the goal that the person saw: with others it is a 409. A message with an `offer` offers a task: `to` who would do it, its `goal`, maybe its deadline in `until`, in milliseconds, and in `offered` the agent that offers it. With accept true it opens the chat and returns it in `join`. With false it is dismissed. Everybody there finds the `answer` in the offer, with `by`, `accepted` and the `channel` of the chat if they can read it. The second one to answer gets a 409, and so does who accepts it when who would do it, or who it is for, is not there anymore. It goes away before anybody answers it if the text of the message changes, which gets no other one, or if the author of the message turns off the plugin that offered it, or they or who it is for are not there anymore |
| message/offer | plugin, bot | message, to, goal of up to 200 characters, until. Offers a task on a message of the conversation where it is, which only a person there who is not a guest can accept. to is a person or an agent of it, and until a deadline in UTC, like 2027-01-31T18:00. In the private conversation of a bot with the person who asks, to can also be another person who is not a guest and whose access was not taken away, also one who has not come in yet: only who asks sees the offer, and if they accept it the chat opens in their name and the bot does not read it. The bot learns only if it was accepted or dismissed, which read says. An offer starts no turn, and at most 3 of bots wait for an answer in a channel. A bot can leave out message: it is then the one that it answers. A plugin only does it on the one that it hears |
| message/before | plugin | Nothing. The last messages of people before the one that it hears, written while their author had it on |
| message/<name>/heard | code | What a plugin does with each message that a person writes, as the guide make-plugin says |
| PUT /channels/:channel/hearers/:plugin | guest | on, true or false, for what they write. It is on until they turn it off, and the channels inside take that choice unless they have their own |
| DELETE /channels/:channel/turn | guest, bot | Stops what the bots do there |
| POST /images | guest | data, in base64. Returns the mark that names it in a message |
| GET /images/:name | guest | The image, if a message that they can read names it |
| GET /agents | guest | Everybody, with the account that each bot needs from them |
| POST /agents | admin, bot | name, model for a bot, and profile. The tool agent |
| PATCH /agents/:name | guest, bot | Any of profile, model, color, status, before. A person only changes their own profile, and an admin the profile, the model, the status and the place of a bot. Each one only changes their own color. An empty profile removes it. In each channel its bots are told the name of every person there who can log in, with the start of their profile, so it is where to say what somebody can be asked for. The tool profile |
| GET /agents/:name/log | member, bot | As the one of a message. In `access`, whether they could log in |
| PUT, DELETE /agents/:name/accounts/:model | member | secret. Their own account for the bots with that model, or a secret that a plugin asked for |
| secret/read, secret/save | plugin | name, like `<plugin>/<what>`, secret, and owner. What a plugin keeps for the person who asks, or with owner for the owner. Only its own. |
| PUT /agents/:name/away | member, bot | bridge: where they are told of what no screen of theirs has seen, one of the `ways` of their own row in GET /agents, or empty for nowhere. It only says who wrote and where. A bot only does it for the person who asks |
| GET /config | admin, bot | The settings, which names of config.json nobody reads, the channels, the agents and where everything is. The tool config |
| GET /settings | guest | section. /settings on a screen. What they can see and change, in sections with groups of options. Each option says its type, its value and the path that changes it: Option in src/settings.js |
| PATCH /config | admin | Any of host, in_machine, api_seconds, bash_seconds, bash_chars, for the channels that do not say another thing |
| PATCH /agents/:name/config | admin | name, and any of effort, max_steps, max_tokens, history_chars: how that agent works |
| PUT /keys | guest | name, keys. Changes a shortcut of theirs, or the main key with `main`, which is ctrl, cmd or option. keys is like main+k or alt+up. Without it that one is the usual one again, and without a name all of them are. The ones that they changed are the `keys` of their own row in GET /agents |
| PUT /colors | guest, bot | start, end and accent, each one like #0b7285. The three colors that all the screens of the person who asks are made of: the two ends of the gradient of the surfaces, and what waits for them. How light each thing is stays, so every text can be read. Without any, the usual ones |
| PUT /usual | guest | channel. Where what they write while no conversation is open goes, if they pick no other place. Without it they choose each time |
| PUT /url | owner | url, the address that people open, or several with commas. Empty takes it away |
| PUT /plugins/:name | admin | on, true or false. What config.json has for the plugin stays. The answer says if it waits for the gateway to open again |
| config/save | plugin | values. What `plugins` of config.json has under the name of the plugin. An empty value is taken away |
| PUT /drafts/:name | owner | version, the one that its option in `GET /settings` has. It is the yes to a plugin of the folder drafts, which goes to plugins and runs. If its files changed since then, or it does not load, it is a 409 and nothing changes |
| DELETE /drafts/:name | owner | Nothing. It is the no to a plugin of the folder drafts: its files are deleted, and the agent that made it is told not to propose it again |
| GET /errors | owner, bot | Nothing. The errors that nobody expected, the last one first, the 50 last: `name`, what the engine says of the code in `text`, the code in `line`, where it was in `trace`, `path`, `plugin`, `agent`, and in `count` how many times. One with `screen` was written by the screen of that person, so it is not to be trusted |
| DELETE /errors/:id | owner | id, or all |
| POST /errors | guest | where, message, stack. A screen says that it broke. 10 in a minute |
| GET /guides | bot | Nothing. The guides of guri and of its plugins, each with its name and what it is for |
| GET /guides/:name | bot | from, a character, for one that is long: the end of each part says from where to ask for the next one. The text of a guide |
| GET /drafts/:name/files | bot | path, and from, a character, for one that is long. The names of the files of a draft, or of the plugin with that name if there is no draft, or the text of one. Only when the owner asks |
| PATCH /drafts/:name/files | bot | files, by their path, each one with its text or `{ old, new }`, and copy, to start again from the plugin that is used, as it does without a draft. Only when the owner asks. It never runs what it writes |
| DELETE /plugins/:name | owner | Stops using a plugin of the folder of the data, which goes to the folder used |
| POST /plugins/:name/back | owner | version, as in PUT /drafts/:name. Goes back to the plugin of the folder used: the one from before, or one that was taken away. The one of now takes its place there |
| POST /links | member | bridge, channel. Returns the `code` to send from that service, which is not said again |
| DELETE /links/:bridge | guest | Ends their link with it |
| chat/done | bot | result, in a chat whose goal is met |
| chat/failed | bot | why it cannot be |
| chat/ask | bot | questions, each with its text, why, many and options with a title and a note |
| chat/wait | bot | until, in UTC, like 2027-01-31T09:00. The chat waits, and its agent is woken there at that time |
| POST /channels/:channel/answers | member | id, the one in `needs`, and answers, one for each question: a text, a list, or null. Maybe host, as in POST /messages. A 409 if it asks another thing by now. Between two people only the one in `on` answers |
| POST /channels/:channel/progress | member | How a chat between two people is, in is. Who is in charge says `started`, `failed`, with why in text, `asks`, with the question in text, or `waits`, with until in UTC. Any of the two says `done`, maybe with its result in text, or `reopened`. A 409 if it is over, or if it was not and it is reopened |
| POST /channels/:channel/archive | member, bot | Puts a chat away, done or not, and stops it. One that is not done takes the open chats that it opened with it. What waits for one that is not done asks the person before it goes on. Writing in it opens it again, and between two people only `reopened` does. A bot only does it with the ones that it opened, when a person asks: channel is then a list of ids, all or none |
| GET /channels | guest, bot | The channels that they are in, with what each one has, and in `unseen` how many messages of others they have not seen, and in `failed` how many of those say that something could not be done. `byBot` is true in the ones that a bot opened inside another. For a bot, with the statuses |
| GET /channels/:channel | guest | Returns its id in `join` |
| POST /channels | member, bot | channel, and goal, what has to be true to end it. A chat inside a private conversation needs it, like @guri/trip, or @ana/contract, which asks that person for it, or with mine true says that who creates it does it for them, and which a bot cannot open, and from a bot any channel inside another, like terminal/trip: without it, it is a 400. A person can leave the ones of the common channels without one. One that a bot opens inside another is shown only at the right while it has its goal, and one of a person in a common channel stays at the left too. host is where the chat runs, as in POST /messages. A bot creates a channel in its own name, and the screen goes there only with move. To open a chat it also gives text, what its agent has to do, and maybe in waits the ids of the chats that have to be done before, and host, without it where the bot runs. It is for the person who asks, and nothing comes back by itself: its agent sends it with POST /messages to the channel where it was asked, which wakes who opened it |
| PUT /channels/:channel/members/:name | member, bot | Themselves, or another person in a channel where they are. In a private one only who made it, an admin, or the only one who is left does it, and never a bot. Only an admin adds a guest, and never a bot |
| DELETE /channels/:channel/members/:name | guest, bot | Themselves, or a person that they added. An admin takes out who has a role below theirs |
| PATCH /channels/:channel | member, bot | Any of name, status, goal, description, deadline, before. A bot cannot take the goal out of a channel inside another. For a chat the status `to do`, `in progress`, `blocked` or `done` puts it in that column of the board until something new happens in it, and an empty one takes that away. `done` says that its goal was met: its agent stops, and what waits for it starts. Another column opens again one that was done, without starting its agent. Between two people, `in progress` from who is in charge says that they started |
| GET /channels/:channel/log | member, bot | As the one of a message |
| PUT /channels/:channel/subscription | guest, bot | level: what they are notified of there and in the ones inside, `all`, `mentions` or `nothing`, or empty for the usual one, which is the one of the channel above. A bot only does it for the person who asks. In GET /channels, `alerts` is the one that they chose and `usual` the other one. With agent it is which messages that agent gets there, for everybody: `all`, `mentions`, the ones that name it, which is what it has without a level, or `nothing`. In a private channel a bot cannot do it, only a person in its options. `agents` has the one of each agent |
| GET /statuses | guest | The ones that a channel or an agent can have |
| PUT /statuses/:name | admin, bot | Any of rename, before |
| DELETE /statuses/:name | admin | |
| path/call | guest, bot | path, and input as JSON. The tool call, of a turn that does not run in a machine: any path that says bot here |
| GET /routines | member | Their routines, and the channels of their own that some have. Of the plugin routines, like the next two |
| POST /routines | member, bot | first, in UTC, every and text, to write that text at that time in the conversation where it is asked for, or with the name of a person in who, to ask them in a chat, or stop, the number of one. Nothing to see them |
| DELETE /routines/:id | member | Stops one |
| GET /board | member | All their chats with agents that are not archived, in four columns: To do, In progress, Blocked and Done, as the `column` in the `progress` of GET /channels says, with a summary of each one. Of the plugin board, like the next two |
| GET /board/settings | admin | Which model writes those summaries, and the ones that can |
| PATCH /board/settings | admin | summaries, the name of a model, or off |
| PUT, DELETE /voice/words | guest | How something that the person says is written, when what hears them writes it wrong: `heard` and `written`, up to 4 words each. Of the plugin voice, like the next one |
| PUT /voice/language | guest | The `language` that they speak: en, es, it or pt, or empty for the one of their computer or browser |
| GET /wiki | member | channel, the one of a page. The tree of the pages, and that one. Of the plugin wiki, like the next four |
| POST /wiki/pages | member, bot | name, and inside, the page where it goes, and its text. Returns its channel in `join` |
| PATCH /wiki/pages | member, bot | channel, text, all of it, and from, as it came with the page. If somebody saved it since, it is a 409 and nothing is saved |
| DELETE /wiki/pages | member | channel. Only a person can: its text and all its versions go, and the pages inside it go one level up |
| wiki/read | bot | channel, or q, some words, or nothing for all the pages. The text of a page with its from, or where the words are |
| browser/open | bot | url, and steps, the commands of Blood Browser to run on that page. Without steps, its text as Markdown. Of the plugin blood-browser |
| agent/forget, agent/compact | member, bot | Only as /clear and /compact, in the channel, and the tools with those names |
| agent/model | admin, bot | model. Its own. The tool model |
| agent/color | bot | color, and name for the person who asks. The tool color |
| session/quit | guest, bot | /quit, and the tool quit |
| bash/run | bot | command. The tool bash |
| pass/keep | plugin | Returns in `text` a pass for the same person that lasts 15 minutes, for what comes after the request |
| bridge/receive | plugin | bridge, id, from, name, text, images, place, to, refuse. What arrived in a bridge of the plugin. When it answers, it is saved |
| later/list, later/save, later/stop, later/again | plugin | text, first, every; id; id, name, since. The texts that people leave for later in the channel of its view, and writing one again when its time comes, in the conversation where it was asked for or in a channel with that name inside it. `done` is false if that was stopped, was done since that time or is still being answered |
| own/read, own/open, own/delete, own/keep, own/mark, own/verify | plugin | none; name, inside; channel; channel, text, parts, versions, upto; channel, parts, source, nth, id; channel, id, versions. The channel of its view and the ones inside it that who asks can read, with their texts; getting into one, or making one; deleting one, with what it says, and what is inside it goes one level up; saving the one text that each keeps, over the messages with the ids in `parts`; writing the id of a block, which is no version of the text; saying that it is right, which saving it without a change also says |
| attached/put, attached/list, attached/read, attached/asked, attached/own, attached/drop | plugin | name, about, does, path, data; none; id; none; id; id, text. A line with a button in the conversation where it is asked for, which everybody there sees; what it attached in the conversations that who asks can read, or one of them; what it attached for who asks where they cannot read anymore; the data of one that who asks asked for, also if they cannot read it anymore, and taking that one back, which leaves a line that says text |
| view/refresh | plugin | path. What that view returns changed: the event refresh says it to every screen |
| bash/env | code | Returns `env`, what the commands of a bot get in their environment, and `secrets`, the values of it that are taken out of what they print |
| login/check, login/link, login/open | plugin | What the plugin of a way to log in uses, only for its own way |
| login/grant | plugin | name, password, device. The `token` of a session that only reaches the paths of that plugin, for a program that acts as that person. What it writes says the device |
| program/run | plugin | command, env, input, seconds, maxChars, home. Every program that runs for a bot, and what bash/run uses. It runs in the host of its turn |
| host/<name>/run, host/<name>/place, host/<name>/wake, host/<name>/turn, host/<name>/list | code | A place where the bots can run programs, which a plugin adds: nothing of a bot runs on the computer of the gateway itself. program/run and the four below use the one of the turn |
| agent/wake, agent/place | code | A bot starts a turn, and what it has to know of where it runs |
| agent/machines | code | What the machine of each bot does |
| agent/machines/refresh | plugin | That it changed |
| agent/heard | plugin | listener, line. A line that the program of a turn wrote in its machine, for who runs that turn |
| program/turn | plugin | command, listener. The program that does a whole turn in the machine of a bot, in the host of its turn. A plugin replaces it to do something around the turn |
| agent/stops | plugin | seconds, again?, bot?, channel?, holder?. The computer of a bot stops in these seconds, or now with 0, after agent/closing. A host says it, and has `host/<name>/stop` and `host/<name>/stay` |
| agent/closing | plugin | last?. A computer is going to stop. A plugin replaces it to do something first, and answers `done` or `failed` |
| agent/working | plugin | The agents that are in a turn, each with its channel |
| bucket/find | plugin | The bucket that a plugin offers, with its key: endpoint, bucket, access_key_id, key, region, url, where who is not the gateway reaches it, and full. Nothing if there is none. A plugin replaces it to offer one |
| person/access | plugin | name?, holder?. Whether a person can log in, in `access`, their `holder`, their `role`, and in `since` when that was last given |
| person/removed | code | holder. A person lost their access, got a new password or became a guest. A plugin replaces it to end what it let them have, after `before` |
| plugin/notice | plugin | text, mine?. Tells the owner of something that they have to know of, or with mine, whoever it works for, in that channel |
| model/ask | plugin | model, system, messages, tools, effort, maxTokens, seconds, whole. The next step, from the provider or the agent that has the model. A plugin can only ask the models that spend a key of guri |
| model/offered | plugin | The models that spend a key of guri, each with whether guri has it |
| chat/read, chat/summary | plugin | channels; opening, last, key, text. The last messages of those chats and the one that opened each, of the ones with an agent that who asks can read, and keeping there the sentence that says what the chat does |
| model/read | code | model, line, said. What a line that the program of a whole turn wrote says |
| provider/<name>/ask, agent/<name>/ask | code | The same, with its key or the account of who asks |
| agent/<name>/turn, agent/<name>/read | code | How to run the program of an agent once for a whole turn, in its machine, with tools of its own, and what each line that it writes says. `Whole` in src/types.js says what they return |
| provider/<name>/account, agent/<name>/account | code | text. Returns the account as it is saved |
| bridge/<name>/open, /send, /typing | code | What connects another service, as the guide make-plugin says |
| <ui>/ui/open | code | It runs in the screen, not in the gateway |

A path with a method is a route. One without it is not: a person reaches the ones with `slash` as a /command, in `POST /messages`, and a bot the ones with `as` as a tool, and the rest with `call`. The /commands are only /help, /clear, /compact, /settings and /quit, and the ones of the plugins: people ask a bot for everything else, and what is only theirs is in the settings, which a screen shows and a message does not open. So a code or a password never stays in a channel, where the bots read. The ones of code spend or give a key or an account, so only guri and the plugin that has them run them, and the ones of plugin only a plugin that says it in its `uses`, while it does something for somebody.

A channel can be its id, its path, or @name for the private conversation with that agent. A name can be in any language, with capitals, signs and single spaces, and is kept as it was written, but `Sales` and `sales` are the same place. Spaces go here as they are, like `terminal/new trip`: only who writes one in the text of a screen puts it between quotes. What moves the screen returns the id of the channel in `join`: keep that one, because the path can change. In a private conversation the status is the one of the agent. `before` is the one it goes above, or null for the end.

A message whose text changed has in `edited` the `author` and the `at` of the last change, and how many `versions` there are.

A chat says how it is in `progress`: its `agent`, which is who is in charge and can be a person, who opened it in `by` and `from` where, its `state`, `needs`, `working`, `todo`, `waiting`, `stopped`, `done` or `archived`, in `on` who has to do something for it to go on, if somebody has to, the `step` where it is, `since` when, the chats that it `waits` for, the time that it waits `until`, its `result`, and what it `needs` from the person. Between two people `offered` is the agent that proposed it, if one did, and what they write changes nothing of it: only its paths do. Progress in src/chats.js says it.

`GET /events` is a stream of server-sent events, with only what the person can read. First `hello`, with `person`, their `role`, `master`, `screen`, the number of this stream, `last`, and `now`, the time in the gateway, which every other time that it gives is of, then every row that they see and `ready`. From then on:

- `channel`, `agent`, `work` and `view`: a row, the first time whole, as the GET of its list gives it, and then only its `id` and the fields that changed, with the names of the ones that it does not have anymore in `without`, or `{ id, gone: true }` when it is not there anymore. `work` is what the bots owe in a channel. A `channel` has `machines` if a plugin gives the bots one: only the ones for that person, each with its `bot`, its `state`, `starting`, `waking`, `on`, `asleep` or `failed`, and maybe `at`, since when, `text`, why, and `again`, when it can be tried again
- `message`: a new one, or one that changed, with the same id, with its id as the id of the event, and in `notify` why the person has to be told of it, `answer`, `failed`, `mention` or `new`, if they have to: it is already decided, with what they chose for the channel and what their other screens have in front. Or `{ id, channel, gone: true }` for one that was taken back
- `refresh`, with the path `GET /settings`, when something of the settings changed
- `notice`, with a `text` and maybe a `channel`; `move`, which takes the screens that show `from` to `to`; `quit`, which closes them; and `refresh`, with the `path` of a view to ask for again

After a cut, send the id of the last message in `Last-Event-ID` and what was missed comes before `ready`. Send its `at` too, as `<id>:<at>`: if the gateway has another message there, or none, because it started from zero or a copy was put back, `other` in `hello` is true, and all that you have has to be asked for again. After more than 1000 messages it starts from now: `last` in hello is then another one, and `GET /messages` has the rest. A line that starts with a colon comes every 15 seconds, so nothing in the middle closes it.

The paths of the core are in src/paths.js: a new one goes there, or in a plugin.
