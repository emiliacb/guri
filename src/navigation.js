/** What the keys do in a conversation and around it, the same way in every screen. The browser loads this file too. */
import { createAdditions } from "./additions.js";
import { createCenter } from "./center.js";
import { createChanges } from "./changes.js";
import { createDictation } from "./dictation.js";
import { createEditing } from "./editing.js";
import { ACROSS, STEP, createShortcuts, hints, moves } from "./keys.js";
import { createPeeks } from "./peeks.js";
import { readPlace } from "./places.js";
import { createQuestion } from "./question.js";
import { renameOf } from "./options.js";
import { createQuoting } from "./quoting.js";
import { createSecrets } from "./secrets.js";
import { createSeeker } from "./seek.js";
import { createSidebars, withPeople } from "./sidebar.js";
import { createTelling } from "./telling.js";
import { channelText } from "./thread.js";
import { createUnfolding } from "./unfolding.js";
import { byId } from "./view.js";
import { createLinkWords, markChosen } from "./links.js";
import { isAgent, shownName, shownPlace, storedAs, userName } from "./who.js";
import { linksFor, wordsFor } from "./words.js";

const TYPED = new Set(["?", "alt+shift+left", "alt+shift+right"]); // for the text when they are not a shortcut
const HELD_MS = 110; // two Backspaces closer than this are one that is held down

/**
 * What the keys do with the sidebars, the commands and the subchannels on the screen, before the text gets them.
 * @param {object} options
 * @param {any} options.app
 * @param {{ text: () => string, before: () => string, replace: (typed: string, word: string) => void, set: (text: string) => void, swap?: (from: number, to: number, text: string) => void }} options.field where the
 *   person writes: all the text, the part before the cursor, how to put a word where there was the start of one, and for a screen that listens, as createDictation() takes it, how to change a part
 * @param {() => import("./opened.js").Opened[]} options.cards what opened() gives that can be seen, from top to bottom
 * @param {(text: string) => any} options.copier copies a text
 * @param {() => void} options.redraw everything
 * @param {() => (address?: string) => void} [options.opens] starts to open an address out of guri, which it takes then, or nothing if there is none.
 *   A UI without it copies the address
 * @param {(file: { name: string, blob: Blob }) => string | Promise<string>} options.keeps leaves a file that was downloaded where the person can open it, and says where
 * @param {"terminal" | "browser"} [options.keys] which ones of keys.js it has. A UI without it does not show their list
 * @param {(path: string) => string} [options.readPicture] the image of a file, in base64, for a UI where a file is chosen by its path
 * @param {(channel: number) => void} [options.pickPicture] opens what chooses the file of the picture of a channel, in the others
 * @param {any[]} [options.modes] for createCenter()
 * @param {boolean} [options.showsHalf] for createCenter()
 * @param {() => boolean} [options.titles] shows or hides the titles of a page where the keys can, for createCenter() as `listsTitles`
 * @param {() => Record<string, (() => void) | undefined>} [options.adds] for createAdditions()
 * @param {() => Function | undefined} [options.listener] for createDictation(), in a screen that can have a microphone
 * @param {"ctrl" | "cmd"} [options.main] the main key of who did not choose one
 * @param {() => void} [options.hide] shows or hides the left sidebar
 * @param {(where: string, step: 1 | -1) => void} options.widen makes a sidebar a step wider or narrower, and keeps it
 * @param {(row?: any) => void} [options.menu] shows the options of a row of the center, or without one of the channel on the screen, in a UI that has menus
 * @param {(asked: { title: string, confirm: string, run: () => void }) => void} [options.sure] for createSidebars()
 * @param {(did: { text: string, undo?: () => void }) => void} [options.told] for createSidebars()
 * @param {(part: string, step: 1 | -1) => void} [options.resize] for createSidebars()
 * @param {(section?: string) => void} [options.openSettings] what /settings does. A UI without it does not offer the command
 * @param {() => boolean} [options.listsAll] for createSeeker()
 * @param {() => import("./options.js").Option[]} [options.mine] more of what the person can do, for a UI without its own menu for it
 * @param {{ isThere: () => boolean, hasKeys: () => boolean, enter: () => void, leave: () => void }} [options.above] a part over all the others, with its own keys
 */
