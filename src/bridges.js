/**
 * The bridges: plugins that let a person write to the bots from another service. Each one has the paths bridge/<name>/open, which listens
 * until its signal ends, and bridge/<name>/send, which takes an answer there. This file is what they all share: who is who, and that
 * each answer gets there once.
 *
 * Whoever can write to a bot can run commands as the user of the gateway, so what arrives from somebody who is not linked gets no
 * answer at all, and is not saved. A person links their own id with a code that only their screen shows: a message, which others or
 * the bots could read, never has it.
 *
 * What arrives is a message of that person like any other, and its `via` says where it came from. An answer goes there if the last thing
 * that a person had written in the channel, when the bot read it, came from there. So what is left to take is computed from the
 * messages, also after the gateway opens again.
 *
 * bridges.json, in the folder of the data, has the `links`, also of the accounts that people log in with, as logins.js says, and in `sent` the last answer that each bridge took.
 */
import { join } from "node:path";
import { readJson, writeWhole } from "./config.js";
import { Fatal } from "./db.js";
import { saidOf } from "./errors.js";
import { fold, isPath, readPlace } from "./places.js";
import { placeTitle } from "./rows.js";
import { nameOf } from "./stickers.js";

const CODE_MS = 10 * 60_000;
const MOST_GIVEN = 10; // times that a service gives a message that cannot be taken: some 15 minutes, with the waits of listen()
const CODE_TRIES = 5; // wrong ones, from anybody
const LETTERS = "0123456789abcdefghjkmnpqrstvwxyz"; // 32, without the ones that look like others
const CODE = /^guri-[0-9a-z]{5}-[0-9a-z]{5}\b/i;
const MAX_WAIT_MS = 300_000;
export const STEADY_MS = 60_000; // one that lasted this long was working

/** @typedef {{ bridge: string, from: string, name: string, person: string, channel: number, to?: any, at?: number }} Link `from` is the id of the person in the service, `channel` where what they write goes, and `to` and `at` where the last thing that they wrote there can be answered and when it came */
/**
 * What a plugin gives to bridge/receive. It has to be sure of `from`: that id is the only thing that says who writes.
 * @typedef {object} Received
 * @property {string} from the id of who wrote it in the service, which nobody else can have or fake
 * @property {string} [id] the one of the message. If it arrives again it is ignored
 * @property {string} [name] of who wrote it, only to show it
 * @property {string} [text] only what they wrote: not what they quote or forward, because others can have written that
 * @property {string[]} [images] the id of each one, that its path bridge/<name>/image turns into base64. It is only asked for somebody who is linked
 * @property {{ name?: string, id: string }} [sticker] instead of the text and the images: what it is called, and its id, as the one of an image
 * @property {string} [place] where this one goes, if it is not the channel of the link, which stays as it is: the path of a channel like terminal/trip, or the name of an agent for the private conversation with it, also with what is inside. The agent goes first if both have the same name. `send` gets it again with what answers this one, and not with a notice, which is of no place
 * @property {any} [to] where the answer goes, as `send` takes it, if it is not `from`. Only that person can be there
 * @property {string} [refuse] instead of the rest, why it cannot be read. Only somebody who is linked is told
 */

/** What a person had last written in the channel of a message, when the bot that wrote it read there. */
const ASKED = "SELECT q.id FROM messages q JOIN agents p ON p.name = q.author WHERE q.channel = m.channel AND q.id <= m.read AND p.model IS NULL AND (q.content ->> '$.text' <> '' OR q.content ->> '$.deleted') ORDER BY q.id DESC LIMIT 1";

/** How long to wait before trying again, or nothing if it is useless. */
export const waitOf = (tries, error) => error instanceof Fatal ? undefined : Math.min(1_000 * 2 ** tries, MAX_WAIT_MS);

/** What went wrong, for who has no screen of guri there. */
const withoutScreen = ({ message, account }) => account ? `${message}. Do it on a screen of guri, never here` : message;

