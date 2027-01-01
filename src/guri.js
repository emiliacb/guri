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
 * Everything that guri does is a path, and `Path` in types.js says what one is. The key of one that can be asked for from outside is its route,
 * like "PATCH /channels/:channel", and one that only the code runs has a name, like provider/<name>/ask. The ones of the core are
 * in paths.js, and a plugin adds or replaces any number of them in its plugin.json, which plugins.js reads. No plugin is needed.
 * programs.js runs a plugin in another process.
 *
 * access.js says who is in each channel and what they can read, channels.js changes the channels, and accounts.js has the accounts of the people.
 *
 * This file is the bots, and it treats them all the same. What answers for each one is the path of a provider, which offers models,
 * or the path of an agent that a plugin brings: `Ask` in types.js says what it gets and returns. server.js lets the screens reach the paths, sessions.js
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
import { createAccess } from "./access.js";
import { createAccounts } from "./accounts.js";
import { createAttention } from "./attention.js";
import { createMembers } from "./members.js";
import { Bridges } from "./bridges.js";
import { DEFAULTS, OF_AGENTS, placedSettings, readJson, writeWhole } from "./config.js";
import { Db, FIELDS, Fatal, need, opens } from "./db.js";
import { take } from "./taking.js";
import { Logins } from "./logins.js";
import { routeOf } from "./manifest.js";
import { computerKey, computerOf, createHosts, inLinux } from "./hosts.js";
import { createErrors } from "./errors.js";
import { createPaths } from "./paths.js";
import { createPeople } from "./people.js";
import { Plugins } from "./plugins.js";
import { createQuotes } from "./quotes.js";
import { createPrograms, pluginPaths } from "./programs.js";
import { createScreens } from "./server.js";
import { Sessions } from "./sessions.js";
import { checkUserName, finishRenaming } from "./username.js";
import { fold, whole } from "./places.js";
import { editStatus } from "./statuses.js";
import { createStickers } from "./stickers.js";
import { createLater } from "./later.js";
import { createChannels } from "./channels.js";
import { createChats } from "./chats.js";
import { createOffers } from "./offers.js";
import { refusedNear } from "./refusing.js";
import { amended, emptyState, isCommand, saidIn } from "./turns.js";
import { createWork } from "./work.js";
import { indented, label } from "./label.js";
import { isFor, mentionsOf } from "./named.js";

/** @import { Member, Content, Message, Draft, State, Work, Config, Who, Path } from "./types.js" */

export const BOT = "guri";

const RECENT_MESSAGES = 30; // how many a bot gets when it reads a channel
const ABOUT_CHARS = 100; // of the profile of each person of a channel who did not ask
const LAST = 1_000; // the views that do not say their order
export const ACK = "👍"; // a bot that answers only this wakes nobody
const ASK = /^(provider|agent)\/([^/]+)\/ask$/; // the paths that answer for the bots

/** What config.json can change in each channel. One uses its own value, or the one of the closest channel above. The `bots` get what names them, unless somebody chose another thing in the options of the channel, which is in the table seen, and the first one attends the commands that name nobody. In one that is `private` nobody else can join, and whoever is in the channel above is not in it either. */
export const SETTINGS = { bots: [BOT], private: false, ...Object.fromEntries(Object.entries({ ...DEFAULTS, ...OF_AGENTS }).map(([name, { first }]) => [name, first])) };

// ─── Helpers ─────────────────────────────────────────────────────────────────────────────────────

