/**
 * guri: everyone is an agent, everything is a channel, and every action is an endpoint. main.js is the command that opens it.
 *
 * People and bots are all agents, and they talk in channels. A channel is a path with as many levels as needed,
 * like "home/family/trip". Each message is stored once.
 *
 * Everybody also has a channel of their own, with one private conversation for each agent that writes to them: what
 * emilia tells guri is in "guri/emilia". A bot answers everything there, and remembers it. In the other channels it only
 * gets the messages that name it with an @, or all of them if somebody chose that for it. If it needs more it can look for it, but never finds what somebody in the
 * channel could not read.
 *
 * `dispatch` saves a message, `reduce` computes what each bot has read, `decide` picks its next step and work.js
 * carries it out. The process can die at any moment, because on restart `decide` continues from what was saved.
 *
 * `guri gateway` is the process that does all that, and it opens again on its own when this code changes. `guri tui` and `guri wui`
 * only open a UI, which is a plugin that talks to it over HTTP, like any other program can.
 *
 * Everything that guri does is a path, and `Path` says what one is. The key of one that can be asked for from outside is its route,
 * like "PATCH /channels/:channel", and one that only the code runs has a name, like provider/<name>/ask. The ones of the core are
 * in paths.js, and a plugin adds or replaces any number of them in its plugin.json, which plugins.js reads. No plugin is needed.
 * programs.js runs a plugin in another process.
 *
 * This file is the bots, and it treats them all the same. What answers for each one is the path of a provider, which offers models,
 * or the path of an agent that a plugin brings: `Ask` says what it gets and returns. server.js lets the screens reach the paths, sessions.js
 * says who logs in, logins.js with what account of another service, attention.js what each person has not seen yet, and ui.js is what the screens share. db.js reads and changes the tables, which are in schema.sql,
 * and bridges.js is what lets a person write from another service.
 *
 * Security:
 *   - Nothing that a bot decides runs a program on the computer of the gateway: its commands run in an isolated place, which hosts.js finds, or nowhere.
 *   - With a bridge on, whoever controls the linked account of a person in that service can write as them. Whoever is not linked gets no answer.
 *   - Whoever can write in the folder plugins decides which code runs as you, in the gateway and in the page of the browser.
 *   - What each person can do is their role, which people.js checks, also for what a bot does for them, and a guest makes no bot run a command. What each one
 *     reads is decided in each path, with the channels they are in, and never by a screen.
 *   - A provider or an agent that has a path `account` spends the account of a person, so it only answers who connected theirs. It is saved encrypted, but while the bot thinks, a command of any bot could see it. Its tools are the ones of any bot.
 *   - Whoever has the folder can read every message, until the owner encrypts them in the settings. Then locks.js says who opens each channel, and sealed.js what stays in clear.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createAttention } from "./attention.js";
import { MADE, createMembers } from "./members.js";
import { Bridges } from "./bridges.js";
import { DEFAULTS, OF_AGENTS, placedSettings, readJson, renamedSettings, setTalks, settingsFor, talksOf, writeWhole } from "./config.js";
import { Db, FIELDS, Fatal, isGone, need, opens } from "./db.js";
import { take } from "./taking.js";
import { Logins } from "./logins.js";
import { setFavorite } from "./arranging.js";
import { computerKey, computerOf, createHosts } from "./hosts.js";
import { createPaths } from "./paths.js";
import { createPeople } from "./people.js";
import { Plugins } from "./plugins.js";
import { createQuotes } from "./quotes.js";
import { createPrograms, pluginPaths } from "./programs.js";
import { createScreens } from "./server.js";
import { Sessions } from "./sessions.js";
import { checkUserName, finishRenaming } from "./username.js";
import { fold, pathAmong, whole, wrongName, wrongPath } from "./places.js";
import { editStatus, statusNamed } from "./statuses.js";
import { byActivity, byTime } from "./rows.js";
import { createStickers } from "./stickers.js";
import { createLater } from "./later.js";
import { createChats } from "./chats.js";
import { createOffers } from "./offers.js";
import { amended, emptyState, isCommand, saidIn } from "./turns.js";
import { keyOf, newSalt, seal, unseal } from "./vault.js";
import { createWork } from "./work.js";
import { indented, label } from "./label.js";
import { isFor, mentionsOf } from "./named.js";

export const BOT = "guri";

const RECENT_MESSAGES = 30; // how many a bot gets when it reads a channel
const UNLOCK_MS = 15_000; // for the screens to connect again after the gateway opens
const ABOUT_CHARS = 100; // of the profile of each person of a channel who did not ask
const LAST = 1_000; // the views that do not say their order
export const ACK = "👍"; // a bot that answers only this wakes nobody
const ASK = /^(provider|agent)\/([^/]+)\/ask$/; // the paths that answer for the bots

/** What config.json can change in each channel. One uses its own value, or the one of the closest channel above. The `bots` get what names them, unless somebody chose another thing in the options of the channel, which is in the table seen, and the first one attends the commands that name nobody. In one that is `private` nobody else can join, and whoever is in the channel above is not in it either. */
const SETTINGS = { bots: [BOT], private: false, ...Object.fromEntries(Object.entries({ ...DEFAULTS, ...OF_AGENTS }).map(([name, { first }]) => [name, first])) };

// ─── Types ───────────────────────────────────────────────────────────────────────────────────────

/** @typedef {{ name: string, fullname?: string | null, model: string | null, password: string | null, profile?: string | null, color?: string | null, picture?: string | null, creator?: string | null, subscriptions?: Record<string, string>, salt?: string | null, status?: string }} Member a person or a bot */

/**
 * What a message holds. A field that is not here is of a plugin, and the screens get it as it is. Without its text when the person deleted it:
 *   - `text`: what somebody said. From a bot it also ends its turn, and it is empty when it chose not to answer.
 *   - `system`: comes with the `text` that answers a command, or that says what went wrong. The bot saves it, but it is not the bot who speaks.
 *   - `failed`: comes with a `system` text when what a person asked for did not end well, or with a `result`.
 *   - `by`: comes with a `failed` text. Who stopped the bot: a person, or the agent that opened the chat.
 *   - `cut`: comes with the last `text` of a turn that did as many steps as it can have, so there is something left.
 *   - `host`: comes with the `text` of a person, or with a `task`. Where the programs that it needs run, as hosts.js says.
 *   - `asked`: the id of the message that made a bot write this one, which can be in another channel. In one of a person, they did not write it now: a plugin did, in their name.
 *   - `sent`: comes with a `text`. The bot wrote it in another channel with `call`, so it does not end a turn.
 *   - `child`: comes with a `text`. The id of the channel that was created inside this one.
 *   - `task`: comes with the `text` that opens a chat, and only opens() of db.js reads it: what its agent has to do, `from` which channel, and the chats that it `waits` for. A person started it `anyway` then, without them. Between people, `to` is who has to do it, and `offered` the bot that proposed it.
 *   - `archived`: comes with a `task`. It was put away when `id` was the last message, `by` a person or the agent that opened it, `as` done, or as skipped, so what waits for it goes on, or as neither.
 *   - `end`: comes with the last `text` of a turn in a chat. How it ended, what it asks the person, or until when it waits. With a `system` text, somebody moved the chat to Done. A person ends no turn, so theirs counts at once, and only it changes a chat between people.
 *   - `from`: comes with a `sent` text between a chat and where it was asked. The id of the channel where the bot was. It is only for the agent of the other one, without an @. The same channel when the time that a chat waited for came.
 *   - `added`: comes with a `system` text. The person that somebody added to the channel.
 *   - `nowhere`: comes with a `system` text. The id of the person that it tells that nothing can run for them, until something can.
 *   - `quote`: comes with a `text` of a person. The id of the message that it answers.
 *   - `deleted`: comes without a `text`. Its author deleted it.
 *   - `first`: comes with a `text`. It is for later, so nobody answers it now: a plugin writes it again when its time comes.
 *   - `quiet`: comes with a `text`. Nobody answers it and it is not a command, whatever it says: it is what a plugin keeps, like a page.
 *   - `sticker`: the file of one, in the folder of the images. The `text` is its name between colons, like :wave:. Without a text it is one that the person has, with its `name`: stickers.js explains it.
 *   - `offer`: comes with a `text`. A task that a plugin or an agent offers there, and what a person answered: offers.js explains it.
 *   - `hears`: comes without a `text`. The name of a plugin that the person turned `on`, or not, to hear that channel.
 *   - `start`: comes with a `text`. The bot forgets everything before it in that conversation, and keeps this summary if it is not empty.
 *   - `via`: comes with the `text` that a person wrote from a bridge. Its name, who they are there, where the answer goes and the id of the message.
 *   - `blocks`: a step of a bot, as its provider returned it, with the tools it wants to use.
 *   - `added`: comes with a `text` that is never saved. What guri says to the bot after it.
 *   - `began`: comes with the first `blocks` of a turn. When it began: the whole turn has the texts of then, or its provider would find other ones before what it said.
 *   - `inside`: comes with the first `blocks` of a turn, if all of it runs in the machine of the bot: it goes on there when the gateway opens again.
 *   - `call`: one of those tools, by id. Without a `result` it has started but not finished.
 *   - `open`: comes with what a bot does in its turn. The messages up to `read` that it still has to answer in other channels: it is done with the rest.
 *   - `after`: comes with a `result`. What has to happen when the turn ends, and not in the middle of it.
 * @typedef {object} Content
 * @property {string} [text]
 * @property {boolean} [system]
 * @property {string} [start]
 * @property {boolean} [sent]
 * @property {number} [child]
 * @property {number} [quote]
 * @property {string} [first]
 * @property {string} [every]
 * @property {boolean} [stopped]
 * @property {boolean} [quiet]
 * @property {boolean} [deleted]
 * @property {string} [sticker]
 * @property {string} [name]
 * @property {import("./offers.js").Offer} [offer]
 * @property {string} [hears]
 * @property {boolean} [on]
 * @property {{ bridge: string, from: string, to: any, id?: string }} [via]
 * @property {Block[]} [blocks]
 * @property {string} [added]
 * @property {number} [began]
 * @property {boolean} [inside]
 * @property {string} [call]
 * @property {string} [result]
 * @property {boolean} [failed]
 * @property {string} [by]
 * @property {boolean} [cut]
 * @property {string} [host]
 * @property {number} [once]
 * @property {number} [asked]
 * @property {number[]} [open]
 * @property {After} [after]
 * @property {{ from: number, waits: number[], anyway?: number, to?: string, offered?: string }} [task]
 * @property {{ id: number, at: number, by: string, as?: "done" | "skipped" }} [archived]
 * @property {import("./chats.js").End} [end]
 * @property {string} [added]
 * @property {number} [nowhere]
 * @property {number} [from]
 */

