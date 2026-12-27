/** What the keys do in a conversation and around it, the same way in every screen. The browser loads this file too. */
import { createCenter } from "./center.js";
import { createChanges } from "./changes.js";
import { createEditing } from "./editing.js";
import { recentOf } from "./home.js";
import { createShortcuts, hint } from "./keys.js";
import { createPeeks } from "./peeks.js";
import { readPlace } from "./places.js";
import { createQuestion } from "./question.js";
import { createSecrets } from "./secrets.js";
import { createSeeker } from "./seek.js";
import { createSidebars, withPeople } from "./sidebar.js";
import { channelText } from "./thread.js";
import { linksFor, wordsFor } from "./words.js";

/** What goes to another conversation without leaving what is being written: how many steps, and whether only to what waits for the person. */
const JUMPS = { "alt+up": [-1], "alt+down": [1], "ctrl+p": [-1], "ctrl+n": [1], "alt+shift+up": [-1, true], "alt+shift+down": [1, true] };
const EDGES = { "alt+shift+left": "left", "alt+shift+right": "right" }; // to where each one moves the edge of a sidebar
const HELD_MS = 110; // two Backspaces closer than this are one that is held down

/**
 * What the keys do with the sidebars, the commands and the subchannels on the screen, before the text gets them.
 * @param {object} options
 * @param {any} options.app
 * @param {{ text: () => string, before: () => string, replace: (typed: string, word: string) => void, set: (text: string) => void }} options.field where the
 *   person writes: all the text, the part before the cursor, and how to put a word where there was the start of one
 * @param {() => { id: number, channel: number }[]} options.cards the messages that can be seen and opened a subchannel
 * @param {(text: string) => any} options.copier copies a text
 * @param {() => void} options.redraw everything
 * @param {boolean} [options.whole] for createSidebars()
 * @param {"terminal" | "browser"} [options.keys] which ones of keys.js it has. A UI without it does not show their list
 * @param {"ctrl" | "cmd"} [options.main] the main key of who did not choose one
 * @param {() => void} [options.hide] shows or hides the left sidebar
 * @param {(where: string, step: 1 | -1) => void} options.widen makes a sidebar a step wider or narrower, and keeps it
 * @param {() => void} [options.menu] shows the options of the channel on the screen, in a UI that has menus
 * @param {(section?: string) => void} [options.openSettings] what /settings does. A UI without it does not offer the command
 */
