/** What waits over the field until who has to answer can read it. Only the last message of the person can be taken back, as in the terminal. */
import { button, element } from "./element.js";
import { keep } from "./keep.js";
import { withHint } from "./tooltip.js";

function waitingNode() {
  return element("div", "wait",
    Object.assign(button("whole", "words", element("small", "", "Waits"), element("b"), element("span", "said")), { ariaExpanded: "false" }),
    element("small"),
    withHint(button("edit", "link", "Edit"), "Take it back to where it was written", "↑"),
    button("remove", "link", "Remove"));
}

/**
 * @param {HTMLElement} node
 * @param {any} app
 * @param {any} work what createWork() gives
 * @param {(id: number, edits: boolean) => void} takeBack
 */
export function createWaiting(node, app, work, takeBack) {
  const { state } = app;

  node.addEventListener("click", ({ target }) => {
    const pressed = target.closest("button");
    if (!pressed) return;
    if (pressed.act !== "whole") takeBack(pressed.closest(".wait").message.id, pressed.act === "edit");
    else pressed.ariaExpanded = String(pressed.ariaExpanded === "false");
  });

  return {
    update() {
      const messages = state.channel === null ? [] : work.queued(state.channel);
      const last = messages.findLast(({ author }) => author === state.person);
      node.hidden = !messages.length;
      keep(node, messages, {
        key: ({ id }) => id,
        make: waitingNode,
        update(one, message) {
          const [words, where, edit, remove] = one.children;
          const [, author, text] = words.children;
          one.message = message;
          author.textContent = message.author === state.person ? "" : message.author;
          text.textContent = message.content.text;
          where.textContent = app.work(state.channel) ? "" : work.busyWith(message) ?? "";
          edit.hidden = remove.hidden = message !== last;
        },
      });
    },
  };
}