/** @typedef {{ start?: string, join?: number, quit?: boolean, end?: import("./chats.js").End }} After */

/**
 * @typedef {object} Message
 * @property {number} id
 * @property {number} channel its id
 * @property {string} path the one it had when the message was read. A bot sees this one until guri opens again, because what it read cannot change
 * @property {string} author
 * @property {boolean} person
 * @property {Content} content
 * @property {number | null} read
 * @property {number} at
 * @property {{ author: string, at: number, versions: number }} [edited] the last change of its text, and how many texts it had
 * @property {string} [said] its first text, if it changed
 */

/** @typedef {{ join: (channel: number) => void, quit: () => void }} Screen */
/** @typedef {{ own: boolean, asks: boolean, direct: boolean, starter?: string, host?: string }} Role `own`: this bot wrote it. `asks`: this bot has to attend it, for the person in `starter`. `direct`: in a private conversation. `host`: where what it asks runs */
/** @typedef {Message & Role} Seen a message as one bot sees it */
/** @typedef {{ id?: number, channel: number, author: string, content: Content, read?: number }} Draft with `id` it updates that message */

/**
 * What one bot knows in one channel. It works in all of them at the same time, and in each one it knows nothing of the others.
 * @typedef {object} State
 * @property {string} bot
 * @property {number} channel
 * @property {string} summary of what came before `past`
 * @property {Seen[][]} past finished turns
 * @property {Seen[]} turn the unfinished one: what it read and what it did so far
 * @property {Seen[]} waiting not read yet
 */

/** @typedef {{ type: "tool_use", id: string, name: string, input: Record<string, any> }} ToolCall */
/** @typedef {{ type: string, [field: string]: any }} Block text, image, tool_use, tool_result, or one that only its provider understands */
/** @typedef {{ role: "user" | "assistant", content: string | Block[] }} ChatMessage */
/**
 * What the path provider/<name>/ask does for the bots that have one of its `models`, and agent/<name>/ask for the agent that a plugin
 * brings: one step, with the same shapes for all of them. `key` is the one that the path says it needs, and `account` the one of who asks
 * if there is a path `account` next to it. It gets the conversation whole each time, and never runs the tools: it returns the ones it wants
 * with `stop` as "tool_use". To end it is "end_turn", or "refusal" if it will not answer. It throws a Fatal if trying again is useless, with `badAccount` if it is because of the account.
 * A provider with a `key` can also have provider/<name>/request, which returns the `{ url, headers, body }` of a POST that asks it, and provider/<name>/response, which gets the
 * `{ status, body }` that it was answered and returns or throws what `ask` would: then the request can leave from the machine of an agent.
 * @typedef {(request: { key?: string, account?: string, model: string, system: string, messages: ChatMessage[], tools: object[], effort: string, maxTokens: number, seconds: number }, who: Who) => Promise<{ content: Block[], stop: string }>} Ask
 */
/**
 * What the path agent/<name>/turn does, if the agent has one: it says how to run its program once for a whole turn, in the machine of the bot, where it uses
 * tools of its own, and does the rest with the API of guri, at GURI_URL. Each line that it writes is a JSON, and the path agent/<name>/read gets
 * in `line` the ones whose `type` is in `only`, and returns the `blocks` of a step, the `results` of its tools, or the `end`, which is its answer. What it has to
 * remember for the next line it returns in `said`, and gets it back there.
 * @typedef {(request: { account?: string, system: string, messages: ChatMessage[], effort: string, commandSeconds: number }, who: Who) =>
 *   { program: { command: string[], input: string, env: Record<string, string>, hide: string[], only: string[],
 *     credential?: { env: string, base: string, upstream: string, header: string, format: string, paths: string[] } } }} Whole
 * Where nono runs, a program with something of `hide` in its `env` needs `credential`, or the turn ends.
 */
/** @typedef {{ text: string, failed?: boolean } & After} Outcome */
/** @typedef {{ call: ToolCall, row?: Seen }} OpenCall `row` exists once the call has started */

/**
 * The next step of a bot. `rows` is the turn so far, `channel` is where it answers and `read` is the last message in it.
 * @typedef {object} Work
 * @property {"command" | "step" | "tool"} type
 * @property {number} channel
 * @property {number} read
 * @property {Seen[]} rows
 * @property {number} steps
 * @property {OpenCall} [open]
 */

/** @typedef {{ server?: { listen?: string, url?: string, proxies?: string[], web?: boolean }, defaults?: Record<string, any>, channels: Record<string, Record<string, any>>, agents?: Record<string, Record<string, any>>, plugins?: Record<string, any>, shortcuts?: { move_key?: string, people?: Record<string, Record<string, string>> }, talks?: Record<string, Record<string, { at?: number }>>, sidebars?: Record<string, { places?: any, favorites?: number[] }>, colors?: Record<string, { start: string, end: string, accent: string }>, roles?: Record<string, string> }} Config skills/edit-config says what each field is */

/**
 * Who asks for a path. It comes from the session or from the turn, never from the input.
 * @typedef {object} Who
 * @property {string} [person] who asks in a request or with a /command, or who started the turn of the bot that uses a tool
 * @property {string} [starter] the person who asked for the first of the things that led to the turn, also when `person` is a bot that gave a part of it to another one
 * @property {string} [bot] the one that attends the command or uses the tool
 * @property {boolean} [tool] it is the bot who asks
 * @property {string} [host] where the programs of the turn run
 * @property {boolean} [wrote] a person just wrote something that the turn answers, and it is not only what a bot or a routine asked
 * @property {number | null} [channel] where the turn is
 * @property {Work} [work] the turn of the command or the tool
 * @property {{ id: number, person: string, token: string }} [screen] the session of the request
 * @property {string} [address] where the request comes from
 * @property {number} [heard] the message that a plugin hears now, in the name of who wrote it
 * @property {AbortSignal} [signal] it is aborted when somebody stops the turn. What takes long should end then, because nobody waits for it anymore
 */