export class Bridges {
  /** @type {Map<string, { bridge: string, person: string, channel: number, until: number, tries: number }>} the ones that nobody has used yet */
  codes = new Map();
  /** @type {Map<number, { channel: number, stop: AbortController }>} by message, the ones that show that a bot is on it */
  typing = new Map();
  /** @type {Map<string, number>} how many times each message that could not be taken was given */
  given = new Map();
  /** @type {AbortSignal | undefined} it is there once the bridges are open */
  signal;

  /** @param {import("./guri.js").Guri} guri */
  constructor(guri) {
    this.guri = guri;
    this.path = join(guri.dir, "bridges.json");
  }

  names = () => [...this.guri.paths.keys()].flatMap((path) => path.match(/^bridge\/([^/]+)\/open$/)?.[1] ?? []);
  /** @returns {{ links: Link[], sent: Record<string, number> }} */
  read = () => readJson(this.path, { links: [], sent: {} });
  save(changes) {
    writeWhole(this.path, JSON.stringify({ ...this.read(), ...changes }, null, 2), 0o600);
    if (changes.links) this.guri.onSettings();
  }
  /** What each bridge took, where a new one starts from now: it cannot have anything left from before. */
  sentFor = (bridge) => ({ [bridge]: this.guri.lastId(), ...this.read().sent });
  /** Only of somebody who can still log in. */
  linkOf = (bridge, from) => this.read().links.find((link) => link.bridge === bridge && link.from === from && this.guri.agent(link.person)?.password);
  /** Changes the link of an account. */
  relink = ({ bridge, from }, changes) => this.save({ links: this.read().links.map((one) => one.bridge === bridge && one.from === from ? { ...one, ...changes } : one) });
  /** Links in the place of the ones that were it. */
  replaceLinks = (isIt, ...links) => this.save({ links: [...this.read().links.filter((one) => !isIt(one)), ...links] });
  pause = (ms) => Promise.race([Bun.sleep(ms), this.guri.stopping.promise]);

  /** Opens them all. Only the gateway does it: two at once would take the messages from each other. */
  open() {
    const stop = new AbortController();
    this.signal = stop.signal;
    void this.guri.stopping.promise.then(() => stop.abort());
    for (const name of this.names()) {
      this.save({ sent: this.sentFor(name) });
      void this.listen(name);
      this.deliver(name);
    }
  }

  async listen(name) {
    for (let tries = 0; !this.signal.aborted;) {
      const began = Date.now();
      const error = await this.guri.call(`bridge/${name}/open`, {}, { signal: this.signal }).then(() => new Error("it ended"), (error) => error);
      if (this.signal.aborted) return;
      if (Date.now() - began > STEADY_MS) tries = 0;
      const wait = waitOf(tries++, error);
      if (!wait) {
        this.guri.errors.down(`bridge/${name}/open`, error);
        return this.guri.onNotice(undefined, `${name} is off until the gateway opens again: ${error.message}`);
      }
      this.guri.onNotice(undefined, `${name} failed, trying again in ${wait / 1_000} s: ${error.message}`);
      await this.pause(wait);
    }
  }

  // What arrives

