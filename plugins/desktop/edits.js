/** A message that is changed in its place, in a conversation and in a page. */
import { canEdit, editedBy, saveText } from "guri/ui";
import { col, longField, row, text } from "./elements.js";

const FIELD = "edit";

/**
 * @param {{ app: any, window: any, redraw: () => void, focus: (key: string) => void }} options
 */
export function createEdits({ app, window, redraw, focus }) {
  let now; // the message that is being changed, with how many versions it had, in `from`
  const kept = new Map(); // by message, the change that could not be saved after its conversation was left, or that was left half written

  /** What is half written is there when that message is changed again. */
  function keep() {
    if (now && window.field(FIELD).text !== now.text) kept.set(now.id, Object.assign(now, { written: window.field(FIELD).text }));
  }

  function close() {
    window.forget(FIELD);
    now = undefined;
    focus("draft");
  }

  const does = {
    start({ id, edited, content }) {
      if (now?.id === id) return focus(FIELD);
      keep();
      now = kept.get(id) ?? { id, channel: app.state.channel, from: edited?.versions ?? 1, text: content.text, written: content.text, problem: "" };
      kept.delete(id);
      window.write(FIELD, now.written);
      focus(FIELD);
    },
    cancel: close,
    async save() {
      const mine = now;
      if (!mine || mine.busy) return;
      const { text } = window.field(FIELD);
      if (text === mine.text) return close();
      Object.assign(mine, { busy: true, written: text, problem: "" });
      try {
        const theirs = await saveText(app, mine, text, mine.from);
        if (theirs) Object.assign(mine, { from: theirs.edited.versions, problem: `${theirs.edited.author} changed it while you were writing, and now it says: “${theirs.content.text}”. Save again to leave yours. The other one stays in its changes.` });
        else {
          kept.delete(mine.id);
          if (now === mine) close();
        }
      } catch ({ message }) { mine.problem = message; }
      mine.busy = false;
      if (now !== mine && mine.problem) {
        kept.set(mine.id, mine);
        app.state.notice = `What you changed in ${app.titleOf(mine.channel)} was not saved, and it is there when you change that message again. ${mine.problem}`;
      }
      redraw();
    },
  };

  return {
    isOpen: () => Boolean(now),
    now: () => now,
    /** @param {any} id what the arrows chose @returns {boolean} whether it is a message that can be changed */
    startOn(id) {
      const message = app.messages(app.state.channel).find((one) => `message ${one.id}` === id);
      if (!message || !canEdit(message)) return false;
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
    /** The field in the place of the message, or nothing if it is not being changed. */
    formOf({ id }) {
      if (now?.id !== id) return undefined;
      return col({ wide: true, pt: 4 }, longField(FIELD, { label: "Change the message", value: now.text, size: 15, line: 22.5, problem: now.problem }, ["edit", "save"], ["edit", "cancel"]));
    },
    /** Who changed it, which opens what it said before. */
    linkOf({ id, edited }, size = 12) {
      if (!edited) return undefined;
      const says = editedBy(edited);
      return row({ key: `versions ${id}`, radius: 4, group: true, role: "button", label: says, help: "What it said before", do: ["center", "log", id] }, text(says, { size, color: "quiet", lit: "text" }));
    },
  };
}