/**
 * Something that guri does. What a plugin does runs in its program, as programs.js says: its `who` has what fits in JSON, a `call(path, input)`, in `settings` what config.json has under the name in `when`, and in `removed` when the person lost their access last: who has their name after is somebody else, and until then `out` is true. `holder` is who the person is also after they change their user name: what is kept of somebody goes by it.
 * @typedef {object} Path
 * @property {string} [by] who can reach it from outside, with spaces between: the lowest role that can, "guest", "member", "admin" or "owner", or "anyone" who has not logged in, a "bot" that uses it as a tool, or with `call`, for a person with that role, or for a member if it says none, and a "plugin" while it does something. Without it, or with another word, only the code of guri, and the plugin that has it
 * @property {string} [direct] for a route: what a person writes in a screen to ask for it, like "roll sides?". It is not a command, because the answer of one stays in the channel
 * @property {string} [slash] its name as a /command, which a person writes. People ask a bot for the rest, so it is for what a bot cannot do or what is faster to write
 * @property {string} [as] its name as a tool of a bot
 * @property {string} help what it does, in one sentence. One that replaces another keeps the one it had
 * @property {string[]} [params] what it takes, also what its route names with a colon. For one with a name, what follows the command, in order. One ending in ? is optional
 * @property {string[]} [texts] the ones of its input that have to be texts
 * @property {{ help?: string, params?: string[] }} [tool] what is different for a bot
 * @property {string} [call] what a bot reads of it in the help of path/call, for the ones that are not a tool of their own
 * @property {{ name: string, title: string, url: string, env?: string, when?: string }} [key] the API key that it needs, and the environment variable that can have it. With `when` it needs it only if its plugin has that field in config.json
 * @property {string} [when] for a plugin: the name in `plugins` of config.json that turns it on. Without a value there, it is as if the plugin did not say this path
 * @property {string} [settings] the section of GET /settings where what it returns goes: "plugin" for the one of its plugin, "machines", or "agent" for each agent, whose name comes in `agent`. It is { title?, options }, for the person who asks: what an admin or the owner has to reach, by its `by`, is for everybody, and the rest of each person. settings.js says what an Option is
 * @property {boolean} [previews] it gets an address of the internet in `of` and returns { card }, a Card of previews.js, or null if it shows nothing. Every person can ask for any address, so it has to refuse the ones of this computer and of its network
 * @property {string} [login] for a route "POST /logins/<name>": the title of a service, and then the screens offer it as another way to log in. logins.js says who comes in, and skills/make-plugin what it takes and returns
 * @property {string} [view] its title, if what it returns is a View. It has to be a route that a person can reach, and the channel on their screen comes in `channel`
 * @property {string} [kind] for a view: "list", "board" or "pages", as what it returns
 * @property {string} [plus] its title in the + of the field, for a route that a person can reach. The channel on their screen comes in `channel`, and the text that it returns is written where they write
 * @property {string} [shortcut] for one with `plus`: its keys, like main+shift+u, where main is the main key of each person
 * @property {string} [icon] for a view, or one with `plus`: the name of its icon, like clock. A UI that does not know it shows only the title
 * @property {ViewAction[]} [adds] for a view: what the menu of its part makes, and a button over a list, like a new folder
 * @property {"center"} [place] for a view: it is a link over the channels, and opens in the centre. Without it, it is a tab of a sidebar
 * @property {number} [order] for a view: the lower ones go first
 * @property {string} [short] for a view: the path that gives a few rows of it, as a list, for a sidebar. A list and the pages are their own
 * @property {{ list: string, create: string, save: string, delete: string, mark: string, verify: string }} [paths] for a view of the kind pages, which needs them: what the screens ask for its pages, each one with the input and the answer of the ones of the plugin wiki
 * @property {boolean} [chats] it shows the chats, so the screens ask for it again when one changes
 * @property {string} [channel] for a view: the path of a channel that it keeps. That one and the ones inside are seen there, and not with the other channels
 * @property {string} [in] for a view: the word of its operator, like wiki in in:wiki. With it a search has only what the path `<view>/search` finds, which gets no words to list all of it, and it is put already while the view is open
 * @property {(input: Record<string, any>, who: Who) => any} run returns a text, or an object, which is the answer to a request, with a `text` for a command or a tool and what an After has
 */

/**
 * What a path with `view` returns: a list, a board with columns or a tree of pages with the one that is open, that any UI can show, as it
 * wants. A card can be moved to a column with `drop`: it runs that path, with the id of the card in the field `as`. A board with `filters` lets each person choose which cards they see and in what order: `chosen` is what they chose, as filters.js says it, `path` keeps what they change of it, and each card says its `last` activity and whether it `needs` them. `title` goes over the one of the path. It is plain data, and its texts are only text, except the one of a page.
 * @typedef {{ kind?: "list", title?: string, about?: string, rows: ViewRow[] } | { kind: "board", title?: string, columns: { title: string, cards: Card[], drop?: { path: string, input?: Record<string, any>, as: string } }[], filters?: { chosen: import("./filters.js").Chosen, path: string } } | { kind: "pages", title?: string, pages: PageRow[], start?: PageList[], lists?: PageList[], last?: number, page?: Page }} View
 */
/**
 * `note` is a line of what happens with it now, `agent` who has it, `mark` that there is something for the person, and `live` that it is
 * being done, for the time in `since`, in milliseconds since 1970. `at` is a time that goes after the note, in the clock of who looks. `image` is one of guri, with its width and height, and `link` an address to read: the last thing that came out of it. `last` is when something was last said in it, and `needs` that it waits for the person.
 * @typedef {{ id: string | number, title: string, text?: string, note?: string, at?: number, agent?: string, mark?: boolean, live?: boolean, since?: number, last?: number, needs?: boolean, image?: { name: string, size: [number, number] }, link?: string, actions?: ViewAction[] }} Card
 */
/**
 * What a plugin that has a bucket with the API of S3 answers to bucket/find: where the gateway reaches it, the bucket and its key. In `url` goes the address where the computers of the
 * agents and the browsers of people reach it, and without one only the gateway does. When it is `full`, nothing new is written there.
 * @typedef {{ endpoint?: string, bucket?: string, access_key_id?: string, key?: string, region?: string, url?: string, full?: boolean }} Bucket
 */
/** @typedef {{ title: string, folds?: boolean, rows: { channel: number, title: string, text?: string, at?: number }[] }} PageList some of the pages. The ones of `start` are in the center while no page is open, and the ones of `lists` below the tree */
/** @typedef {{ channel: number, name: string, title: string, link: string, also?: string[], inside: PageRow[] }} PageRow a page is a channel. `link` is what goes between [[ and ]] to name it, and `also` has other names that go to it */
/** @typedef {{ channel: number, name: string, title: string, body: { id?: number, text: string, images?: object, from: string, edited: boolean }, changed?: { by: string, at: number }, chats: number[], lists?: { title: string, rows: { title: string, text?: string, at?: number, link: string }[] }[] }} Page `body` is what it says, in Markdown, with the `id` of the message that has it, once there is one, whether that one was `edited`, and what the path `save` of its view needs in `from` to know what is saved over. `chats` has the channels of the ones asked there, and `lists` what goes below the text: each row goes to the page `link`, and makes it if it is not there */
/**
 * `id` is another one for each row, `status` the name of a group, of the ones of guri or not, and `inside` the rows below it. A `text`
 * can be a list of parts, where { at }, { time } and { day } are times in milliseconds, which each screen writes in its own clock.
 * With `folds`, a click on the row shows only what is `inside`, and all its `actions` are only in its menu.
 * With `beside`, a click on the row opens the conversation of its `channel` with the rest over it: `about` whole, `groups` of
 * [name, value] and its own `actions`. There the messages are the ones between each two ids of `only`, without the second for the ones
 * that go on, and the ones that come later.
 * One with an `icon`, by its name, is a single line, as in a list of files: at the right it has its `facts`, which are columns, so an empty one
 * keeps its place, and when it was `at`. Its actions after the first are in a menu, and not in buttons.
 * One with `drop` takes the ones of the list that do not fold, with the mouse or the keys, as a column of a board takes a card.
 * @typedef {{ id: string | number, title: string, text?: string | any[], icon?: string, facts?: string[], at?: number, count?: number, status?: string, inside?: ViewRow[], folds?: boolean, drop?: { path: string, input?: Record<string, any>, as: string }, actions?: ViewAction[], beside?: { channel: number, about: string, only: [number, number?][], groups: { title?: string, empty?: string, facts: [any, any][] }[], actions: ViewAction[] } }} ViewRow
 */