  /**
   * @param {string} bridge
   * @param {Received} message
   * @param {AbortSignal} [signal] of who gives it
   * @returns {Promise<void>} once it is saved, so the service can forget it. It throws if it has to be sent again
   */
  async receive(bridge, { id, from: sender, name = "", text = "", images = [], sticker, place, to = sender, refuse }, signal) {
    const { guri } = this;
    const from = String(sender);
    const said = text.trim();
    const [code] = (!refuse && said.match(CODE)) || [];
    const tell = (text) => guri.call(`bridge/${bridge}/send`, { to, place: code ? undefined : place, text }, { signal: this.signal }).catch((error) => guri.onNotice(undefined, `${bridge}: ${error.message}`));

    if (code) return this.useCode(code.toLowerCase(), { bridge, from, name, to }, tell);
    const link = this.linkOf(bridge, from);
    if (!link) return;
    if (refuse) return tell(refuse);
    const isText = !sticker && !images.length;
    if (isText && /^\/unlink$/i.test(said)) return tell(this.unlink(bridge, link)); // there are no settings there, and who lost their screens has to be able to end it
    if (isText) {
      let target;
      try { target = readPlace(said); } catch (error) { return tell(error.message); }
      if (target && isPath(target.slice(1))) return this.goTo(target, link, tell, place);
    }
    let channel;
    if (place !== undefined) {
      try { channel = await this.channelOf(`${guri.agent(fold(place.split("/")[0])) ? "@" : "#"}${place}`, link); } catch (error) {
        if (!(error instanceof Fatal)) throw error;
        return tell(`Nobody got this message: ${withoutScreen(error)}`);
      }
    }
    if (sticker) return this.receiveSticker(bridge, { id, from, to, place, channel }, sticker, tell, signal);

    const marks = [];
    for (const image of images) {
      try {
        marks.push(await guri.call("POST /images", { data: await this.picture(bridge, image) }, { person: link.person }));
      } catch (error) {
        if (error.stopped) throw error;
        if (!said) return tell(`I could not read the image, so nobody got this message: ${error.message}`);
        marks.push("[it came with an image that guri could not read]");
      }
    }
    signal?.throwIfAborted(); // the program that gave it is over, and the next one gives it again, with all its images
    const whole = [said, ...marks].filter(Boolean).join("\n");
    if (whole) this.write(whole, bridge, { id, from, to, place, channel }, tell);
  }

  picture = (bridge, id) => this.guri.call(`bridge/${bridge}/image`, { id });

  async receiveSticker(bridge, from, { name, id }, tell, signal) {
    let sticker;
    try { sticker = await this.guri.stickers.keep(await this.picture(bridge, id)); } catch (error) {
      if (error.stopped) throw error;
      return tell(`I could not read the sticker, so nobody got it: ${error.message}`);
    }
    signal?.throwIfAborted();
    this.write(`:${nameOf(name)}:`, bridge, from, tell, sticker);
  }

  /** Writes what arrived in the `channel` where it goes, or in the one of the link. */
  write(text, bridge, { id, from, to, place, channel }, tell, sticker) {
    const { guri } = this;
    const { person, channel: usual } = this.linkOf(bridge, from) ?? {}; // again, because it may have changed while the images arrived
    if (!person || this.isSaved(bridge, id)) return;
    this.relink({ bridge, from }, { to, at: Date.now() });
    try {
      this.showTyping(guri.send(text, { channel: channel ?? usual, author: person, sticker, via: { bridge, from, to, place, id: id && String(id) } }));
    } catch (error) {
      if (!(error instanceof Fatal)) throw error;
      return tell(withoutScreen(error));
    }
  }

  isSaved = (bridge, id) => Boolean(id) && this.guri.find("m.read IS NULL AND m.content ->> '$.via.id' = ? AND m.content ->> '$.via.bridge' = ?", String(id), bridge).length > 0;

  /** The id of a place, as @name or #channel, with what who is linked can open. */
  channelOf = async (target, { person }) => (await this.guri.call("GET /channels/:channel", { channel: target }, { person })).join;

  /** Changes where what they write goes, with @name or #channel alone, as on a screen. */
  async goTo(target, link, tell, place) {
    try {
      this.relink(link, { channel: await this.channelOf(target, link) });
      return tell(place === undefined ? `You write in ${target} now.` : `Your link writes in ${target} now. An answer to this one still goes to ${place}.`);
    } catch (error) { return tell(withoutScreen(error)); }
  }

  /** For as long as a bot has to answer that message. */
  showTyping({ id, channel, content: { via } }) {
    const path = `bridge/${via.bridge}/typing`;
    if (!this.signal || !this.guri.paths.has(path) || ![...this.guri.states.values()].some(({ waiting }) => waiting.some((row) => row.id === id))) return;
    const stop = new AbortController();
    this.typing.set(id, { channel, stop });
    this.guri.call(path, { to: via.to }, { signal: AbortSignal.any([this.signal, stop.signal]) }).catch(() => {}); // it is only a sign
  }

  // The links

