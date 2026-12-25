/** Changing what somebody wrote, in its place. A conversation and a page of the wiki do it the same way. */
import { canEdit, editedBy } from "/ui.js";
import { button, element } from "./element.js";
import { icon } from "./icon.js";
import { textForm } from "./text.js";

const CHANGED = 409; // what the gateway answers to who did not have the last version

/** What goes below a text: who changed it, and the button to change it. */
export const editsNode = (change = button("edit", "icon-button edit", icon("edit", { size: 14 }))) => element("div", "edits", element("p", "changed"), change);

export function updateEdits(node, message) {
  const { author, edited } = message;
  const [about, edit] = node.children;
  about.hidden = !edited;
  if (edited) about.textContent = editedBy(edited);
  edit.hidden = !canEdit(message);
  edit.ariaLabel = `Change what ${author} wrote`;
}

/** @param {{ app: any, redraw: () => void, close: () => void }} options `close` gives the keys back */
export function createEdits({ app, redraw, close }) {
  /** The text is written again in its place. `body` has it, and the node of its edits. */
  function change(message, body) {
    let from = message.edited?.versions ?? 1;
    const form = textForm({ text: message.content.text, label: `What ${message.author} wrote`, close() {
      form.remove();
      body.classList.remove("writing");
      close();
    }, async save(text) {
      try {
        await app.call("PATCH /messages/:id", { id: message.id, text, from });
      } catch (error) {
        const { edited, content } = app.messages(message.channel).find(({ id }) => id === message.id) ?? {};
        if (error.status !== CHANGED || !edited) return error.message;
        from = edited.versions;
        return `${edited.author} changed it while you were writing, and now it says: “${content.text}”. Save again to leave yours.`;
      }
    } });
    body.classList.add("writing");
    body.append(form);
    form.start();
  }

  /** @returns {boolean} whether the button was this one */
  return function click(pressed, message) {
    if (pressed.act !== "edit") return false;
    change(message, pressed.closest(".body"));
    redraw();
    return true;
  };
}
