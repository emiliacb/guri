---
name: edit-config
description: Change config.json by hand, with what each field is, of guri and of each included plugin
---

`config.json` is in the folder of the data, `~/.guri`. It has no secrets. guri reads it again with each message and each request, so a change needs nothing else, except in the `listen`, `url` and `web` of `server`, and in which plugins are on: those wait for the gateway to open again. Every field is optional. The settings of guri change most of them too. An agent does not reach the file: it reads it with `GET /config`, and tells the person what to change and where.

```json
{
  "server": { "listen": "127.0.0.1:4821", "url": "https://guri.example.com" },
  "defaults": { "bots": ["guri"], "bash_seconds": 300 },
  "channels": { "terminal": { "effort": "high" }, "trip/hotels": { "private": true } },
  "agents": { "guri": { "effort": "low", "max_steps": 40 } },
  "plugins": { "boat": { "idle_seconds": 900 }, "telegram": { "enabled": false } },
  "shortcuts": { "move_key": "m", "people": { "ana": { "search": "main+f" } } }
}
```

Nothing takes away a name that guri does not use. The gateway says which ones there are when it opens, and so does the tool `config`.

## server

| Field | What it is |
|---|---|
| `server.name` | What the screens call this guri, for who has more than one. Without it, its address |
| `server.listen` | The address and the port of the gateway, `"127.0.0.1:4821"` if it serves the web. `GURI_LISTEN` goes over it |
| `server.url` | The address that people open, if it is another one, or a list. `GURI_URL` goes over it |
| `server.proxies` | The addresses of the servers in front that it believes about who asks, `[]` |
| `server.web` | `false` leaves the web out of the gateway |

## defaults and channels

`defaults` is what every channel has. `channels` has, by its path, what one has instead, and the ones inside it too.

| Field | What it is |
|---|---|
| `defaults.bots` | The agents that read the channel, `["guri"]`. The first one attends the commands that name nobody |
| `defaults.private` | `true` if nobody else can join, not even who is in the channel above, until who made it or an admin who is in it adds them. `false` |
| `defaults.host` | Where the agents run their commands when nobody chooses another place, like `machine`, which is the Linux machine in the computer of the gateway, `boat` or `render`. Without it, or if it cannot be used, the best one that works now |
| `defaults.in_machine` | `"agent"`: all of an agent runs in its machine, which starts with the message, if the place has one for each agent. `"commands"`: always only its commands. A channel can have its own |
| `defaults.effort` | How much the agents think: `low`, `medium`, `high`, `xhigh` or `max`. `"medium"` |
| `defaults.max_steps` | The most that an agent can do for one answer, 100 |
| `defaults.max_tokens` | The most that an agent can write in one step, with what it thinks, 16000 |
| `defaults.history_chars` | How many characters of a private conversation an agent reads again each time, 80000 |
| `defaults.api_seconds` | How long to wait for the model in one step, 600 |
| `defaults.bash_seconds` | After them a command of an agent is stopped, 110 |
| `defaults.bash_chars` | How many characters of what a command prints an agent reads, 25000 |

## agents

`agents` has, by its name, how one works: its own `effort`, `max_steps`, `max_tokens` and `history_chars`. They go over `defaults`, and what a channel has goes over them. Better in the settings, in Team, which checks them.

## shortcuts

| Field | What it is |
|---|---|
| `shortcuts.move_key` | The character that takes a row of the sidebars, to move it with the arrows. `"m"` |
| `shortcuts.people` | By person, the ones that they changed, like `{ "ana": { "main": "option", "search": "main+f" } }`. Better in Shortcuts of the settings, which checks them |

## talks

`talks` has, by person, the private conversations that they moved. guri writes it: there is nothing to edit by hand.

## sidebars

`sidebars` has, by person, where each part of their sidebars is and their favorites. guri writes it: there is nothing to edit by hand.

## colors

`colors` has, by person, the three colors that all their screens are made of, the two ends of a gradient and an accent, like `{ "ana": { "start": "#4a659c", "end": "#25758b", "accent": "#f2ab3f" } }`. Better in Colors of the settings, which shows them.