export function createNavigation({ app, field, cards, copier, redraw, whole, keys, main, hide, widen, menu, openSettings }) {
  const { state } = app;
  let chosen = 0; // in the drawer
  let hidden = false; // the drawer, until something is typed
  let passed; // the text of a page whose links were not completed
  let picked; // the id of the message of a subchannel, selected with the arrows
  let done; // what was just done, for a moment
  let taking = false; // a message that waited, to edit it
  const erased = { at: 0, times: 0 }; // the last Backspace, and how many in a row found nothing to erase

  const shortcuts = createShortcuts({ mine: () => app.me().keys ?? {}, terminal: keys === "terminal", usual: main, inSidebar: () => sides.isOpen() });
  const changes = createChanges({ app, redraw });
  const sides = createSidebars({
    app, go, edit, tell, redraw, whole, shortcuts, seek: (start) => api.seek(start), ...(whole && { view: (path) => center.open(path), askPage: (options) => center.ask(options), changes, log: (place) => center.openLog(place) }),
    mine: () => [...(openSettings ? [[{ title: "Settings", run: () => openSettings() }]] : []), [{ title: "Log out", run: app.quit }]],
  });
  const editing = createEditing({ app, field, redraw });
  const center = createCenter({ app, changes, act: sides.act, edit, go, seek: (start) => api.seek(start), change: editing.start, pickFrom: (...what) => seeker.openList(...what), copy: (text) => api.copy(text, copier), redraw });
  const question = createQuestion({ app, field, edit });
  const seeker = createSeeker({ app, go, redraw, known: () => withPeople(app) });
  const peek = createPeeks(app, redraw);
  const secrets = createSecrets({ app, field, edit, redraw, copy: (text) => api.copy(text, copier) });

  /** To a channel, or to the conversation with a person that is not there yet. */
  function go(channel) {
    if (editing.now() && channel !== state.channel) editing.leave(); // it is of the conversation that is left
    if (typeof channel === "string") return void app.visit(channel).catch((error) => { state.notice = error.message; }).finally(redraw);
    Object.assign(state, { channel, scroll: (erased.times = 0), center: undefined, to: undefined });
  }

  function matches() {
    if (editing.now() ? passed === field.text() : hidden || !center.hasInput()) return { items: [], choosing: false };
    return editing.now() ? linksFor(center.shown()?.pages ?? [], field.text(), field.before().length) : wordsFor(app, field, { hides: openSettings ? [] : ["settings"] });
  }

  /** Asks the gateway for a change, and says what went wrong. */
  function edit(path, input) {
    return app.call(path, input).catch((error) => {
      state.notice = error.message;
      redraw();
    });
  }

  function tell(text, ms = 5_000) {
    clearTimeout(done?.timer);
    done = { text, timer: setTimeout(() => { done = undefined; redraw(); }, ms) };
    redraw();
  }

  /** What a key does with the subchannels on the screen, or with the last conversations, which are below the text. Up selects one when nothing is typed, or Down. False if it is for the text. */
  function cardKey(key) {
    const isBelow = state.channel === null;
    const shown = isBelow ? recentOf(app, peek).flatMap(({ rows }) => rows.map(({ id }) => ({ id, channel: id }))) : cards();
    const at = shown.findIndex(({ id }) => id === picked);
    if (at < 0 && (key !== (isBelow ? "down" : "up") || field.text() || !shown.length)) return false;

    picked = undefined;
    if (key === "up") picked = shown[at < 0 ? shown.length - 1 : isBelow ? at - 1 : Math.max(0, at - 1)]?.id;
    else if (key === "down") picked = shown[at + 1]?.id;
    else if (key === "enter") go(shown[at].channel);
    return ["up", "down", "enter"].includes(key);
  }

  /** What a key does in the drawer. False if it is for the text. */
  function drawerKey(key, { items, typed, whole }) {
    if (key === "up" || key === "down") chosen = (chosen + (key === "up" ? items.length - 1 : 1)) % items.length;
    else if (key === "tab" || key === "enter") {
      const { word, space } = items[chosen] ?? items[0];
      if (key === "enter" && whole === word) return false; // Enter only runs a name that is complete
      chosen = 0;
      field.replace(typed, word + (space ? " " : ""));
    } else {
      chosen = 0;
      return false;
    }
    return true;
  }

  /** Leaves the keys for the text. */
  function release() {
    sides.close();
    center.rest();
    [picked, chosen] = [undefined, 0];
  }

  /** Two Backspaces with nothing written leave the channel. Holding it down to erase a text does not. */
  function erase() {
    const held = Date.now() - erased.at < HELD_MS;
    erased.at = Date.now();
    erased.times = held || field.text() ? 0 : erased.times + 1;
    if (erased.times < 2 || state.channel === null) return false;
    go(null);
    return true;
  }

  function warn({ message }) {
    state.notice = message;
    redraw();
  }

  /** The last message of the person that still waits goes back to where it was written. False if there is none, or something is written. */
  function takeLast() {
    if (taking) return true;
    const last = !field.text() && app.messages(state.channel).findLast(({ waiting, author }) => waiting && author === state.person);
    if (!last) return false;
    taking = true;
    app.call("DELETE /messages/:id", { id: last.id })
      .then(({ text }) => field.set([text, field.text()].filter(Boolean).join("\n")), warn) // something can have been typed meanwhile
      .finally(() => { taking = false; redraw(); });
    return true;
  }

  /**
   * Gives the keys to the next part, or to the one before: the text, the left sidebar, the center if there is something to choose in it, and the right
   * sidebar. What covers the conversation covers the text too, and a board has the place of the right sidebar.
   */
  function turn(step) {
    const { kind } = center.shown() ?? {};
    const now = sides.where() ?? (center.hasKeys() ? "center" : "text");
    const has = { text: center.hasInput(), left: true, center: !center.hasInput() || kind === "pages", right: kind !== "board" };
    const parts = Object.keys(has).filter((one) => has[one] || one === now);
    const next = parts[(parts.indexOf(now) + step + parts.length) % parts.length];
    release();
    if (next === "center") center.pick();
    else if (next !== "text") sides.enter(next);
  }

  /** What a key does. `isShortcut` is false for a Tab or a ? that are only typed, because the person has others for what they did. */
  function attend(key, isShortcut) {
    if (key !== "backspace") erased.times = 0;
    if (secrets.asking()) return secrets.press(key);
    if (key === "ctrl+k") {
      api.leave();
      api.seek("");
      return true;
    }
    if (key === "ctrl+b" && hide) {
      hide();
      return true;
    }
    if (EDGES[key] && isShortcut) {
      widen(sides.where(), EDGES[key] === sides.where() ? -1 : 1);
      return true;
    }
    if (key === "?" && keys && isShortcut) {
      api.leave();
      release();
      seeker.openList((text) => shortcuts.listOf(text, { master: app.master(), press: api.press }), { heading: "Keys", hint: "a key, or what it does", isKeys: true });
      return true;
    }
    if (JUMPS[key]) {
      const next = sides.near(...JUMPS[key]);
      api.leave();
      release();
      if (next) go(next);
      else tell(JUMPS[key][1] ? "nothing else waits for you" : "there is no other conversation");
      return true;
    }
    if (key === "ctrl+t" && openSettings) {
      release();
      openSettings();
      return true;
    }
    if (editing.now() && !sides.isOpen() && !center.covers()) {
      const found = matches();
      if (key === "escape") {
        if (found.choosing) passed = field.text();
        else editing.cancel();
        return true;
      }
      return found.choosing && drawerKey(key, found);
    }
    if (keys === "terminal" && isShortcut && (key === "tab" || key === "shift+tab") && !sides.question() && !api.small() && (!field.text() || sides.isOpen() || center.hasKeys())) {
      turn(key === "tab" ? 1 : -1);
      return true;
    }
    if (key === "escape" && !sides.isOpen() && !matches().items.length && center.leave()) return true;
    if (key === "escape" && !sides.question()) {
      if (!sides.isOpen() && picked === undefined && !matches().items.length && app.work(state.channel)) app.call("DELETE /channels/:channel/turn", { channel: state.channel }).catch(warn);
      release();
      hidden = true;
      return true;
    }
    if (sides.isOpen()) return sides.press(key);
    const written = key === "ctrl+o" ? matches() : {};
    if (written.choosing && written.items[chosen]?.sticker) {
      api.removeSticker(written.items[chosen].word.slice(1, -1));
      return true;
    }
    const attended = center.press(key);
    if (attended !== undefined) return attended;
    if (key === "ctrl+x" || (key === "ctrl+o" && !center.covers())) {
      if (key === "ctrl+x") center.pick();
      else if (menu) menu();
      else sides.menu(undefined, center.page() ?? state.channel);
      return true;
    }
    if (key === "backspace" && erase()) return true;
    if (key === "left" || key === "right") {
      if (field.text() && center.hasInput()) return false;
      release();
      sides.enter(key);
      state.notice = "";
      return true;
    }
    const found = matches();
    if (found.choosing) return drawerKey(key, found);
    if (!field.text() && question.press(key)) return true;
    if (key === "up" && picked === undefined && takeLast()) return true;
    if (cardKey(key)) return true;
    hidden = key === "up" || key === "down"; // a command from the history must not catch the next arrow
    chosen = 0;
    return false;
  }

  /** The `part` where the keys are, what there is to know there, and some of its keys. */
  function whereabouts() {
    if (secrets.asking()) return { part: "Account", ways: [hint("enter", "saves"), hint("escape", "cancels")] };
    if (seeker.asked()) return { part: seeker.asked().heading ?? "Search", ways: [hint("enter", "goes"), hint("up down", "choose"), hint("escape", "cancels")] };
    if (sides.isOpen()) return sides.hints();
    if (center.naming()) return { part: center.naming().renames ? "Another name" : "New page", ways: [hint("enter", center.naming().renames ? "renames it" : "creates it"), hint("escape", "cancels")] };
    const [first, ...others] = api.ways() ?? [];
    if (editing.now() && first) return { part: first.text, ways: others };
    if (first) return { part: center.shown()?.title || "Messages", ways: [first, ...others] };
    if (question.shown()) return { part: "Question", ways: [hint("up down", "choose"), hint("enter", "answers"), { text: "or write yours" }] };
    if (keys === "terminal" && /^:[^\s:]*$/.test(field.text())) return { part: "Stickers", ways: [...(matches().choosing ? [hint("enter", "writes it"), hint("ctrl+o", "removes it")] : []), { text: "paste or drop an image here to make one" }] };
    const { goal, ...open } = app.places().find(({ id }) => id === state.channel) ?? {}; // its goal is over the conversation
    return { part: "Text", info: channelText(open), ways: shortcuts.hintsOf("Text", "enter", field.text() ? "shift+enter" : "next-part", "search", "options") };
  }

  const api = {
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
    /** What was written, on Enter. */
    submit(text) {
      if (!secrets.asking()) Object.assign(state, { notice: "", scroll: 0 });
      if (secrets.submit(text)) return;
      if (editing.now()) return void editing.save(text);
      if (text === "/quit") return app.quit();
      if (openSettings && /^\/settings(\s|$)/.test(text)) return openSettings(text.slice("/settings".length).trim());
      try {
        const place = readPlace(text);
        if (state.channel === null && text && !place) {
          if (!app.placeName(state.to)) {
            field.set(text);
            return api.seek(undefined, true);
          }
          go(state.to);
          if (question.shown()) return void (field.set(text), redraw()); // nobody answers what they have not seen
        }
        if (text && !place && !text.startsWith("/") && question.submit(text)) return redraw();
        if (text) app.send(text, state.channel);
      } catch (error) {
        state.notice = error.message;
        field.set(text);
      }
      redraw();
    },
    /** A sticker from the picker goes alone, and what is half written stays. While no conversation is open it goes to the place over the field, as a message does. */
    sendSticker(text) {
      Object.assign(state, { notice: "", scroll: 0 });
      if (state.channel === null) {
        if (!field.text()) return api.submit(text);
        if (!app.placeName(state.to)) return api.seek(undefined, true);
        go(state.to);
        if (question.shown()) return redraw();
      }
      app.send(text, state.channel);
      redraw();
    },
    /** Asks before it. */
    removeSticker(name) {
      chosen = 0;
      sides.act(undefined, { title: "remove", confirm: `:${name}: goes away from your stickers, and the messages that have it keep it`, path: "DELETE /stickers/:name", input: { name } });
      redraw();
    },
    /** Copies with the function of the plugin, if there is one, and says so for a moment. */
    async copy(text, run) {
      if (!text.trim() || !run) return;
      try {
        await run(text);
        tell("copied", 2_000);
      } catch (error) { state.notice = `could not copy: ${error.message}`; }
      redraw();
    },
    asking: secrets.asking,
    connect: secrets.connect,
    cancel: secrets.cancel,
    done: () => done?.text,
    picked: () => picked,
    /** What createPeeks() gives. */
    peek,
    /** What there is while no conversation is open, as recentOf() says. */
    recent: () => recentOf(app, peek),
    /** What to choose from. `chosen` is -1 when there is nothing to choose. */
    drawer() {
      if (sides.question()) return sides.question();
      if (seeker.asked()) return seeker.drawer();
      const { items, choosing } = matches();
      return { items, chosen: choosing ? chosen : -1 };
    },
    sidebar: sides.sidebar,
    /** What is there instead of a conversation, as createCenter() says. */
    center,
    news: sides.news,
    /** What can be done with a row, in groups, for a UI that has menus. The other ones show it in the drawer with Ctrl+O. */
    options: sides.options,
    /** With the mouse, as createSidebars() says. */
    click(...what) {
      sides.click(...what);
      redraw();
    },
    ...Object.fromEntries(["enter", "unfold", "choose", "menu"].map((name) => [name, (...what) => { sides[name](...what); redraw(); }])),
    /** A click on a subchannel. */
    open(channel) {
      release();
      go(channel);
      redraw();
    },
    /** A click on one of the things in the drawer: the answer to a question, an option of a row, a place, or a word to complete. */
    pick(index) {
      if (index < 0) return;
      if (!sides.question() && seeker.asked()) return void seeker.finish(index);
      const { items, typed } = matches();
      chosen = 0;
      if (sides.question()) sides.pick(index);
      else if (items[index]) field.replace(typed, items[index].word + (items[index].space ? " " : ""));
      redraw();
    },
    edit,
    /** The small field that is open, apart from the one of the messages: the `start` of its text, a `hint`, and whether it is for the `place`. It is the same object until it is closed. */
    small: () => sides.naming() ?? center.naming() ?? seeker.asked(),
    /** What is written in it now, or a step up or down in what fits. */
    type(text, step = 0) {
      if (!seeker.asked()) return;
      seeker.type(text);
      if (step) seeker.move(step);
      redraw();
    },
    /** The mouse is over one of what fits. */
    near(index) {
      if (!seeker.asked()) return;
      seeker.near(index);
      redraw();
    },
    /** Enter in it. It stays open if something is wrong. */
    finish(text) {
      if (seeker.asked()) seeker.finish();
      else (center.naming() ? center : sides).giveName(text).then(redraw);
      redraw();
    },
    leave() {
      sides.leaveName();
      center.leaveName();
      seeker.leave();
      redraw();
    },
    /** Without a `start` it is the place over the field. While no conversation is open that one only says who the next message goes to, and it can be `missing`. */
    seek(start, missing) {
      release();
      seeker.open(start, { stays: start === undefined && state.channel === null, missing });
      redraw();
    },
    askName(...what) {
      sides.askName(...what);
      redraw();
    },
    question,
    editing,
    changes,
    /** What to say in the input while nothing is written. */
    placeholder() {
      if (editing.now()) return "";
      if (state.channel === null && !app.placeName(state.to)) return "Message…";
      const { state: is } = app.places().find(({ id }) => id === state.channel)?.task ?? {};
      return { needs: question.shown() ? "Or answer in your own words" : "Answer in your own words", done: "Write to open it again" }[is] ?? "";
    },
    /** What can be done now with a message or in the center, each one with what a click does, or the `key` that it is. */
    ways() {
      if (seeker.asked() || sides.isOpen()) return;
      const { author, title } = editing.now() ?? {};
      return author && !center.covers() ? [{ text: title ? `Writing ${title}` : `Changing what ${author === state.person ? "you" : author} wrote` }, hint("enter", "saves"), hint("escape", "leaves it as it was")] : center.ways();
    },
    /** The line below: what whereabouts() says, and the key that shows `all` of them, while it would not be written. */
    hints() {
      const [all] = shortcuts.hintsOf("Anywhere", "keys");
      const writes = all.key.length === 1 && (field.text() || api.small());
      return { ...whereabouts(), all: writes || secrets.asking() ? undefined : all };
    },
    shortcuts,
    /** Something was pasted. */
    close: release,
  };
  return api;
}