export const cut = (value, max) => value.length <= max ? value : `${value.slice(0, max)}\n[cut: ${value.length - max} more characters]`;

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
  /** Whether there is a keychain. */
  hasKeychain = false;
  /** @type {boolean | undefined} whether the key of the messages is the one of GURI_KEY, which the next gateway takes before the one of the keychain. Nothing if there is no GURI_KEY */
  given;
  /** The keys that plugins ask for: whether there is one, and to keep or forget it. */
  hasKey = async ({ name }) => Boolean(this.keys[name]);
  setKey = async (_key, _value) => false;
  /** Ends this process, so the gateway opens again in another one. */
  restart = () => {};
  /** @type {() => Promise<string | undefined>} why it could not open again now, if it could not */
  check = async () => undefined;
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
    Object.assign(this, createAccess(this), createChannels(this), createAccounts(this));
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
    this.errors = createErrors(this);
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
    const { plugins } = this;
    let paths;
    let left;
    plugins.without = {};
    do { // again without the ones that were wrong
      left = Object.keys(plugins.without).length;
      paths = new Map(Object.entries(this.core).map(([path, one]) => [path, Object.assign(one, { path })]));
      this.hidden = pluginPaths(this, paths);
    } while (Object.keys(plugins.without).length > left);
    /** @type {Map<string, Path & { path: string, plugin?: string, function?: string, [fact: string]: any }>} */
    this.paths = paths;
    /** @type {[RegExp, string][]} what a request has to look like to be each path that is a route */
    this.routes = [...paths.keys()].filter((path) => path.includes(" ")).map((path) => [routeOf(path), path]);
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

  /** What listens to a person who writes by voice, and what corrects it. Only of a plugin that comes with guri, because its file runs in the page of everybody. */
  voiceOf(person) {
    const { path, plugin, voice, paths } = [...this.paths.values()].find((one) => one.voice && this.plugins.comesWithGuri(one.plugin) && this.can({ person }, one.by)) ?? {};
    return path && { path, file: `/plugins/${plugin}/${voice}`, paths };
  }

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

  /** A text or a value without the keys of the gateway, which a command in a machine can have printed, or a provider in an error. */
  clean(value) {
    const keys = Object.values(this.keys).filter((key) => key?.length >= 8);
    const hide = (text) => keys.reduce((rest, key) => rest.replaceAll(key, "[a secret]"), text);
    return typeof value === "string" ? hide(value) : JSON.parse(JSON.stringify(value), (_, one) => typeof one === "string" ? hide(one) : one);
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

  /** Whether a channel is a page of a view, which its errors call by that. */
  isPagePath = (path) => this.views().some(({ channel, kind }) => kind === "pages" && path.startsWith(`${channel}/`));

  /** Whether a channel is only where a view keeps its pages: nobody writes in it, and no screen shows it. */
  holdsPages = (path) => this.views().some(({ channel, kind }) => kind === "pages" && channel === path);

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
    const parts = { "What this channel has": fields, "Who is here": profiles, "Other people here": abouts, "Full names, which people see. After an @ goes the other one": names, "Who asked": asked, "What this chat waited for": this.chats.waitedBy(channel), "Plugins that the owner refused. Do not propose them again unless you are asked": refusedNear(this, channel) };
    return Object.entries(parts).filter(([, part]) => Object.keys(part).length).map(([title, part]) => `[${title}, added by guri] ${indented(JSON.stringify(part))}`).join("\n");
  }

  /** @param {Config} config */
  saveConfig = (config) => writeWhole(join(this.dir, "config.json"), `${JSON.stringify(config, null, 2)}\n`);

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
   * @param {{ channel: string | number, author: string, via?: Content["via"], quote?: number, sticker?: string, host?: string, once?: number, outside?: string }} from `host` is the one that they chose
   * @returns {Message}
   */
  send(text, { channel: target, author, via, quote, sticker, host, once, outside }) {
    this.readConfig(); // it may have been edited by hand
    const channel = this.enter(target, author);
    const path = this.channelPath(channel);
    if (this.holdsPages(path)) throw new Fatal(`there is no channel #${path}`, 404);
    const stranger = text.startsWith("/") && mentionsOf(text).find((name) => !this.botsIn(path).includes(name));
    if (stranger) throw new Fatal(`there is no bot called ${stranger} in ${path}`);
    if (quote) quote = this.quotes.check(quote, channel, author);
    const woken = this.wakes(text, path, author, quote);
    this.needAccounts(author, woken);
    const message = this.hosts.explain(this.dispatch({ channel, author, content: { text, via, quote, sticker, once, outside, host: this.hosts.choose(host, author, { id: channel, path }) } }), author, host, woken[0]);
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

export * from "./types.js";
export { page } from "./page.js";
export { excerptOf, hasAll, plain, wordsIn } from "./search.js";
export { LOAD, LOAD_MS, loadHere, loadOf } from "./load.js";
export { both } from "./machines.js";
export { RELEASE } from "./nono.js";
export { programsOf, underOf } from "./outside.js";
export { asProgram } from "./plugins.js";
export { CLEAN, WORKSPACE, nodeOf, quote, ranOf, scriptOf } from "./shell.js";
export { Fatal, computerKey, computerOf, fold, inLinux, need, readJson, writeWhole };
