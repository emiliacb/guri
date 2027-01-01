/** What the things of guri look like: a message, a bot, a path, a view and what else goes between the core, the plugins and the screens. guri.js exports them. */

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
 *   - `draft`: comes with a `system` text. The name of the plugin that the bot made and that waits for the yes of the owner, or that they `refused`.
 *   - `hears`: comes without a `text`. The name of a plugin that the person turned `on`, or not, to hear that channel.
 *   - `start`: comes with a `text`. The bot forgets everything before it in that conversation, and keeps this summary if it is not empty.
 *   - `via`: comes with the `text` that a person wrote from a bridge. Its name, who they are there, where the answer goes, the place that it was written to if it says one, and the id of the message.
 *   - `outside`: comes with the `text` of a person. The program that wrote it for them, like another AI that they let in with login/grant.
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
 * @property {string} [draft]
 * @property {boolean} [refused]
 * @property {string} [hears]
 * @property {boolean} [on]
 * @property {{ bridge: string, from: string, to: any, place?: string, id?: string }} [via]
 * @property {string} [outside]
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

/** @typedef {{ server?: { listen?: string, url?: string, proxies?: string[], web?: boolean }, defaults?: Record<string, any>, channels: Record<string, Record<string, any>>, agents?: Record<string, Record<string, any>>, plugins?: Record<string, any>, shortcuts?: { move_key?: string, people?: Record<string, Record<string, string>> }, talks?: Record<string, Record<string, { at?: number }>>, sidebars?: Record<string, { places?: any, favorites?: (number | string)[] }>, colors?: Record<string, { start: string, end: string, accent: string }>, roles?: Record<string, string> }} Config skills/edit-config says what each field is */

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
 * @property {{ id: number, created: number, person: string, token: string, only?: string, outside?: string }} [screen] the session of the request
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
 * @property {string} [settings] the section of GET /settings where what it returns goes: "plugin" for the one of its plugin, "bridge" for the accounts of who linked one with its bridge, "machines", or "agent" for each agent, whose name comes in `agent`. It is { title?, options }, for the person who asks: what an admin or the owner has to reach, by its `by`, is for everybody, and the rest of each person. settings.js says what an Option is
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
 * @property {string} [voice] only of a plugin that comes with guri: the path takes a `channel` and the `text` that was heard, and returns it corrected, and this is the file of its folder that listens in a browser, as Heard in dictation.js says. In `listens` is the one that listens in a computer, which the window takes from the plugin of its own computer, and gives it `microphone`, `ask`, `folder` and `languages` too. Its `paths` are the `language` of who asks, and `save`, which gets their `corrections`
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

export {};
