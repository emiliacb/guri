/** Changing what somebody wrote, in its place. A conversation and a page of the wiki do it the same way. */
import { canEdit, canKeep, editedBy, halfOf, keepHalf, linksFor, saveText, tellUnsaved } from "/ui.js";
import { button, element } from "./element.js";
import { icon } from "./icon.js";
import { textForm } from "./text.js";

/** What goes below a text: who changed it, which opens its changes, and the button to change it, or to save its sticker. */
export const editsNode = () => element("div", "edits", button("changes", "changed"), button("edit", "icon-button edit", icon("edit", { size: 14 })), button("keep", "icon-button edit keep", icon("plus", { size: 16 })));

export function updateEdits(node, message, app) {
  const { author, edited } = message;
  const [about, edit, keep] = node.children;
  about.hidden = !edited;
  if (edited) about.textContent = editedBy(edited);
  if (edited) about.title = "What it said before";
  edit.hidden = !canEdit(message);
  edit.ariaLabel = `Change what ${author} wrote`;
  keep.hidden = !canKeep(app, message);
  keep.ariaLabel = keep.title = "Save this sticker";
}

/** @param {{ app: any, navigation: any, redraw: () => void, close: () => void }} options `close` gives the keys back */
export function createEdits({ app, navigation, redraw, close }) {
  /** The text is written again in its place. `body` has it, and the node of its edits. */
  function change(message, body) {
    if (body.classList.contains("writing")) return body.querySelector("textarea").focus();
    const { id, channel, author, content } = message;
    const half = halfOf(app, message);
    let { from } = half;
    const write = (written) => keepHalf(app, id, written === content.text ? undefined : { from, written });
    const fits = (now, at) => linksFor(navigation.center.shown()?.pages ?? [], now, at);
    const form = textForm({ fits, text: content.text, written: half.written, label: message.title ?? `What ${author} wrote`, hint: message.title && "Write…", write, close() {
      keepHalf(app, id);
      form.remove();
      form.acts.remove();
      body.classList.remove("writing");
      close();
    }, async save(text) {
      let problem;
      try {
        const theirs = await saveText(app, message, text, from);
        if (!theirs) return;
        from = theirs.edited.versions;
        problem = `${theirs.edited.author} changed it while you were writing${theirs.title ? "" : `, and now it says: “${theirs.content.text}”`}. Save again to leave yours. The other one stays in its changes.`;
      } catch (error) { problem = error.message; }
      write(text);
      if (!form.isConnected) tellUnsaved(app, channel, problem);
      redraw();
      return problem;
    } });
    body.classList.add("writing");
    body.append(form);
    if (message.title) body.parentNode.querySelector(".page-acts").append(form.acts);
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