/**
 * Something to do with a row: the first one is what Enter or a click does. It runs `path` for the person who is looking, so it has to be
 * a route that they can reach, and if it returns the id of a channel in `join` their screen goes there. `key` is one character, and
 * `confirm` what to ask them before. With `fields` the screen asks for them first, and only what was changed goes in the input. One with
 * a `time` is written in the clock of the person and arrives in UTC, and one of `kind` long takes several lines. One with `choices` is one of them.
 * With an address of the web in `open` it runs nothing: the screen opens it, or the terminal copies it. With `open: true`, the path answers `{ open }` with the address.
 * With `save: true` the path answers a Response with the bytes of a file and its name in content-disposition, and the screen saves it in the downloads of the person.
 * @typedef {{ title: string, path?: string, open?: string | true, save?: boolean, input?: Record<string, any>, key?: string, confirm?: string, fields?: { name: string, title: string, help?: string, value?: string, time?: number, kind?: "long", choices?: { value: string, title: string }[] }[] }} ViewAction
 */

// ─── Helpers ─────────────────────────────────────────────────────────────────────────────────────

export const cut = (value, max) => value.length <= max ? value : `${value.slice(0, max)}\n[cut: ${value.length - max} more characters]`;

/** "/" is above every first level. */
const parentOf = (path) => path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "/";
/** What tells apart the private conversations that go together: the ones of a person with each agent, or the ones inside the same one. */
const levelOf = (path, person) => path.split("/").length > 2 ? parentOf(path) : path.split("/").includes(person) ? "" : "/";

export { indented, label, mentionsOf };

/** Of what a bot has in a channel. */
export const stateKey = (bot, channel) => `${bot} ${channel}`;

// ─── The program ─────────────────────────────────────────────────────────────────────────────────

/**
 * Takes what people write in the channels and makes each bot answer: asks its provider for the next step,
 * runs the tools it asks for and saves the reply. Each bot does one thing at a time in each channel.
 *
 * Only one Guri can work on a folder at a time. It does not start until `pump()` is called, and it can be killed safely.
 */
export class Guri extends Db {
  /** the bots whose messages were read */
  bots = new Set();
  /** @type {Map<string, State>} by stateKey(), only where the bot has something */
  states = new Map();
  /** @type {Map<string, Promise<void>>} the work of each bot in each channel, one thing after another, and what has to end before the gateway closes */
  jobs = new Map();
  /** @type {Map<string, number>} the last message that each bot has read in each channel, counting the step it is on */
  reading = new Map();
  /** @type {Map<string, { bot: string, work: Work, stop: AbortController, cuts: string[] }>} what each bot is doing now in each channel, and the texts that were deleted there meanwhile */
  turns = new Map();
  /** @type {Config | undefined} what config.json said when the gateway opened: which plugins are on cannot change until it opens again, because their keys are asked for and their bridges open only then */
  opened;
  /** @type {Map<string, { key: Buffer, accounts: Record<string, string> }>} the people who logged in, with the accounts they connected, by model */
  unlocked = new Map();
  /** @type {import("./rows.js").Machine[]} what agent/machines said last */
  machines = [];
  stopped = false;
  stopping = Promise.withResolvers();
  /** the API keys, by the name that the path that needs each one gives it */
  keys = {};
  /** Keeps the key of the messages outside the folder, in the keychain. False if it cannot, and then the owner has to. */
  keepKey = async (_key) => false;
  /** Takes it away from there. */
  dropKey = async () => false;
  /** The keys that plugins ask for: whether there is one, and to keep or forget it. */
  hasKey = async ({ name }) => Boolean(this.keys[name]);
  setKey = async (_key, _value) => false;
  /** Ends this process, so the gateway opens again in another one. */
  restart = () => {};
  /** @type {string | undefined} the recovery code that the owner got to encrypt the messages, until they write it again */
  sealing;
  /** @type {string | undefined} what config.json said of the channels when their keys were last put where they have to be */
  settled;

  /**
   * @param {string} dir
   * @param {Buffer} [key] the one that opens the messages, if they are encrypted
   */
  constructor(dir, key) {
    super(dir, key);
    const kept = finishRenaming(this, dir);
    this.plugins = new Plugins(dir);
    this.programs = createPrograms(this);
    this.dir = dir;
    this.images = join(dir, "images");
    if (!existsSync(join(dir, "config.json"))) this.saveConfig({ defaults: SETTINGS, channels: {} });
    this.readConfig(); // before any message is read: it says which channels are private
    /** Whether who asks can use what has that `by`: every way in to a path goes through here. @type {(who: Who, by?: string) => boolean} */
    this.can = (this.people = createPeople(this)).can;
    this.core = createPaths(this);
    this.sessions = new Sessions(this);
    this.logins = new Logins(this);
    Object.assign(this, createScreens(this));
    this.attention = createAttention(this);
    this.members = createMembers(this);
    this.hosts = createHosts(this);
    this.quotes = createQuotes(this);
    this.chats = createChats(this);
    this.offers = createOffers(this);
    this.stickers = createStickers(this);
    this.bridges = new Bridges(this);
    this.later = createLater(this);
    Object.assign(this, createWork(this));
    this.readPaths();
    const [model] = this.models;
    if (!this.agent(BOT) && model) this.saveAgent({ name: BOT, model: model.name, password: null });
    for (const { agent, name, path } of this.models) {
      if (!agent || this.agent(agent) || this.exists(agent)) continue;
      this.saveAgent({ name: agent, model: name, password: null });
      this.sql("UPDATE agents SET color = ? WHERE name = ?", Bun.color(this.paths.get(path).color ?? "", "hex"), agent);
      this.saveConfig(this.config = { ...this.config, defaults: { ...this.config.defaults, bots: [...this.setting("bots", "/"), agent] } });
    }
    this.load(...this.agents().filter(({ model }) => model).map(({ name }) => name));
    if (this.sealed) this.locks.settle(); // config.json can have changed while it was closed
    if (kept) this.attention.fail(kept.text, { channel: this.channelId(this.pathOf(`@${BOT}`, kept.person)), author: BOT });
  }

  // The paths

  /**
   * Reads again what does each path: the core, then what each plugin.json says. One that comes later replaces the one before, and
   * keeps what it does not say of itself, like who can reach it.
   */
  readPaths() {
    const paths = new Map(Object.entries(this.core).map(([path, one]) => [path, Object.assign(one, { path })]));

    this.hidden = pluginPaths(this, paths);
    /** @type {Map<string, Path & { path: string, plugin?: string, function?: string, [fact: string]: any }>} */
    this.paths = paths;
    /** @type {[RegExp, string][]} what a request has to look like to be each path that is a route */
    this.routes = [...paths.keys()].filter((path) => path.includes(" ")).map((path) => [new RegExp(`^${path.replace(/[.*+?^$()|[\]\\]/g, "\\$&").replace(/:(\w+)/g, "(?<$1>[^/]+)")}$`), path]);
    /** @type {{ name: string, path: string, agent?: string, account?: Path, turn?: Path }[]} the models that the providers offer, and the ones of the agents that the plugins bring. The first path that has a model keeps it */
    this.models = [...paths.values()].flatMap(({ path, models }) => {
      const [, kind, name] = path.match(ASK) ?? [];
      const agent = kind === "agent" ? name : undefined;
      return (kind ? models ?? [agent].filter(Boolean) : []).map((model) => ({ name: model, path, agent, account: paths.get(path.replace(/ask$/, "account")), turn: paths.get(path.replace(/ask$/, "turn")) }));
    });
  }