  /** Makes the code that links a person, for who asked for it and nobody else. What they write from the service goes to that channel. */
  start(bridge, person, channel) {
    if (!this.names().includes(bridge)) throw new Fatal(`there is no bridge called ${bridge}. It can be ${this.names().join(", ") || "none: no bridge is on"}`, 404);
    const letters = [...crypto.getRandomValues(new Uint8Array(10))].map((byte) => LETTERS[byte % LETTERS.length]).join("");
    const code = `guri-${letters.slice(0, 5)}-${letters.slice(5)}`;
    this.forgetCodes((one) => one.bridge === bridge && one.person === person);
    this.codes.set(code, { bridge, person, channel, until: Date.now() + CODE_MS, tries: 0 });
    return { code, text: `${code} is your code for ${bridge}. Whoever sends it there writes as you: send it yourself, in ${CODE_MS / 60_000} minutes` };
  }

  /** Ends all that a person has linked in a bridge, or in all of them without one, like who cannot log in anymore. False if there was nothing in that one. */
  forget(person, bridge) {
    const isIt = (one) => one.person === person && (!bridge || one.bridge === bridge);
    const { away } = this.guri.attention;
    this.forgetCodes(isIt);
    const isLinked = this.read().links.some(isIt);
    if (isLinked) this.replaceLinks(isIt);
    if ((isLinked || !bridge) && away.of(person) && isIt({ person, bridge: away.of(person) })) away.set(person);
    return isLinked;
  }

  unlink(bridge, { person }) {
    if (!this.forget(person, bridge)) return `You have nothing linked in ${bridge}.`;
    this.guri.onChange();
    return `Done. What arrives from your ${bridge} is ignored now.`;
  }

  /**
   * Where a person can be told something that they did not ask for there: only the accounts that they linked, each bridge once. One takes it
   * `until` some hours after they wrote, if its path send says how many in `hours`.
   * @returns {{ bridge: string, to: any, until: number }[]}
   */
  waysOf(person) {
    const mine = this.read().links.filter((link) => link.person === person && link.to !== undefined && this.guri.paths.has(`bridge/${link.bridge}/send`)).sort((a, b) => b.at - a.at);
    return mine.filter(({ bridge }, i) => mine.findIndex((other) => other.bridge === bridge) === i)
      .map(({ bridge, to, at }) => ({ bridge, to, until: at + (this.guri.paths.get(`bridge/${bridge}/send`).hours ?? Infinity) * 3_600_000 }));
  }

  nameOf = ({ channel, person }) => placeTitle(this.guri, this.guri.channelPath(channel), person);

  forgetCodes(which) {
    for (const [code, one] of this.codes) if (which(one)) this.codes.delete(code);
  }

  useCode(code, { bridge, from, name, to }, tell) {
    this.forgetCodes(({ until }) => until < Date.now());
    const found = this.codes.get(code);
    if (found?.bridge !== bridge) {
      if (this.linkOf(bridge, from)) return;
      const spent = ({ tries }) => tries >= CODE_TRIES;
      const codes = [...this.codes.values()];
      for (const one of codes) if (one.bridge === bridge) one.tries++;
      if (codes.some(spent)) this.guri.onNotice(undefined, `${bridge}: somebody sent too many wrong codes, so the last one is not valid anymore`);
      return this.forgetCodes(spent);
    }
    this.codes.delete(code);
    const { person, channel } = found;
    const link = { bridge, from, name, person, channel, to, at: Date.now() };
    this.save({ sent: this.sentFor(bridge) });
    this.replaceLinks((one) => one.bridge === bridge && one.from === from, link);
    this.guri.onChange();
    this.guri.onNotice(channel, `${name || from} in ${bridge} is ${person} now. If it is not you, end it in the accounts of your settings`);
    return tell(`Here you are ${person} now, and you write in ${this.nameOf(link)}. Send @name or #channel alone to write somewhere else, and /unlink to end this.`);
  }

  // The answers

  /** A bot ended a turn. */
  answered({ id: answer, channel, read }) {
    for (const [id, one] of this.typing) {
      if (one.channel !== channel || id > read) continue;
      one.stop.abort();
      this.typing.delete(id);
    }
    const via = this.askedBy(answer)?.content.via;
    if (via) this.deliver(via.bridge);
  }

  askedBy = (answer) => this.guri.find(`m.id = (SELECT (${ASKED}) FROM messages m WHERE m.id = ?)`, answer)[0];

