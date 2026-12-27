/** The chats that were asked for in a conversation or in a page: one line for each one, with what it needs or does. */
import { lineOf, plainText } from "/ui.js";
import { avatar } from "./avatar.js";
import { button, element } from "./element.js";
import { icon } from "./icon.js";
import { isNew } from "./keep.js";

/** @param {any} place the channel of the chat */
function lineNode({ name, progress }, app, act) {
  const says = plainText(lineOf(progress, progress.state === "working" ? "Working now" : undefined));
  return button(act, `goal-line ${progress.state}`, avatar(app, progress.agent), element("b", "", name.split("/").at(-1)), element("small", "", says));
}

const drawnOf = ({ id, name, progress }, app) => [id, name, progress.state, progress.agent, app.colorOf(progress.agent), lineOf(progress)];

/** The ones of a page. Each one is a `stop` of createCenter(). */
export function drawChats(node, chats, app) {
  if (isNew(node, "chats", chats.map((one) => drawnOf(one, app)))) node.replaceChildren(...chats.map((one) => Object.assign(lineNode(one, app, "run"), { className: `stop goal-line ${one.progress.state}`, stop: `chat ${one.id}` })));
}

/**
 * The ones that were asked for together, below how many are done.
 * @param {{ chats: any[], text: string, picked: any, open: boolean }} card `picked` is the id of the message of the one that the keys chose
 */
export function drawTogether(node, { chats, text, picked, open }, app) {
  const alone = chats.length === 1;
  if (isNew(node, "chats", [text, open, chats.map(({ content }) => drawnOf(content.child, app))])) {
    const count = Object.assign(button("together", "together", text, icon("chevron-right", { size: 13 })), { ariaExpanded: String(open) });
    const lines = chats.map(({ id, content: { child } }) => Object.assign(lineNode(child, app, "chat"), { channel: child.id, message: id }));
    node.replaceChildren(...(alone ? [] : [count]), ...(alone || open ? [element("div", "goal-lines", ...lines)] : []));
  }
  for (const line of node.querySelectorAll(".goal-line")) line.classList.toggle("chosen", line.message === picked);
}