  /** Runs a path for the code of guri, which can run them all. `who` is in whose name. */
  call(path, input = {}, who = {}) {
    const found = this.paths.get(path);
    if (!found) throw new Fatal(`there is no ${path}`);
    return found.run(input, who);
  }

  /** The variables of the environment that have what only a plugin can read, of the plugins that `check` takes, also if they are off. */
  secrets = (check) => this.hidden.filter(check).map(({ name }) => name);

  /** The paths that a person writes as /commands, or that a bot uses for them as tools. The ones with `call` a bot only reaches with the tool of that name. */
  usable = (who) => [...this.paths.values()].filter((one) => (who.tool ? one.as && !one.call : one.slash) && this.can(who, one.by));

  /** What the plugins have to show, besides the channels, in their `order`. */
  views = () => [...this.paths.values()].filter(({ view }) => view).sort((a, b) => (a.order ?? LAST) - (b.order ?? LAST))
    .map(({ path, view, kind = "list", icon, place, channel, short, adds, paths, in: word }) => ({ path, title: view, kind, icon, place, channel, short, adds, paths, in: word }));

  /** What the plugins put in the + of the field, for a person. */
  additions = (person) => [...this.paths.values()].filter(({ plus, by }) => plus && this.can({ person }, by)).map(({ path, plus, icon, shortcut }) => ({ id: path, title: plus, image: icon, keys: shortcut }));

  // The agents and the settings

  /** What answers for a bot. Nothing for a person. */
  modelOf = (name) => this.models.find((model) => model.name === this.agent(name).model);

  checkModel(model) {
    const models = this.models.map((one) => one.name);
    if (model && !models.includes(model)) throw new Fatal(`the model can be ${models.join(", ")}`);
  }

  /** @param {Member} agent the `creator` is only written when it is new */
  saveAgent({ name, model, password, creator = null }) {
    const isNew = !this.agent(name);
    if (isNew) checkUserName(this, name);
    const wasTaken = isNew && this.everybody().held.has(name); // by somebody who has another one now, whose things are not theirs
    this.checkModel(model);
    const log = wasTaken ? JSON.stringify([{ at: Date.now(), by: name, was: { name: null } }]) : null;
    this.sql("INSERT INTO agents (name, model, password, creator, log) VALUES (?1, ?2, ?3, ?4, jsonb(?5)) ON CONFLICT (name) DO UPDATE SET model = ?2, password = ?3", name, model, password, creator, log);
    this.attention.start(name);
    if (model) this.load(name);
    this.onSettings();
  }

  // The accounts of the people

  /** Opens the accounts of a person, who has just logged in. */
  async unlock(person, password, isLost = () => false) {
    if (this.unlocked.has(person)) return;
    const salt = this.agent(person).salt ?? newSalt();
    this.sql("UPDATE agents SET salt = ? WHERE name = ?", salt, person);
    await keyOf(password, salt).then((key) => isLost() || this.open(person, key)); // or the keys that they held would be taken up again
  }

  /** Opens the accounts of a person with their key, which comes from their password or from a session of theirs. */
  open(person, key) {
    const accounts = {};
    for (const [model, sealed] of Object.entries(this.agent(person).subscriptions)) {
      try { accounts[model] = unseal(key, `${this.holderOf(person)}/${model}`, sealed); } catch {} // of another password: it has to be connected again
    }
    if (this.sealed) this.openLocks(person, key);
    this.unlocked.set(person, { key, accounts });
  }

  openLocks(person, key) {
    this.locks.unlock(person, key);
    this.chats.load();
  }

  /** A new password is a new key. The accounts that are open are sealed again with it, and the ones that are not are lost: a plugin still waits for its secret. */
  async rekey(person, password, checkAccess = () => {}) {
    const { accounts = {} } = this.unlocked.get(person) ?? {};
    const salt = newSalt();
    const key = await keyOf(password, salt).finally(checkAccess);
    const names = Object.keys(this.agent(person).subscriptions).filter((name) => name in accounts || name.includes("/"));
    const sealed = Object.fromEntries(names.map((name) => [name, accounts[name] ? seal(key, `${this.holderOf(person)}/${name}`, accounts[name]) : ""]));
    this.sql("UPDATE agents SET salt = ?, subscriptions = ? WHERE name = ?", salt, JSON.stringify(sealed), person);
    if (this.sealed && this.unlocked.has(person)) this.locks.repass(person, key);
    else if (this.sealed) this.openLocks(person, key);
    this.unlocked.set(person, { key, accounts });
  }

  /** @param {string | null} secret what the person pasted, which the path `account` turns into what is saved, or null to remove it */
  async connect(person, model, secret) {
    const { account } = this.models.find(({ name }) => name === model) ?? {};
    if (!account) throw new Fatal(`${model} does not use the account of anybody`);
    const opened = this.unlocked.get(person) ?? null;
    const whole = secret === null ? null : opened && await this.call(account.path, { text: String(secret) }, { person });
    if (secret !== null && this.unlocked.get(person) !== opened) throw new Fatal("log in again to connect an account", 401); // or an old session would save it under a new key
    this.keepAccount(person, model, whole);
    this.onSettings();
  }

  /** @param {string | null} secret what is saved, sealed with the key of the person, or empty if they still have to write it, or null to forget it */
  keepAccount(person, name, secret) {
    const { [name]: _, ...others } = this.agent(person).subscriptions;
    const { key, accounts = {} } = this.unlocked.get(person) ?? {};
    if (secret) accounts[name] = secret;
    else delete accounts[name];
    if (secret !== null) others[name] = secret === "" ? "" : seal(key, `${this.holderOf(person)}/${name}`, secret);
    this.sql("UPDATE agents SET subscriptions = ? WHERE name = ?", JSON.stringify(others), person);
    this.onChange();
  }

  /** The accounts that the bots use, and whether a person has connected each one. */
  accountsFor(person) {
    const opened = this.unlocked.get(person)?.accounts ?? this.agent(person).subscriptions;
    return this.agents().flatMap(({ name, model }) => {
      const { account } = this.modelOf(name) ?? {};
      return account ? { bot: name, model, title: account.title, command: account.command, connected: Boolean(opened[model]) } : [];
    });
  }

  /** Stops what a person is about to say if a bot needs an account that they have not connected. The `account` of the error is what their screen asks for. */
  needAccounts(person, bots) {
    const account = this.accountsFor(person).find(({ bot, connected }) => !connected && bots.includes(bot));
    if (account) throw Object.assign(new Fatal(`connect your ${account.title} account first, in the accounts of your settings`), { account });
  }

  /** A text or a value without the keys of the gateway, which a command in a machine can have printed, or a provider in an error. */
  clean(value) {
    const keys = Object.values(this.keys).filter((key) => key?.length >= 8);
    const hide = (text) => keys.reduce((rest, key) => rest.replaceAll(key, "[a secret]"), text);
    return typeof value === "string" ? hide(value) : JSON.parse(JSON.stringify(value), (_, one) => typeof one === "string" ? hide(one) : one);
  }

  /** The account of a person for a model. When the gateway has just opened it waits for them to be connected again. */
  async accountOf(person, model, bot) {
    const isLocked = () => this.agent(person).subscriptions[model] && !this.unlocked.has(person);
    for (const end = Date.now() + UNLOCK_MS; isLocked() && Date.now() < end; await Bun.sleep(100)) {
      if (this.stopped) throw new Error("the gateway is closing");
    }
    if (isLocked()) throw new Fatal(`the gateway opened again, and it can only use the account of ${person} after they log in with their password. ${person}, log in on a screen of guri and write this again`);
    const account = this.unlocked.get(person)?.accounts[model];
    if (!account) throw new Fatal(`${person}, write to @${bot} again to connect your account`);
    return account;
  }

  readConfig() {
    try {
      const config = JSON.parse(readFileSync(join(this.dir, "config.json"), "utf8"));
      this.config = { ...config, channels: placedSettings(config.channels ?? {}, (path) => this.placed(whole(path))) }; // or one written by hand with other characters would not be private
    } catch (error) { throw new Fatal(`could not read config.json: ${error.message}`); }
    const channels = JSON.stringify(this.config.channels);
    if (this.sealed && this.settled && this.settled !== channels) this.locks.settle();
    this.settled = channels;
  }

