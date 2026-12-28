/** Changing what somebody wrote in a conversation, in its place. */
import { canEdit, canKeep, editedBy, halfOf, keepHalf, saveText, shownName, tellUnsaved } from "/ui.js";
import { button, element, hide } from "./element.js";
import { icon } from "./icon.js";
import { textForm } from "./text.js";

/** What goes below a text: who changed it, which opens its changes, and the button to change it, or to save its sticker. */
export const editsNode = () => element("div", "edits", button("changes", "changed"), button("edit", "icon-button edit", icon("edit", { size: 14 })), button("keep", "icon-button edit keep", icon("plus", { size: 16 })));

export function updateEdits(node, message, app) {
  const { called, edited } = message;
  const [about, edit, keep] = node.children;
  hide(about, !edited);
  if (edited) about.textContent = editedBy(edited);
  hide(edit, !canEdit(message));
  edit.ariaLabel = `Change what ${called} wrote`;
  hide(keep, !canKeep(app, message));
  keep.ariaLabel = "Save this sticker";
  keep.title = "Save sticker";
}

/** @param {{ app: any, navigation: any, redraw: () => void, close: () => void }} options `close` gives the keys back */
export function createEdits({ app, navigation, redraw, close }) {
  /** The text is written again in its place. `body` has it, and the node of its edits. */
  function change(message, body) {
    if (body.classList.contains("writing")) return body.querySelector("textarea").focus();
    const { id, channel, called, content } = message;
    const half = halfOf(app, message);
    let { from } = half;
    const write = (written) => keepHalf(app, id, written === content.text ? undefined : { from, written });
    const form = textForm({ text: content.text, written: half.written, label: `What ${called} wrote`, write, close() {
      keepHalf(app, id);
      form.remove();
      body.classList.remove("writing");
      body.closest(".message").classList.remove("changing");
      close();
    }, async save(text) {
      let problem;
      try {
        const theirs = await saveText(app, message, text, from);
        if (!theirs) return;
        from = theirs.edited.versions;
        problem = `${shownName(app, theirs.edited.author)} changed it while you were writing, and now it says: “${theirs.content.text}”. Save again to leave yours. The other one stays in its changes.`;
      } catch (error) { problem = error.message; }
      write(text);
      if (!form.isConnected) tellUnsaved(app, channel, problem);
      redraw();
      return problem;
    } });
    body.classList.add("writing");
    body.closest(".message").classList.add("changing");
    body.append(form);
    form.start();
  }

  /** @returns {boolean} whether the button was one of these */
  return function click(pressed, message) {
    if (pressed.act === "edit") change(message, pressed.closest(".body"));
    else if (pressed.act === "keep") navigation.center.run(`message ${message.id}`, "s");
    else if (pressed.act !== "changes") return false;
    else navigation.center.run(`message ${message.id}`, "h");
    redraw();
    return true;
  };
}
