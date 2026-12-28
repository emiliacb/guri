/** The text of a page while it can be written in its place: what is half written, who saves it and over what, and the names that complete a link. The browser loads this file too. */
import { halfOf, inField, keepHalf, saveText, tellUnsaved } from "./editing.js";
import { withoutIds } from "./blocks.js";
import { createLinkWords, linkOf, linksIn, markChosen } from "./links.js";
import { isAddress } from "./markdown.js";
import { linksFor } from "./words.js";
import { shownName } from "./who.js";

const versionsOf = ({ edited }) => edited.versions;

/**
 * What a screen has to write in.
 * @typedef {{
 *   open: (text: string, marks: boolean, label: string) => void, close: () => void, show: (marks: boolean) => void, start: () => void,
 *   reopen: (text: string) => void, isComposing?: () => boolean, isReady: () => boolean, hasKeys: () => boolean, text: () => string, before: () => string, completes?: () => boolean, complete: (typed: string, word: string) => void
 * }} Field `marks` is whether they are always seen, `text` gives what is written with its line breaks as they were, `before` what is before the cursor, where each one is \n, `completes` says if the field offers the pages of a link itself, and `start` gives it the keys
 */

/** @param {{ app: any, center: any, field: Field, redraw: () => void }} options `center` is the one of createNavigation() */
export function createWriting({ app, center, field, redraw }) {
  const { state } = app;
  const problems = {}; // what went wrong the last time that each page was saved
  const saving = new Set();
  const optionsFor = createLinkWords(app, redraw);
  let now; // the page that the field has
  let starts = false; // whether the field gets the keys when it is there
  let chosen = 0; // of the pages that fit
  let passed = false; // whether they are not wanted, until something else is written

  const halfIn = ({ id }) => state.half?.[id];

  function drop() {
    if (now) field.close();
    now = undefined;
  }

  function open(message, mode) {
    const { from, written: text } = halfOf(app, message);
    now = { message, mode, text, from, seen: versionsOf(message) };
    field.open(text, mode === "source", message.title);
  }

  const has = (message) => inField(field.text()) === inField(message.content.text);
  const took = (message) => Object.assign(now, { message, from: versionsOf(message), seen: versionsOf(message), coming: undefined });

  /**
   * Somebody saved the page. It shows in the field, which is opened again with it, unless something is written there: that stays, over
   * the version that it had. The page is of the new one only once the field has it, or saving would go over what nobody saw.
   */
  function follow(message) {
    if (versionsOf(message) === now.seen || halfIn(message) || field.isComposing?.()) return;
    if (!has(message)) {
      now.coming = message;
      field.reopen(message.content.text);
    }
    if (has(message)) took(message);
  }

  center.follows((message) => now?.message.id === message.id && field.isReady() && now.seen !== versionsOf(message));

  /** The pages that complete the link where the cursor is. */
  const found = () => passed || field.completes?.() || !field.hasKeys() ? { items: [] } : linksFor(optionsFor, inField(field.text()), field.before().length);

  /** What was saved is what the field changes now, and what was written meanwhile goes over it. */
  async function settle(message, text) {
    const saved = await message.last();
    if (withoutIds(saved.content.text) !== withoutIds(text)) return !halfIn(saved); // somebody else saved it after. The ids that others wrote meanwhile are in it too
    const half = halfIn(message);
    keepHalf(app, message.id);
    if (half && half.written !== text) keepHalf(app, saved.id, { from: versionsOf(saved), written: half.written });
    if (now?.message.id === message.id) {
      if (saved.id !== message.id) starts = field.hasKeys(); // the first page has no id until it is saved
      else Object.assign(now, { message: saved, from: versionsOf(saved) });
    }
    return !halfIn(saved);
  }

  async function save(message) {
    const { id, channel } = message;
    const half = halfIn(message);
    if (!half) return true;
    if (saving.has(id)) return false;
    saving.add(id);
    delete problems[id];
    redraw();
    let isSaved = false;
    try {
      const theirs = await saveText(app, message, half.written, half.from);
      if (theirs) {
        const from = versionsOf(theirs);
        keepHalf(app, id, { from, written: halfIn(message)?.written ?? half.written });
        if (now?.message.id === id) now.from = from;
        problems[id] = `${shownName(app, theirs.edited.author)} changed it while you were writing. Finish again to leave yours. The other one stays in its changes.`;
      } else isSaved = await settle(message, half.written);
    } catch (error) { problems[id] = error.message; }
    saving.delete(id);
    if (problems[id] && state.channel !== channel) tellUnsaved(app, channel, problems[id]);
    redraw();
    return isSaved;
  }

  function complete(i) {
    const { items, typed } = found();
    if (!items[i]) return;
    field.complete(typed, items[i].word);
    void markChosen(app, items[i].post);
  }

  return {
    /** Follows the page on the screen, in the mode in which it is seen. `text` is what it says with what is half written, `isOpen` whether the field is there instead, `hasKeys` whether it has the keys, and `canVerify` whether what is seen is what is saved. */
    update(message, mode) {
      const { id, content } = message;
      if (now && now.message.id !== id) drop();
      if (now && field.isReady()) follow(message);
      if (!now && mode !== "preview") open(message, mode);
      if (now && mode !== "preview" && now.mode !== mode) field.show((now.mode = mode) === "source");
      const isOpen = mode !== "preview" && field.isReady();
      if (isOpen && starts) {
        starts = false;
        field.start();
      }
      const { items } = isOpen ? found() : { items: [] };
      if (chosen >= items.length) chosen = 0;
      return { isOpen, hasKeys: isOpen && field.hasKeys(), isHalf: Boolean(halfIn(message)), isSaving: saving.has(id), canVerify: center.canVerify(message), text: halfIn(message)?.written ?? content.text, problem: problems[id] ?? "", fits: items, chosen };
    },
    /** The person changed what is in the field. */
    wrote() {
      if (!now) return;
      if (now.coming && has(now.coming)) {
        took(now.coming);
        return redraw();
      }
      const { message, from } = now;
      const text = field.text();
      keepHalf(app, message.id, text === message.content.text ? undefined : { from, written: text });
      delete problems[message.id];
      [chosen, passed] = [0, false];
      redraw();
    },
    /** What a key does before the field gets it. @returns {boolean} false if it is for the field */
    press(key) {
      const { length } = now ? found().items : [];
      if (now && /^(cmd|ctrl)\+enter$/.test(key)) void save(now.message);
      else if (!length) return false;
      else if (key === "enter" || key === "tab") complete(chosen);
      else if (key === "escape") passed = true;
      else if (key === "up" || key === "down") chosen = (chosen + (key === "up" ? length - 1 : 1)) % length;
      else return false;
      redraw();
      return true;
    },
    complete,
    /** Goes to what a link in the field says: a page, or an address for `open`. The field gives any, also one that would run something. */
    follow(link, open) {
      if (now && linksIn(field.text()).some(({ to }) => to === linkOf(link).to)) center.follow(link);
      else if (isAddress(link)) open(link);
      redraw();
    },
    save,
    /** Leaves the page as it was. */
    cancel(message) {
      keepHalf(app, message.id);
      delete problems[message.id];
      drop();
      redraw();
    },
    /** Gives the keys to the field, after the next draw if it is not there yet. In Preview it goes to a mode with a field. */
    start() {
      starts = true;
      if (center.shown().page.mode === "preview") center.show(center.shown().page.writes);
      redraw();
    },
    /** The page is not on the screen anymore. */
    leave: drop,
  };
}