  /** The character that takes a row of the sidebars, to move it with the arrows. */
  master = () => this.config.shortcuts?.move_key ?? "m";

  /**
   * @param {number} id
   * @param {Record<string, any>} changes the FIELDS and the `picture` to change, empty to remove one, `before`, as in editRow(), and `favorite`. In the conversation with an agent its status is the one of that agent
   * @param {string} person who sees it
   * @param {string} [by] who does it, if it is a bot
   */
  editChannel(id, { status, before, favorite, picture, ...changes }, person, by = person) {
    const path = this.channelPath(id);
    const other = this.agentIn(path, person);
    const given = { ...changes, ...(!other && { status }) };
    const clean = Object.fromEntries(FIELDS.filter((field) => given[field] !== undefined).map((field) => [field, String(given[field] ?? "").trim()]));
    const { deadline, goal } = clean;
    if (goal === "" && this.pair(path) && path.split("/").length > 2) throw new Fatal("a chat inside a private conversation needs a goal", 400);
    if (goal === "" && !this.pair(path) && path.includes("/") && this.agent(by)?.model) throw new Fatal(`only a person can leave ${path} without a goal`, 400);
    if (clean.status) clean.status = statusNamed(this, clean.status);
    const column = this.chats.has(id) && this.chats.columnOf(clean.status);
    if (column || clean.status === "archived") this.editStatus(clean.status, {});
    if (deadline && (!/^\d{4}-\d\d-\d\d( \d\d:\d\d)?$/.test(deadline) || Number.isNaN(Date.parse(deadline.replace(" ", "T"))))) throw new Fatal("write the deadline like 2027-01-31, or 2027-01-31 18:00");
    if (column) this.chats.put(id, column, by);
    this.editRow("channels", id, { ...clean, picture }, by);
    if (other) this.editRow("agents", other.name, { status }, by);
    if (favorite !== undefined) setFavorite(this, person, id, favorite === true);
    if (before !== undefined && this.pair(path)) this.placeTalk(id, before, person);
    else if (before !== undefined) this.place("channels", id, before, (this.isPagePath(path) ? this.channelRows() : this.channelsOf(person)).filter((row) => !this.pair(row.path) && parentOf(row.path) === parentOf(path)));
    this.refreshViewOf(path);
    this.onChange();
  }

  /** Puts a private conversation before another one of its level, or at the end. */
  placeTalk(id, before, person) {
    const all = this.channelsOf(person);
    const talk = all.find((one) => one.id === id);
    const level = levelOf(talk.path, person);
    const others = all.filter((one) => one !== talk && this.pair(one.path) && levelOf(one.path, person) === level);
    const at = others.findIndex((one) => one.id === before);
    others.splice(at < 0 ? others.length : at, 0, talk);
    const now = Date.now();
    setTalks(this, person, Object.fromEntries(others.map((one, i) => [one.id, { at: now - i }])));
  }

  /** The agent that a person has a private conversation with, if the channel is one and not one inside it. */
  agentIn(path, person) {
    const pair = path.split("/").length === 2 && this.pair(path);
    return pair ? pair.find(({ name }) => name !== person) ?? pair[0] : undefined;
  }