export function createNavigation({ app, field, cards, copier, redraw, keys, modes, showsHalf, main, hide, widen, menu, openSettings, form, adds, told, resize, opens, keeps, sends, titles, readPicture, pickPicture, sure, mine = () => [], listener = () => undefined, above, listsAll }) {
  const { state } = app;
  const drawer = { chosen: 0, hidden: false }; // the words that fit, which Escape hides until something is typed
  let passed; // the text of a page whose links were not completed
  const opened = createUnfolding({ app, field, cards, go });
  let done; // what was just done, for a moment
  let taking = false; // a message that waited, to edit it
  let titled; // the field of another name over the conversation, in a UI that has no one of its own
  const erased = { at: 0, times: 0 }; // the last Backspace, and how many in a row found nothing to erase

  const shortcuts = createShortcuts({ mine: () => app.me().keys ?? {}, terminal: keys === "terminal", usual: main, inSidebar: () => sides.isOpen(), added: () => additions.all() });
  const dictation = createDictation({ app, field, listener, isFree: () => center.hasInput() && !secrets.asking(), redraw });
  const additions = createAdditions({ app, field, adds: () => ({ ...adds?.(), voice: dictation.can() ? dictation.toggle : undefined }), edit, shortcuts, terminal: keys === "terminal" });
  const changes = createChanges({ app, redraw });
  const editing = createEditing({ app, field, redraw });
  const optionsFor = createLinkWords(app, redraw);
  /** Without a `start` it is the place over the field. While no conversation is open that one only says who the next message goes to, and it can be `missing`. */
  const seek = (start, missing) => {
    release();
    const word = start === "" ? app.views().find(({ path }) => path === center.shown()?.path)?.in : undefined; // only the whole search, of what is open
    if (start?.inside) seeker.openInside(start.inside);
    else seeker.open(start, { stays: start === undefined && state.channel === null, missing, pieces: word ? [{ name: "in", value: word }] : [] });
    redraw();
  };
  const chooseHost = () => {
    release();
    seeker.openHosts();
    redraw();
  };
  const sides = createSidebars({
    app, go, edit, download, redraw, adds: menu ? undefined : () => additions.list().map((one) => ({ ...one, help: one.key })), pickPicture, readPicture, setPicture: (id, data) => center.setPicture(id, data), told, resize, sure, opens: opens ?? (() => (address) => address && copy(address, copier)), peek: (channel) => peek(channel), shortcuts, seek, says: (id) => telling.options(id), view: (path) => center.open(path), openRow: (path, row) => center.openRow(path, row), asks: (path, action) => center.perform(path, action), createPage: (name, inside) => center.create(name, inside), changes, log: (place) => center.openLog(place), copies: (id) => textOfPage(id),
    /** Without menus, the place that is open gets its name over the conversation, however it is asked. */
    retitled(id) {
      if (menu || id !== state.channel || center.covers()) return false;
      retitle(id);
      return true;
    },
    /** The ways to see the page that is open, for the options of its channel. */
    modesOf(id) {
      const { page } = (id === state.channel && center.shown()) || {};
      return page && !page.archived ? [center.modes.map(({ name, title }) => ({ title, checked: name === page.mode, run() { center.show(name); redraw(); } }))] : [];
    },
    mine: () => [mine(), [{ title: "Log out", run: app.quit }]], settings: openSettings,
  });
  /** What copies the page of a channel, while it is the one that is open. */
  function textOfPage(id) {
    const { channel, body } = center.shown()?.page ?? {};
    return channel === id && body.text ? () => copy(body.text, copier) : undefined;
  }
  const quoting = createQuoting({ app });
  const center = createCenter({ app, column: () => sides.column(), favorite: (one) => sides.parts.favorite(one), askPage: () => sides.askPage(), changes, act: sides.act, form, edit, go, seek, change: editing.start, quote: quoting.start, takeOut: (id) => takeBack(id).then(quoting.leave), find, copy: (text) => copy(text, copier), redraw, modes, showsHalf, pointed: keys === "browser", picksCodes: keys === "terminal", listsTitles: titles, readPicture, openSettings });
  const question = createQuestion({ app, field, edit });
  const telling = createTelling({ app, field, edit, go, warn, write: release, isAsked: () => Boolean(question.shown()) });
  const seeker = createSeeker({ app, go, find, redraw, known: () => withPeople(app), listsAll });
  const peek = createPeeks(app, redraw);
  /** A channel inside a private conversation is a chat, and what is written is its goal. Between two people, any of them can be the one who does it. */
  app.onGoal = (given, stays) => {
    const [place, who] = given.startsWith("@") ? [storedAs(given), storedAs(given).slice(1).split("/")[0]] : [given];
    const ways = who && who !== app.me().name && !isAgent(app, who) ? [[`Ask ${shownName(app, who)}`], ["I do it", true]] : [[`Create ${who ? userName(place) : place}`]];
    seeker.openList((text) => text.trim() ? ways.map(([title, mine]) => ({ id: title, title, help: text.trim(), run: () => app.visit(place, { goal: text.trim(), stays, mine }).catch(warn) })) : [], { heading: `The goal of ${shownPlace(app, place)}`, hint: "what has to be true to end it" });
    redraw();
  };
  const secrets = createSecrets({ app, field, edit, redraw, copy: (text) => copy(text, copier) });

  /** Who goes to a channel where they are not can subscribe to it, and it never happens on its own. */
  app.onJoin = (path) => {
    release();
    seeker.openList(() => [{ id: path, title: `Subscribe to #${path}`, help: "", run: () => edit("PUT /channels/:channel/members/:name", { channel: path, name: state.person }).then((output) => output && go(`#${path}`)) }], { heading: "Subscribe", hint: "you are not in it yet" });
    redraw();
  };

  /** To a channel, or to the conversation with a person that is not there yet. */
  function go(channel) {
    state.showsColumn = false;
    if (editing.now() && channel !== state.channel) editing.leave(); // it is of the conversation that is left
    if (channel !== state.channel) titled = undefined;
    if (typeof channel === "string") return void app.visit(channel).catch(warn).finally(redraw);
    Object.assign(state, { channel, scroll: (erased.times = 0), center: undefined, beside: undefined, to: undefined });
  }

  /** To the message that another one quotes, also if it is older than the ones that are here. */
  async function find({ id, channel }) {
    if (channel !== state.channel) go(channel);
    if (await app.jump(channel, id).catch(warn) && channel === state.channel) center.find(`message ${id}`);
    redraw();
  }

  function warn({ message }) {
    state.notice = message;
    redraw();
  }

  /** Asks the gateway for a change, and says what went wrong. */
  function edit(path, input) { return app.call(path, input).catch(warn); }

  /** Brings the file that a path answers. */
  function download(path, input) { return app.download(path, input).then(keeps).then((where) => tell(`Saved in ${where}`)).catch(warn); }

  function tell(text, ms = 5_000) {
    clearTimeout(done?.timer);
    done = { text, timer: setTimeout(() => { done = undefined; redraw(); }, ms) };
    redraw();
  }

  /** Copies with the function of the plugin, if there is one, and says so for a moment. @returns {Promise<true | undefined>} if it was copied */
  async function copy(text, run) {
    if (!text.trim() || !run) return;
    try {
      await run(text);
      tell("copied", 2_000);
      return true;
    } catch ({ message }) { warn({ message: `could not copy: ${message}` }); }
  }

  /** Leaves the keys for the text. */
  function release() {
    above?.leave();
    sides.close();
    center.rest();
    opened.rest();
    drawer.chosen = 0;
  }

  /** Writes another name of the channel on the screen over the conversation. */
  function retitle(id) {
    release();
    titled = { ...renameOf(app, id, edit), title: true };
  }

  /** Closes the small field that is open. A sidebar goes back to the row that was getting a name, and without one it gives up the keys. */
  function leave() {
    titled = undefined;
    sides.leaveName();
    center.leaveName();
    seeker.leave();
  }

  /** What completes the word that is being typed: a name of a page while one is changed, or a command or a name. */
  function words() {
    if (editing.now() ? passed === field.text() : drawer.hidden || !center.hasInput()) return { items: [], choosing: false };
    const links = field.completes?.() ? { items: [], choosing: false } : linksFor(optionsFor, field.text(), field.before().length);
    return editing.now() || links.choosing ? links : wordsFor(app, field, { hides: openSettings ? [] : ["settings"] });
  }
  function complete({ word, space, post }) {
    drawer.chosen = 0;
    field.replace(words().typed, word + (space ? " " : ""));
    void markChosen(app, post);
  }

  /** The lists that go in the drawer. The first one that is open is there, and the words are when the others are not. */
  const lists = [
    { shown: sides.question, pick: sides.pick },
    { shown: seeker.drawer, pick: seeker.finish },
    { shown() { const { choices, chosen } = center.naming() ?? {}; return choices && { items: choices, chosen }; }, pick(index) { center.takeChoice(index); void finish(center.naming().choices[index].title); } },
    { shown() { const { items, choosing } = words(); return { items, chosen: choosing ? drawer.chosen : -1 }; }, pick(index) { const word = words().items[index]; if (word) complete(word); } },
  ];
  const openList = () => lists.find(({ shown }) => shown());

  /** What can be done with a row of a sidebar, or of what is in the center. */
  const options = (where, id) => where === "center" ? center.options(id) : sides.options(where, id);
  function openMenu(where, id, is) {
    if (where === "center") sides.offer(options(where, id).flat());
    else sides.menu(where, id, is);
  }

  /** The small field that is open, apart from the one of the messages: the `start` of its text, a `hint`, and whether it is for the `place`. It is the same object until it is closed. */
  const small = () => titled ?? sides.naming() ?? center.naming() ?? seeker.asked();

  // ─── What the keys do with the text ────────────────────────────────────────────────────────────

  /** What a key does in the words that fit. False if it is for the text. */
  function pressWord(key) {
    const { items, whole } = words();
    if (moves(drawer, key, items.length)) return true;
    const word = items[drawer.chosen] ?? items[0];
    const takes = key === "tab" || (key === "enter" && whole !== word.word); // Enter only runs a name that is complete
    if (takes) complete(word);
    else drawer.chosen = 0;
    return takes;
  }

  /** A Backspace with nothing written takes the quote away, and two leave the channel. Holding it down to erase a text does not. */
  function erase() {
    const held = Date.now() - erased.at < HELD_MS;
    erased.at = Date.now();
    if (!field.text() && quoting.now()) {
      if (!held) quoting.leave();
      return true;
    }
    erased.times = held || field.text() ? 0 : erased.times + 1;
    if (erased.times < 2 || state.channel === null) return false;
    go(null);
    return true;
  }

  /** Takes back a message that waits, and what it quoted is quoted again. With `edits` only one that nobody read, to write it again. @returns {Promise<string | undefined>} what it said */
  async function takeBack(id, edits) {
    const { quote } = byId(app.messages(state.channel), id)?.content ?? {};
    const taken = await edit("DELETE /messages/:id", { id, unread: edits || undefined });
    if (taken && quote?.channel === state.channel) quoting.start(quote);
    return taken?.text;
  }

  /** The last message of the person that still waits goes back to where it was written. False if there is none, or something is written. */
  function takeLast() {
    if (taking) return true;
    const last = !field.text() && app.messages(state.channel).findLast(({ waiting, author }) => waiting && author === state.person);
    if (!last) return false;
    taking = true;
    void takeBack(last.id, true)
      .then((text) => text && field.set([text, field.text()].filter(Boolean).join("\n"))) // something can have been typed meanwhile
      .finally(() => { taking = false; redraw(); });
    return true;
  }

  /** What a key does while the text has the keys. False if it is only typed. */
  function pressText(key) {
    if (key === "backspace" && erase()) return true;
    const { choosing } = words();
    if (choosing ? pressWord(key) : (!field.text() && question.press(key)) || (key === "up" && opened.picked() === undefined && takeLast()) || opened.press(key)) return true;
    drawer.hidden = !choosing && Boolean(STEP[key]); // a command from the history must not catch the next arrow
    drawer.chosen = 0;
    return false;
  }

  // ─── What they do from anywhere ────────────────────────────────────────────────────────────────

  /** To another conversation, without leaving what is being written: how many steps, and whether only to what waits for the person. */
  const jump = (step, waits) => () => {
    const next = sides.near(step, waits);
    leave();
    release();
    if (next) go(next);
    else tell(waits ? "nothing else waits for you" : "there is no other conversation");
  };

  /** Moves the edge of the sidebar that has the keys. */
  const pull = (to) => () => sides.where() && widen(sides.where(), (to === "right") === (sides.where() === "right") ? -1 : 1);

  /** To the screen where no conversation is open. */
  function home() {
    leave();
    release();
    go(null);
  }

  const anywhere = new Map(Object.entries({
    "ctrl+k": () => { leave(); seek(""); },
    "ctrl+g": home,
    ...(hide && { "ctrl+b": hide }),
    ...(keys && { "?"() {
      leave();
      release();
      seeker.openList((text) => shortcuts.listOf(text, { master: app.master(), press: api.press }), { heading: "Keys", hint: "a key, or what it does", isKeys: true });
    } }),
    "alt+up": jump(-1), "alt+down": jump(1), "ctrl+p": jump(-1), "ctrl+n": jump(1), "alt+shift+up": jump(-1, true), "alt+shift+down": jump(1, true),
    "alt+shift+left": pull("left"), "alt+shift+right": pull("right"),
    ...(openSettings && { "ctrl+t"() { release(); openSettings(); } }),
    ...(above && { "ctrl+l"() { leave(); release(); if (above.isThere()) above.enter(); else tell("there is no other workspace"); } }),
  }));

  /**
   * Gives the keys to the next part, or to the one before: the text, the left sidebar, the center if there is something to choose in it, the right
   * sidebar, and what is over all of them. What covers the conversation covers the text too.
   */
  function turn(step) {
    const now = above?.hasKeys() ? "above" : sides.where() ?? (center.hasKeys() ? "center" : "text");
    const has = { text: center.hasInput(), left: !sides.isBare("left"), column: Boolean(sides.column()?.isSeen) || center.shown()?.kind === "places", center: !center.hasInput() || center.shown()?.kind === "pages" || Boolean(center.beside()), right: !sides.isBare("right"), above: Boolean(above?.isThere()) };
    const parts = Object.keys(has).filter((one) => has[one] || one === now);
    const next = parts.at((parts.indexOf(now) + step) % parts.length);
    release();
    if (next === "center") center.pick();
    else if (next === "above") above.enter();
    else if (next !== "text") sides.enter(next);
  }

  /** Escape goes back from where the keys are to the text, and there it takes the quote away or stops the work. */
  function escape() {
    if (sides.column()?.isOver) return sides.closeColumn();
    const inText = !sides.isOpen() && !words().items.length;
    if (inText && center.leave()) return true;
    if (inText && telling.now()) {
      telling.leave();
      return true;
    }
    if (inText && opened.picked() === undefined && quoting.now()) quoting.leave();
    else if (inText && opened.picked() === undefined && app.work(state.channel)) edit("DELETE /channels/:channel/turn", { channel: state.channel });
    release();
    drawer.hidden = true;
    return true;
  }

  /** Whether there is nothing to choose in the center, and so its keys are for its column, or nothing more before the one that is below it. */
  function goesToColumn(key) {
    const [view, last, column] = [center.shown(), center.stops().at(-1), sides.column()];
    if (!last) return view && (column?.isSeen || view.kind === "places");
    return key === "down" && view?.kind === "places" && !view.isBeside && column?.hasRows && center.chosen() === last.id;
  }

  /** What a key does. `isShortcut` is false for a Tab or a ? that are only typed, because the person has others for what they did. */
  function attend(key, isShortcut) {
    if (key !== "backspace") erased.times = 0;
    if (secrets.asking()) return secrets.press(key);
    if (isShortcut && additions.press(key, center.hasInput())) return true;
    if (anywhere.has(key) && (isShortcut || !TYPED.has(key))) {
      anywhere.get(key)();
      return true;
    }
    const covers = center.covers();
    if (editing.now() && !sides.isOpen() && !covers) {
      const { choosing } = words();
      if (key !== "escape") return choosing && pressWord(key);
      if (choosing) passed = field.text();
      else editing.cancel();
      return true;
    }
    if (!sides.question()) {
      const step = { tab: 1, "shift+tab": -1 }[key];
      if (step && keys === "terminal" && isShortcut && !small() && (!field.text() || sides.isOpen() || center.hasKeys() || above?.hasKeys())) {
        turn(step);
        return true;
      }
      if (key === "escape" && !(sides.isOpen() && sides.parts?.carried())) return escape();
    }
    if (sides.isOpen()) return sides.press(key);
    if (key === "ctrl+o" && center.hasKeys() && options("center", center.chosen()).length) {
      if (menu) menu(center.chosen());
      else openMenu("center", center.chosen());
      return true;
    }
    const { sticker, word } = (key === "ctrl+o" && words().choosing && words().items[drawer.chosen]) || {};
    if (sticker) {
      removeSticker(word.slice(1, -1));
      return true;
    }
    if (goesToColumn(key) && (STEP[key] || key === "enter")) {
      sides.enter("column");
      return true;
    }
    const attended = center.press(key);
    if (attended !== undefined) return attended;
    if (ACROSS[key]) {
      if (opened.turnPicked(key)) return true;
      if (field.text() && center.hasInput()) return false;
      release();
      sides.enter(key === "left" && sides.column()?.isSeen ? "column" : key);
      state.notice = "";
    } else if (key === "ctrl+x") center.pick();
    else if (key === "ctrl+o" && !covers) {
      if (menu) menu();
      else sides.menu(undefined, state.channel ?? state.to);
    } else return pressText(key);
    return true;
  }

  /** The `part` where the keys are, what there is to know there, and some of its keys. */
  function whereabouts() {
    if (above?.hasKeys()) return { part: "Workspaces", ways: [...hints({ "left right": "choose", enter: "opens" }), ...shortcuts.hintsOf("Anywhere", "options")] };
    if (secrets.asking()) return { part: "Account", ways: hints({ enter: "saves", escape: "cancels" }) };
    if (titled) return { part: "Another name", ways: hints({ enter: "renames it", escape: "cancels" }) };
    if (seeker.asked()) return { part: seeker.asked().heading ?? "Search", ways: hints({ enter: "goes", "up down": "choose", escape: "cancels" }) };
    if (sides.isOpen()) return sides.hints();
    if (center.naming()) return { part: center.naming().hint, ways: hints({ ...(center.naming().time && { "up down": "moves the day, or what the cursor is on" }), ...(center.naming().choices && { "up down": "choose" }), enter: "goes on", escape: "cancels" }) };
    const [first, ...others] = ways() ?? [];
    if (editing.now() && first) return { part: first.text, ways: others };
    if (first) return { part: center.shown()?.title || "Messages", ways: [...(goesToColumn() ? hints({ "up down": "choose" }) : []), first, ...others] };
    if (question.shown()) return { part: "Question", ways: [...hints({ "up down": "choose", enter: "answers" }), { text: "or write yours" }] };
    if (keys === "terminal" && /^:[^\s:]*$/.test(field.text())) return { part: "Stickers", ways: [...(words().choosing ? hints({ enter: "writes it", "ctrl+o": "removes it" }) : []), { text: "paste or drop an image here to make one" }] };
    const { goal, ...open } = byId(app.places(), state.channel) ?? {}; // its goal is over the conversation
    return { part: "Text", info: channelText(open), ways: shortcuts.hintsOf("Text", "enter", field.text() ? "shift+enter" : "next-part", "search", "options") };
  }

  /** What can be done now with a message or in the center, each one with what a click does, or the `key` that it is. */
  function ways() {
    if (seeker.asked() || sides.isOpen()) return;
    const { author, title } = editing.now() ?? {};
    return author && !center.covers() ? [{ text: title ? `Writing ${title}` : `Changing what ${author === state.person ? "you" : shownName(app, author)} wrote` }, ...hints({ enter: "saves", escape: "leaves it as it was" })] : center.ways();
  }

  /** What did not reach the gateway goes back to the field. */
  const send = (text, quoted) => {
    sends?.(); // who writes goes to the end, also from far up
    return app.send(text, state.channel, quoted).then((sent) => {
      if (sent === false) field.set([text, field.text()].filter(Boolean).join("\n"));
      if (sent === false && quoted) state.quoting = quoted;
    });
  };

  app.onReopen = () => tell("guri is open again");

  const isBack = ({ text }) => field.text().trim() === text;
  /** What came back and had arrived leaves the field, unless the person changed it. */
  app.onArrived = (message) => {
    if (!isBack(message)) return;
    field.set("");
    if (message.quoted) quoting.leave();
    redraw();
  };
  /** What came back is another message once its text changes, even if it is written again as it was. Enter empties the field just before it sends it. */
  const forgetBack = () => { if (state.unsure && !isBack(state.unsure)) queueMicrotask(() => { if (state.unsure && !isBack(state.unsure)) state.unsure = undefined; }); };

  /** What was written goes to who has asked for it, or to the conversation. */
  function submit(text) {
    if (!secrets.asking()) Object.assign(state, { notice: "", scroll: 0 });
    if (secrets.submit(text)) return;
    if (editing.now()) return void (dictation.sent(text, state.channel), editing.save(text));
    if (text === "/quit") return app.quit();
    if (openSettings && /^\/settings(\s|$)/.test(text)) return openSettings(text.slice("/settings".length).trim());
    if (app.link && text) return void (field.set(text), redraw()); // it waits in the field for the gateway
    const from = state.channel;
    try {
      const place = readPlace(text);
      const quoted = text && !place && !text.startsWith("/") ? quoting.take() : undefined;
      if (state.channel === null && text && !place) {
        if (!app.placeName(state.to)) {
          field.set(text);
          return seek(undefined, true);
        }
        go(state.to);
        if (question.shown()) return void (dictation.moved(), field.set(text), redraw()); // nobody answers what they have not seen
      }
      if (text) dictation.sent(text, from);
      if (text && !place && !text.startsWith("/") && !quoted && (telling.submit(text) || question.submit(text))) return redraw();
      if (text) send(text, quoted);
    } catch (error) {
      field.set(text);
      warn(error);
    }
    redraw();
  }

  /** A sticker from the picker goes alone, and what is half written stays. While no conversation is open it goes to the place over the field, as a message does. */
  function sendSticker(text) {
    Object.assign(state, { notice: "", scroll: 0 });
    if (state.channel === null) {
      if (!field.text()) return submit(text);
      if (!app.placeName(state.to)) return seek(undefined, true);
      go(state.to);
      if (question.shown()) return redraw();
    }
    send(text, field.text() ? undefined : quoting.take());
    redraw();
  }

  /** Asks before it. */
  function removeSticker(name) {
    drawer.chosen = 0;
    sides.act(undefined, { title: "remove", confirm: `:${name}: goes away from your stickers, and the messages that have it keep it`, path: "DELETE /stickers/:name", input: { name } });
    redraw();
  }

  /** Enter in the small field. Without a name nothing happens, and it stays open if something is wrong. */
  async function finish(text) {
    if (seeker.asked()) return seeker.finish();
    const asked = titled ?? center.naming() ?? sides.naming();
    const name = text.trim();
    if (!name || !asked || asked.sent) return;
    asked.sent = true;
    const saved = await asked.save(name);
    asked.sent = false;
    for (const part of [sides, center]) if (saved && asked === part.naming()) part.leaveName();
    if (saved && asked === titled) titled = undefined;
    redraw();
  }

  /** What the mouse and the small fields do, and then everything is drawn again. */
  const drawn = Object.fromEntries(Object.entries({
    click: sides.click, enter: sides.enter, unfold: sides.unfold, grow: sides.grow, choose: sides.choose, menu: openMenu, offer: sides.offer, askPage: sides.askPage, finish, leave, home,
    retitle,
    /** A click on a subchannel. */
    open(channel) {
      release();
      go(channel);
    },
    /** A click on the part of a name that a view keeps. */
    openView: (path) => { release(); center.open(path); },
    /** A click on what opened() gives: it goes to the channel of one that has it, and opens or closes the others in their place. */
    pressOpened(one) {
      release();
      opened.enter(one);
    },
    turnOpened: opened.turn,
    /** Hides the column of what is in the center, or shows it. Without room for both it opens over the text, or a terminal goes back to what the column has. */
    turnColumn() {
      if (sides.column().isSeen) return sides.closeColumn(); // the keys can be what shows it
      if (state.isNarrow && center.goesBack()) return keys === "terminal" ? center.back() : state.showsColumn = true;
      sides.close();
      state.hidesColumn = false;
    },
    /** A click on one of the things in the drawer: an option of a row, a place, or a word to complete. */
    pick(index) { if (index >= 0) openList().pick(index); },
    /** What is written in the small field now, or a step up or down in what fits. */
    type: (text, step) => center.naming()?.choices ? center.chooseIn(text, step) : seeker.type(text, step),
    /** The mouse is over one of what fits. */
    near: seeker.near,
    /** Takes away an operator of the search, or the last one. */
    drop: seeker.drop,
  }).map(([name, run]) => [name, (...what) => { void run(...what); redraw(); }]));

  const api = {
    ...drawn,
    /** Tab in the search. @returns {boolean} whether it completed an operator */
    complete: () => { const isDone = seeker.complete(); if (isDone) redraw(); return isDone; },
    /**
     * @param {string} pressed up, down, left, right, enter, tab, escape, a combination like ctrl+k, or anything else for what is typed
     * @returns {boolean} false if it is for the text
     */
    press(pressed) {
      const shortcut = pressed.length === 1 && field.text() ? undefined : shortcuts.read(pressed);
      const taken = attend(shortcut ?? pressed, Boolean(shortcut));
      redraw();
      return taken;
    },
    submit,
    dictation,
    sendSticker,
    removeSticker,
    copy,
    seek,
    /** The button of the computer: the places to choose from, or the settings if there is none. */
    chooseHost: () => { if (app.computer().settings) { release(); openSettings(app.computer().settings); } else chooseHost(); },
    additions: additions.list,
    /** What app.computer() says, while an agent is going to work with what is written, or one failed or is on its way. */
    computer() {
      const now = app.computer();
      return now && (now.failed || now.moves || small()?.over === "host" || app.wakes(state.channel ?? state.to, field.text(), quoting.now())) ? now : undefined;
    },
    edit,
    download,
    small,
    ways,
    asking: secrets.asking,
    connect: secrets.connect,
    cancel: secrets.cancel,
    done: () => done?.text,
    picked: opened.picked,
    /** What withOpened() says of what threadOf() gives. */
    opened: opened.within,
    /** What is over the field while no conversation is open. */
    greeting: "What are we working on?",
    /** What to choose from. `chosen` is -1 when there is nothing to choose. */
    drawer() {
      forgetBack(); // every screen draws this after each key
      return openList().shown();
    },
    /** What createSidebars() says of a side. */
    sidebar: sides.sidebar, sideOf: sides.sideOf,
    /** The side that has the keys, if there is one. */
    focused: () => sides.where() && sides.sidebar(sides.where()),
    parts: sides.parts, moving: sides.moving,
    alone: sides.alone,
    news: sides.news,
    /** What createSidebars() says of the navigation of what is in the center. */
    column: sides.column, hasView: sides.hasView,
    /** What can be done with a row, in groups, for a UI that has menus. The other ones show it in the drawer with Ctrl+O. */
    options,
    center,
    question,
    telling,
    quoting,
    /** A click on what a message quotes. */
    find,
    takeBack,
    editing,
    changes,
    shortcuts,
    /** A click outside of what is open, which hides the words too, as Escape does. */
    outside() {
      if (editing.now()) passed = field.text();
      else if (words().items.length) drawer.hidden = true;
      release();
    },
    /** Something was pasted. */
    close: release,
    /** What to say in the input while nothing is written. */
    placeholder() {
      if (editing.now()) return "";
      if (state.channel === null && !app.placeName(state.to)) return "Message…";
      if (telling.shown()) return telling.placeholder() ?? "";
      const { state: is } = byId(app.places(), state.channel)?.progress ?? {};
      return { needs: question.shown()?.choices.length ? "Or answer in your own words" : "Answer in your own words", done: "Write to open it again", archived: "Write to open it again" }[is] ?? "";
    },
    /** The line below: what whereabouts() says, and the key that shows `all` of them, while it would not be written. */
    hints() {
      const [all] = shortcuts.hintsOf("Anywhere", "keys");
      const writes = all.key.length === 1 && (field.text() || small());
      return { ...whereabouts(), all: writes || secrets.asking() ? undefined : all };
    },
  };
  return api;
}