## roles

`roles` has, by person, what they can do: `"admin"`, `"member"` or `"guest"`. Who is not there is a member, any other word is a guest, and the owner is not here: it is who opened guri first, or who got it from them in Team. Better in Team of the settings, which checks who gives each one, and closes at once what the person cannot do anymore.

## plugins

<<<<<<< HEAD
What each plugin has, by its name. With `"enabled": false` it is off and keeps the rest. Some are off until they are here, even as `{}`: blood-browser, boat, email, google, oauth-google, own-bucket, render, sentry, telegram and whatsapp, and `computers`, which lets each person add a computer of theirs. The README of each one says how to turn it on. A plugin of your own says its fields in `fields` of its plugin.json.
=======
What each plugin has, by its name. With `"enabled": false` it is off and keeps the rest. Some are off until they are here, even as `{}`: blood-browser, boat, email, google, oauth-google, own-bucket, sentry, telegram and whatsapp. The README of each one says how to turn it on. A plugin of your own says its fields in `fields` of its plugin.json.
>>>>>>> origin/main

| Field | What it is |
|---|---|
| `plugins.board.summaries` | The model that writes the summaries of the chats, or `off`. `"haiku"` |
| `plugins.boat.type` | The size of the new machines, `"small"` |
| `plugins.boat.idle_seconds` | How long an agent does nothing before its machine stops, 1800 |
| `plugins.boat.url` | The address of the API of boat |
| `plugins.files.endpoint` | The address of the S3 of the bucket of the copies of the computers. It is needed, unless a plugin offers a bucket |
| `plugins.files.bucket`, `plugins.files.access_key_id` | The name of the bucket, and the id of its key. They are needed |
| `plugins.files.region` | The region of the bucket, if its S3 asks for one |
| `plugins.files.pause` | `false` to let the programs run while a copy is read. `true` |
| `plugins.files.seconds` | How long after a command the copy is made, 60, and 600 at most |
| `plugins.own-bucket.program` | Garage, which has the bucket in the computer of the gateway: `"garage"`, or its path |
| `plugins.own-bucket.port` | Where it answers, 3900, only there. It also takes the next one |
| `plugins.own-bucket.url` | An https address where the computers of the agents reach it |
| `plugins.own-bucket.free_gb` | How much of the disk has to be free to keep more, 5 |
| `plugins.email.address` | The address of guri. It is needed |
| `plugins.email.imap`, `plugins.email.smtp` | The servers that its mail arrives to and goes out from. They are needed |
| `plugins.email.authserv` | The name of the server that checks who wrote, or a list. It is needed |
| `plugins.email.user` | Who logs in, if it is not the address |
| `plugins.email.folder` | The one that it reads, `"INBOX"` |
| `plugins.email.seconds` | Between one look and the next, 20 |
| `plugins.email.imap_port`, `plugins.email.smtp_port` | 993 and 465 |
| `plugins.email.ca` | A file with the authority that signs the certificate of your own server |
| `plugins.google.client_id` | The client of Google Cloud for Gmail and Calendar. Its settings write it |
| `plugins.oauth-google.client_id` | The client of Google Cloud to log in. Its settings write it |
| `plugins.oauth-google.domain` | Only the accounts of that Google Workspace can log in, or a list |
| `plugins.oauth-google.url` | The address, or a list, of a web of guri on a server apart |
| `plugins.render.workspace` | The ID of the workspace of Render, if the key reaches more than one. Its settings write it |
| `plugins.render.url` | The address of the API of Render |
| `plugins.telegram.url` | The address of the API of Telegram |
| `plugins.whatsapp.phone_id` | The id of the number, which is not the number. It is needed |
| `plugins.whatsapp.port` | Where Meta reaches it, 4822 |
| `plugins.whatsapp.url` | The address of the API of Meta |
| `plugins.wiki.days` | How many days the verification of a page lasts. Without it, it never expires |
| `plugins.wui.listen`, `plugins.wui.url`, `plugins.wui.proxies` | As in `server`, for `guri wui`, the web from a server apart |