  /** Whether an answer goes whole to a person in the service where they asked for it. */
  takes(answer, person) {
    const { author, content: { via } = {} } = (answer.read && this.askedBy(answer.id)) || {};
    return Boolean(via) && author === person && this.guri.paths.has(`bridge/${via.bridge}/send`) && this.linkOf(via.bridge, via.from)?.person === person;
  }

  /** The next answer that a bridge has not taken, and where it goes. */
  next(bridge) {
    const [answer] = this.guri.find(`m.id > ? AND m.content ->> '$.text' <> '' AND (SELECT content ->> '$.via.bridge' FROM messages WHERE id = (${ASKED})) = ?`, this.read().sent[bridge], bridge);
    return answer && { answer, asked: this.askedBy(answer.id) };
  }

  /** Takes to a bridge what is left, one after another. It is one more job, so the gateway does not close in the middle of one. */
  deliver(bridge) {
    const { guri } = this;
    const path = `bridge/${bridge}/send`;
    const work = async () => {
      let tries = 0;
      while (!guri.stopped && guri.paths.has(path)) {
        const { answer, asked } = this.next(bridge) ?? {};
        if (!answer) return;
        const { from, to, place } = asked.content.via;
        try {
          if (this.linkOf(bridge, from)?.person === asked.author) await guri.call(path, { to, place, text: answer.content.text, id: String(answer.id), sticker: answer.content.sticker && (await Bun.file(join(guri.images, answer.content.sticker)).bytes()).toBase64() }, { signal: this.signal });
        } catch (error) {
          const wait = waitOf(tries++, error);
          if (guri.stopped) return;
          if (wait) {
            guri.onNotice(answer.channel, `${bridge} could not take an answer, trying again in ${wait / 1_000} s: ${error.message}`);
            await this.pause(wait);
            continue;
          }
          guri.attention.fail(`${bridge} could not take an answer: ${error.message}`, { channel: answer.channel, author: answer.author, asked: answer.id });
        }
        this.save({ sent: { ...this.read().sent, [bridge]: answer.id } });
        tries = 0;
      }
    };
    if (this.signal) guri.jobs.set(path, Promise.resolve(guri.jobs.get(path)).then(work).catch((error) => guri.onNotice(undefined, `${bridge}: ${error.message}`)));
  }
}

/** @param {import("./guri.js").Guri} guri */
export const bridgesPaths = (guri) => ({
  "bridge/receive": {
    by: "plugin", params: ["bridge", "from", "id?", "name?", "text?", "images?", "sticker?", "place?", "to?", "refuse?"], help: "giving guri what people write from another service",
    async run({ bridge, ...message }, { plugin, signal }) {
      if (!guri.bridges.names().includes(bridge) || guri.plugins.ownerOf(`bridge/${bridge}/open`) !== plugin) throw new Fatal(`the plugin ${plugin} does not open the bridge ${bridge}`, 403);
      try { await guri.bridges.receive(bridge, message, signal); } catch (error) {
        if (error.stopped || signal?.aborted || guri.stopped) throw error;
        // Whoever wrote it is told, and the ones after it arrive. If that cannot be done, the service gives it again, but not without end.
        const { from, to = from, place, id, text } = message;
        const { person } = guri.bridges.linkOf(bridge, String(from)) ?? {};
        guri.errors.note(error, { path: "bridge/receive", plugin, who: { person } });
        const isTold = person && await guri.call(`bridge/${bridge}/send`, { to, place, text: `Nobody got this message: ${saidOf(error)}` }).then(() => true, () => false);
        const { given } = guri.bridges;
        const key = JSON.stringify([bridge, from, id ?? text]);
        const times = (given.get(key) ?? 0) + 1;
        if (!isTold && times < MOST_GIVEN) {
          given.set(key, times);
          throw error;
        }
        given.delete(key);
        if (!isTold) guri.errors.tellOwner(`A message from ${bridge} could not be taken after ${MOST_GIVEN} times, so nobody got it. The error is in the settings, in Errors`);
      }
      return {};
    },
  },
});