  /** The channels as a person sees them, in their order. The private conversations go last, by level. */
  channelsOf(person) {
    const agents = this.agents().map(({ name }) => name);
    const mine = talksOf(this.config, person);
    const counts = this.attention.countsOf(person);
    const [talks, rest] = [[], []];
    for (const row of this.channelRows()) (/^[^/]+\//.test(row.path) && row.path.split("/", 2).every((name) => agents.includes(name)) ? talks : rest).push(row);
    const times = new Map(); // when somebody wrote in each one or inside it, but the work of a chat moves nothing
    for (const { id, path } of [...talks, ...rest]) for (let at = path; at !== "/"; at = this.chats.has(id) ? "/" : parentOf(at)) times.set(at, Math.max(times.get(at) ?? 0, counts.get(id)?.last ?? 0));
    const known = talks.map((row) => {
      const other = this.agentIn(row.path, person);
      return { ...row, last: times.get(row.path), position: mine[row.id]?.at, ...(other && { status: other.status }), nth: agents.indexOf(other?.name) };
    }).sort((a, b) => a.nth - b.nth);
    const levels = [...Map.groupBy(known, ({ path }) => levelOf(path, person)).values()];
    const inside = [...Map.groupBy(rest.map((row) => ({ ...row, last: times.get(row.path) })), ({ path }) => parentOf(path))].flatMap(([above, level]) => above === "/" ? level : byActivity(level));
    return [...inside, ...levels.flatMap(byTime)].map(({ position: _, last: __, nth: ___, ...row }) => row);
  }

  /** Whether a channel is a page of a view, which its errors call by that. */
  isPagePath = (path) => this.views().some(({ channel, kind }) => kind === "pages" && path.startsWith(`${channel}/`));

  /** Whether a channel is only where a view keeps its pages: nobody writes in it, and no screen shows it. */
  holdsPages = (path) => this.views().some(({ channel, kind }) => kind === "pages" && channel === path);

  /** Changes the last name of a channel. Its settings are by path, so they go with it. */
  rename(id, wanted, by) {
    this.readConfig();
    const name = whole(wanted);
    const [from, before] = [this.channelPath(id), this.config];
    const to = from.includes("/") ? `${parentOf(from)}/${name}` : name;

    if (to === from) return id;
    const wrong = wrongName(name, this.isPagePath(from) ? "page" : "channel", !from.includes("/"));
    if (wrong) throw new Fatal(wrong);
    if (this.agentIn(from) || this.views().some(({ channel }) => channel === from)) throw new Fatal(`${from} cannot have another name`);
    if (this.placed(to) !== from && (this.exists(to) || this.agent(fold(to)))) throw new Fatal(this.isPagePath(from) ? `there is already a page called ${name}` : `there is already something called ${to}`, 409);
    const channels = renamedSettings(this, from, to);
    this.saveConfig({ ...before, channels: { ...settingsFor(this, to), ...channels } }); // with both names until it has the new one, because a private channel that is left without its settings in the middle is open
    try {
      this.change("channels", id, by, { name: from.slice(from.lastIndexOf("/") + 1) }, { name }, () => this.moveChannel(from, to));
      this.config = { ...before, channels };
    } finally { this.saveConfig(this.config); }
    this.refreshViewOf(from);
    this.onChange();
    return id;
  }

  /** @param {string} name @param {{ rename?: string, remove?: boolean, before?: string | null }} changes */
  editStatus = (name, changes) => editStatus(this, name, changes);

  /** What a bot has to know of the channel where it answers and of who is there, if it has something. With `alone`, nothing that others can write. */
  about(bot, channel, person, alone) {
    const row = this.channelsOf(person).find(({ id }) => id === channel);
    const fields = Object.fromEntries(FIELDS.filter((field) => row[field] && !alone).map((field) => [field, row[field]]));
    const others = [person, ...(alone ? [] : this.botsIn(row.path))].filter((name) => name !== bot);
    const profiles = Object.fromEntries(this.agents().filter(({ name, profile }) => profile && others.includes(name)).map(({ name, profile }) => [name, profile]));
    const abouts = Object.fromEntries((alone ? [] : this.agents()).filter(({ name, password }) => password && name !== person && this.isIn(name, row.path)).map(({ name, profile }) => [name, cut(profile ?? "", ABOUT_CHARS)]));
    const names = Object.fromEntries(this.agents().filter(({ name, fullname }) => fullname && (name === bot || others.includes(name) || name in abouts)).map(({ name, fullname }) => [name, fullname]));
    const opening = this.chats.openingOf(channel);
    const asked = this.agent(opening?.author)?.model ? `${opening.author} opened this chat from ${this.channelPath(opens(opening).from)}. Finish here, and with POST /messages in call send to the channel ${opens(opening).from} only what ${opening.author} needs: nothing else that you say gets there.` : "";
    const parts = { "What this channel has": fields, "Who is here": profiles, "Other people here": abouts, "Full names, which people see. After an @ goes the other one": names, "Who asked": asked, "What this chat waited for": this.chats.waitedBy(channel) };
    return Object.entries(parts).filter(([, part]) => Object.keys(part).length).map(([title, part]) => `[${title}, added by guri] ${indented(JSON.stringify(part))}`).join("\n");
  }

  /** What a new channel does before it is there. */
  clearSettings(path) {
    this.readConfig();
    const channels = settingsFor(this, path);
    if (JSON.stringify(channels) !== JSON.stringify(this.config.channels)) this.saveConfig(this.config = { ...this.config, channels });
  }

  /** @param {Config} config */
  saveConfig = (config) => writeWhole(join(this.dir, "config.json"), `${JSON.stringify(config, null, 2)}\n`);

  // Who is in each channel, and what they can read

  /** @returns {any} the value of the channel, or of the closest one above, and then the one of the `bot` */
  setting(name, channel, bot) {
    const value = (channel === "/" ? { ...this.config.defaults, ...this.config.agents?.[bot] } : this.config.channels[channel])?.[name];
    if (value !== undefined) return value;
    return channel === "/" ? SETTINGS[name] : this.setting(name, parentOf(channel), bot);
  }

  /** @returns {Member[] | undefined} the two agents of a private conversation, nothing if it is not one */
  pair(channel) {
    const agents = channel.split("/").slice(0, 2).map(this.agent);
    return agents.length === 2 && agents.every(Boolean) ? agents : undefined;
  }

  /** The bots that read a channel. */
  botsIn = (channel) => this.pair(channel)?.filter(({ model }) => model).map(({ name }) => name) ?? [...new Set([...this.setting("bots", channel), ...this.attention.subscribed()])].filter((bot) => this.attention.gets(bot, channel));
  /** A private channel has a key of its own, as locks.js says. */
  fenced = (path) => Boolean(this.config.channels[path]?.private);
  byItself = (path) => this.botsIn(path).length > 0;
  isPrivate = (path) => Boolean(this.agent(path.split("/")[0]) || this.setting("private", path));
  /** The terminal and the private conversations are always there, even with nothing in them. */
  exists = (path) => Boolean(this.pair(path) && !this.pair(parentOf(path))) || this.channels().includes(this.placed(path));
  /** A path as the channel that is there has it, or the one of a view. */
  placed = (path) => pathAmong([...this.channels(), ...(this.paths ? this.views() : []).flatMap(({ channel }) => channel ?? [])], path); // config.json is read before the paths

  /** Whether that person can read and write in the channel. Being in one is being in the ones below. */
  isIn(name, path) {
    const pair = this.pair(path);
    if (pair) return pair.some((agent) => agent.name === name) && !this.people.isGuest(name) && this.sessions.isTheirs(path, name);
    if (this.sql("SELECT 1 FROM seen JOIN channels c ON c.id = channel WHERE agent = ? AND joined AND c.path = ?", name, path).length) return true;
    return path.includes("/") && !this.config.channels[path]?.private && this.isIn(name, parentOf(path));
  }

  /**
   * @param {string | number} target the id of a channel, also as the text of a number, or its path with or without a # before, or @name for the private conversation with that agent, or @name/trip for a channel inside it
   * @param {string} author
   * @returns {string} its path
   */
  pathOf(target, author) {
    if (typeof target !== "string" && typeof target !== "number") throw new Fatal("a channel is its name or its id", 400);
    if (typeof target === "number" || /^\d+$/.test(target)) {
      const known = this.channelPath(Number(target));
      if (!known || isGone(known)) throw this.people.missing(author, "that channel is not there anymore");
      return known;
    }
    const [name, ...inside] = target.startsWith("@") ? target.slice(1).split("/") : [""];
    const other = name.toLowerCase();
    const pairs = [`${other}/${author}`, `${author}/${other}`];
    const pair = pairs.find((candidate) => this.channels().some((path) => `${path}/`.startsWith(`${candidate}/`))) ?? pairs[0];
    const path = this.placed(whole(name ? [pair, ...inside].join("/") : target.replace(/^#/, "")));
    const isPage = this.isPagePath(path);
    const wrong = !this.channels().includes(path) && wrongPath(path, isPage);

    if (wrong) throw new Fatal(`"${target}" is not a valid ${isPage ? "page" : "channel"}: ${wrong}`);
    if (name && !this.agent(other)) throw this.people.missing(author, `there is nobody called ${name}`);
    return path;
  }

  /**
   * @param {string | number} target
   * @param {string} author
   * @param {boolean} [joining] they get in if they are not, unless it is private
   * @param {boolean} [isAdded] somebody who can adds them, also to a private one
   * @returns {number} the id of a channel that exists and they are in
   */
  enter(target, author, joining = false, isAdded = false) {
    const path = this.pathOf(target, author);
    const inside = this.isIn(author, path);

    if (!inside && !joining && this.people.isGuest(author)) throw this.people.missing(author);
    if (!inside && this.agent(path.split("/")[0])) throw new Fatal(`#${path} is private`, 403);
    const hidden = path.split("/").map((_, i, names) => names.slice(0, i + 1).join("/")).find((one) => this.isPrivate(one) && !this.isIn(author, one) && !(isAdded && one === path)); // the one above, or it would say what is inside
    if (!inside && hidden && this.exists(hidden)) throw new Fatal(`${/^\d+$/.test(target) ? "that channel" : `#${hidden}`} is private. Who made it, or an admin who is in it, can add people`, 403); // an id does not say its name
    if (!this.exists(path)) throw new Fatal(`there is no channel #${path}`, 404);
    if (!inside && !joining) throw Object.assign(new Fatal(`you are not in #${path}`, 403), { join: path }); // a screen offers it
    if (!inside) this.addMember(path, author);
    if (!this.channels().includes(path)) queueMicrotask(() => this.onChange()); // a private conversation that no screen knows until it is opened
    return this.channelId(path);
  }

  join = (target, author, isAdded = false) => this.enter(target, author, true, isAdded);

  addMember(path, name, joined = 1) {
    this.attention.join(name, path);
    this.sql("INSERT INTO seen (agent, channel, joined) VALUES (?1, ?2, ?3) ON CONFLICT (agent, channel) DO UPDATE SET joined = ?3", name, this.channelId(path), joined);
    if (this.sealed) this.locks.settle();
    this.onChange();
  }

  /**
   * One inside a private conversation needs a goal, and is a chat: who is in charge of it is the other one there, or between two people the author if it is `mine`. An agent starts with it.
   * @returns {number} the id of a new channel
   */
  create(target, author, by = author, goal = "", host = undefined, mine = false) {
    const path = this.pathOf(target, author);
    const inside = path.includes("/");

    if (inside) this.enter(parentOf(path), author);
    else if (this.agent(fold(path))) throw new Fatal(`${path} is the name of an agent`, 409);
    if (this.exists(path)) throw new Fatal(this.isPagePath(path) ? `there is already a page called ${path.slice(path.lastIndexOf("/") + 1)}` : `#${path} already exists`, 409);
    const pair = this.pair(path);
    if (pair) this.needAccounts(author, this.botsIn(path));
    if (pair && !goal.trim()) throw Object.assign(new Fatal("a chat inside a private conversation needs a goal: what has to be true to end it", 400), { needs: "goal" });
    if (pair) return this.chats.ask(path, author, goal.trim(), { text: goal.trim().replace(/^\//, " /"), from: this.channelId(parentOf(path)), host, mine, place: { path } }); // it is not a command
    this.clearSettings(path);
    this.addMember(path, author, MADE); // even when the one above is enough, so they stay in if this one becomes private
    const id = this.channelId(path);
    if (goal.trim()) this.startGoal(id, goal.trim());
    if (inside) this.dispatch({ channel: this.channelId(parentOf(path)), author: by, content: { text: "opened a subchannel", child: id } });
    return id;
  }

  /**
   * What a bot can use to answer in a channel: only what everybody who reads the answer could read.
   * @returns {string[]} the paths
   */
  visible(bot, channel) {
    const places = this.chats.placesOf(this.channelId(channel)).map((place) => ({ place, people: this.pair(place)?.filter(({ model }) => !model) ?? [] }));
    const canRead = (path) => places.every(({ place, people }) => path === place || (people.length ? people.every(({ name }) => this.isIn(name, path)) : !this.isPrivate(path) && this.people.guestsRead(place, path)));
    return this.channels().filter((path) => path === channel || (this.botsIn(path).includes(bot) && canRead(path)));
  }

  // The messages

  /** Reads every message once, for the bots that have not read them. */
  load(...bots) {
    const fresh = bots.filter((bot) => !this.bots.has(bot) && this.bots.add(bot));
    if (fresh.length) for (const message of this.each("TRUE")) for (const bot of fresh) this.show(bot, message);
  }

  /** Adds a message to what a bot knows, if it is one it can see. The steps of the other bots are not. */
  show(bot, message) {
    const { sent, child } = message.content;
    if (message.author === bot && child) return; // made by a tool, in the middle of a turn
    const own = message.author === bot && !sent; // what it sent to another channel can be a chat for itself
    const asks = !own && Boolean(message.content.text) && this.asks(bot, message);
    const direct = Boolean(this.pair(message.path));
    if (!own && !asks) return;
    const starter = asks ? this.attention.starterOf(message) : undefined;
    this.states.set(stateKey(bot, message.channel), this.sessions.reduced(this.stateOf(bot, message.channel), { ...message, own, asks, direct, starter, host: asks ? this.hosts.ofMessage(message) : undefined }));
    if (own) this.pass(bot, message);
  }

  /** What a bot had read when it wrote something is done in the other channels too, unless it says that it was open. A message that asks it now may have not when it arrived, like when the bot was not in the channel. */
  pass(bot, { channel, read, content: { open = [] } }) {
    for (const [key, state] of this.states) {
      const isDone = ({ id }) => id <= read && !open.includes(id);
      if (state.bot === bot && state.channel !== channel) this.states.set(key, { ...state, waiting: state.waiting.filter((row) => !isDone(row)) });
    }
  }

  stateOf = (bot, channel) => this.states.get(stateKey(bot, channel)) ?? emptyState(bot, channel);

  /** Whether a bot has to answer a message of somebody else. With `aimed`, only if it is for that bot, and not because it gets all of them. */
  asks = (bot, message, aimed = false) => this.gets(bot, message, aimed) && Boolean(message.person || opens(message) || message.content.from || !this.attention.isTooLong(message));

  /** The same, however many agents led to it. The rule is the same for people and bots, except that only people give commands. */
  gets(bot, message, aimed = false) {
    const { id = Infinity, author, person, path, content } = message;
    const bots = this.botsIn(path);
    const said = saidIn(message);
    const names = mentionsOf(said);

    if (opens(message)) return bots.includes(bot);
    if (content.from) return said.trim() !== ACK && bot === this.chats.heardBy(message);
    if (content.system || content.child || content.first || content.quiet || (!person && said.trim() === ACK) || !bots.includes(bot) || (!person && !this.canTalk(author, bot))) return false;
    if (isCommand(message)) return bot === (names.find((name) => bots.includes(name)) ?? bots[0]);
    return Boolean(this.pair(path)) || isFor(bot, { bots, names, quoted: () => content.quote && this.quotes.authorOf(content.quote), all: () => !aimed && bot !== author && id > this.attention.allSince(bot, path) });
  }

  /** The bots that a person makes answer with a text. A command is not one of them. */
  wakes = (text, path, author, quote) => text.startsWith("/") ? [] : this.botsIn(path).filter((bot) => this.asks(bot, { author, person: true, path, content: { text, quote } }));

  /** Between bots. One that spends the account of a person cannot be made to work by a bot, and cannot make others work either. */
  canTalk = (from, to) => ![from, to].some((name) => this.modelOf(name)?.account);

  /** The id of the newest message of all. */
  lastId = () => this.sql("SELECT coalesce(max(id), 0) AS id FROM messages")[0].id;

  /** The last messages of a channel before one, as a bot reads them. */
  recent = (channel, before, isHeard = () => true) => this.find("c.id = ? AND m.id < ? AND m.content ->> '$.text' <> ''", channel, before).filter((row) => row.at >= this.sessions.sinceOf(row.path) && isHeard(row))
    .slice(-RECENT_MESSAGES).map((row) => cut(label(this.quotes.whole(row), true), 2_000)).join("\n");

  /** Something changed in a channel, that a view can be showing. */
  refreshViewOf(path) {
    const view = this.views().find(({ channel }) => channel && `${path}/`.startsWith(`${channel}/`));
    if (view) this.onRefresh(view.path);
  }

  /**
   * @param {Draft} draft
   * @returns {Message}
   */
  dispatch(draft) {
    const message = this.save({ ...draft, content: { ...draft.content, sticker: this.stickers.named(draft) } });
    const { person, author, path, content } = message;

    if (content.text !== undefined) this.refreshViewOf(path);
    this.chats.changed(message);
    this.quotes.saved(message);
    for (const bot of this.bots) this.show(bot, message);
    if (!person && content.text && !content.system && !opens(message) && !content.from) {
      const others = this.botsIn(path).filter((bot) => bot !== author && this.gets(bot, message));
      if (others.length && this.attention.isTooLong(message)) this.attention.endChain(message);
      else if (others.length) this.pump();
    }
    if (!person && content.text !== undefined) this.bridges.answered(message);
    if (content.text) this.attention.away.soon();
    this.onChange(draft.id && content.text !== undefined ? message : undefined);
    return message;
  }

  /**
   * @param {string} text
   * @param {{ channel: string | number, author: string, via?: Content["via"], quote?: number, sticker?: string, host?: string, once?: number }} from `host` is the one that they chose
   * @returns {Message}
   */
  send(text, { channel: target, author, via, quote, sticker, host, once }) {
    this.readConfig(); // it may have been edited by hand
    const channel = this.enter(target, author);
    const path = this.channelPath(channel);
    if (this.holdsPages(path)) throw new Fatal(`there is no channel #${path}`, 404);
    const stranger = text.startsWith("/") && mentionsOf(text).find((name) => !this.botsIn(path).includes(name));
    if (stranger) throw new Fatal(`there is no bot called ${stranger} in ${path}`);
    if (quote) quote = this.quotes.check(quote, channel, author);
    const woken = this.wakes(text, path, author, quote);
    this.needAccounts(author, woken);
    const message = this.hosts.explain(this.dispatch({ channel, author, content: { text, via, quote, sticker, once, host: this.hosts.choose(host, author, { id: channel, path }) } }), author, host, woken[0]);
    this.pump();
    this.offers.hear(message);
    return message;
  }

  /**
   * Changes the text of a message, whoever wrote it. It wakes nobody, and it is not new for anybody.
   * @param {Message} message
   * @param {{ text: string, from: number, by: string, person: string }} change `from` is how many versions it had when they read it, and `person` who it is changed for, also when a bot does it
   * @returns {Message}
   */
  edit(message, { text, from, by, person, page }) {
    const { id, content: { system, child, first, sticker, offer }, edited: { versions } = { versions: 1 } } = message;
    if (system || child || first || sticker || isCommand(message)) throw new Fatal("that message cannot be changed", 400);
    if (!text.trim() && !page) throw new Fatal("text is missing", 400);
    if (from !== versions) throw new Fatal(`somebody changed it, and it has ${versions} versions now. Read it again, and send that number in from`, 409);
    this.people.checkEdit(id, by, person);
    if (!this.amend(message, by, { text })) return message;
    if (offer && !offer.answer) this.alter(id, { offer: null }); // its goal says what the text said before
    const [changed] = this.find("m.id = ?", id);
    for (const [bot, state] of this.states) this.states.set(bot, amended(state, changed));
    this.refreshViewOf(changed.path);
    this.chats.changed(changed);
    this.onChange(changed);
    return changed;
  }

  take = (id, person, unread) => take(this, id, person, unread);
}

export { page } from "./page.js";
export { excerptOf, hasAll, plain, wordsIn } from "./search.js";
export { LOAD, LOAD_MS, loadHere, loadOf } from "./load.js";
export { both } from "./machines.js";
export { RELEASE } from "./nono.js";
export { programsOf, underOf } from "./outside.js";
export { CLEAN, WORKSPACE, nodeOf, quote, ranOf, scriptOf } from "./shell.js";
export { Fatal, computerKey, computerOf, fold, need, readJson, writeWhole };
