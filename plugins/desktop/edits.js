/** A message that is changed in its place, in a conversation and in a page. */
import { canEdit, editedBy, halfOf, keepHalf, linksFor, saveText, tellUnsaved } from "guri/ui";
import { col, lateNode, longField, pageField, quietLink, saveButtons, text } from "./elements.js";

const FIELD = "edit";
const WAYS = [["edit", "save"], ["edit", "cancel"]];

/**
 * @param {{ app: any, window: any, redraw: () => void, focus: (key: string) => void, center: any }} options `center` is the one of the navigation
 */
export function createEdits({ app, window, redraw, focus, center }) {
  let chosen = 0; // of the pages that fit
  let hidden = false; // them, until something is typed
  let now; // the message that is being changed, with how many versions it had, in `from`

  function keep() {
    const { text: written } = window.field(FIELD);
    if (now) keepHalf(app, now.id, written === now.text ? undefined : { from: now.from, written });
  }

  function fits() {
    const { text: written, before } = window.field(FIELD);
    return hidden ? { items: [] } : linksFor(center.shown()?.pages ?? [], written, before);
  }

  function close() {
    window.forget(FIELD);
    now = undefined;
    focus("draft");
  }

  const does = {
    link(i) {
      const { text: written, before } = window.field(FIELD);
      const { items, typed } = fits();
      const start = written.slice(0, before - typed.length) + items[i].word;
      window.write(FIELD, start + written.slice(before), start.length);
      focus(FIELD);
    },
    move(step) {
      const { length } = fits().items;
      chosen = (chosen + step + length) % length;
    },
    hide() { hidden = true; },
    start(message) {
      const { id, author, title, save, last, content } = message;
      if (now?.id === id) return focus(FIELD);
      keep();
      const { from, written } = halfOf(app, message);
      now = { id, author, title, save, last, channel: app.state.channel, from, text: content.text, problem: "" };
      window.write(FIELD, written);
      focus(FIELD);
    },
    cancel() {
      if (now) keepHalf(app, now.id);
      close();
    },
    async save() {
      const mine = now;
      if (!mine || mine.busy) return;
      const { text: written } = window.field(FIELD);
      if (written === mine.text) return does.cancel();
      Object.assign(mine, { busy: true, problem: "" });
      try {
        const theirs = await saveText(app, mine, written, mine.from);
        if (theirs) Object.assign(mine, { from: theirs.edited.versions, problem: `${theirs.edited.author} changed it while you were writing${theirs.title ? "" : `, and now it says: “${theirs.content.text}”`}. Save again to leave yours. The other one stays in its changes.` });
        else {
          keepHalf(app, mine.id);
          if (now === mine) close();
        }
      } catch ({ message }) { mine.problem = message; }
      mine.busy = false;
      if (now !== mine && mine.problem) {
        keepHalf(app, mine.id, { from: mine.from, written });
        tellUnsaved(app, mine.channel, mine.problem);
      }
      redraw();
    },
  };

  const fieldOf = () => ({ value: now.text, size: 15, problem: now.problem, fits: fits().items, chosen });

  return {
    isOpen: () => Boolean(now),
    now: () => now,
    /** @param {any} id what the arrows chose @returns {boolean} whether it is a message that can be changed */
    startOn(id) {
      const message = center.stops().find((one) => one.id === id)?.message;
      if (!message || !(message.save || canEdit(message))) return false;
      does.start(message);
      return true;
    },
    isOn: ({ id }) => now?.id === id,
    /** The conversation changed, so what was being written is not on the screen. */
    leave() {
      keep();
      if (now) close();
    },
    act: (what, ...given) => does[what]?.(...given),
    wrote() { [chosen, hidden] = [0, false]; },
    /** The field in the place of the message, or nothing if it is not being changed. */
    formOf({ id }) {
      return now?.id === id ? col({ wide: true, pt: 4 }, longField(FIELD, { ...fieldOf(), label: `What ${now.author} wrote`, line: 22.5 }, ...WAYS)) : undefined;
    },
    /** The parts of a page that is written. */
    pageForm: () => ({ field: pageField(FIELD, { ...fieldOf(), label: now.title, line: 24 }, ...WAYS), buttons: saveButtons(...WAYS), late: lateNode(FIELD, fieldOf()) }),
    /** Who changed it, which opens what it said before. */
    linkOf({ id, edited }, size = 12) {
      if (!edited) return undefined;
      const says = editedBy(edited);
      return quietLink(says, ["center", "log", id], size, { key: `versions ${id}`, help: "What it said before" });
    },
  };
}
