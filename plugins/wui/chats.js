/** The channels that were opened in a conversation, and the chats that were asked for in a page. */
import { lineOf, plainText } from "/ui.js";
import { avatar } from "./avatar.js";
import { button, element } from "./element.js";
import { icon } from "./icon.js";
import { isNew, keep } from "./keep.js";

/** @param {any} place the channel of the chat */
function lineNode({ id, name, progress }, app) {
  const says = plainText(lineOf(progress, progress.state === "working" ? "Working now" : undefined));
  return Object.assign(button("run", `stop goal-line ${progress.state}`, avatar(app, progress.agent), element("b", "", name.split("/").at(-1)), element("small", "", says)), { stop: `chat ${id}` });
}

const drawnOf = ({ id, name, progress }, app) => [id, name, progress.state, progress.agent, app.colorOf(progress.agent), lineOf(progress)];

/** The ones of a page. Each one is a `stop` of createCenter(). */
export function drawChats(node, chats, app) {
  if (isNew(node, "chats", chats.map((one) => drawnOf(one, app)))) node.replaceChildren(...chats.map((one) => lineNode(one, app)));
}

const openedNode = () => element("div", "opened", button("opened", "opened-go", element("span", "opened-name", element("b"), element("span", "rest"), element("span", "news"), element("span", "arrow")), element("small")), Object.assign(button("turn", "icon-button", icon("chevron-down", { size: 14 })), { ariaLabel: "What it opened" }));

/** The channels that were opened there: their line, and the list below it while it is open. */
export function drawOpened(node, all, picked) {
  keep(node, all, {
    key: ({ id }) => id,
    make: openedNode,
    update(child, one) {
      const { id, channel, title, rest = "", text = "", asks, waits, open, depth = 0, label } = one;
      const [go, turn] = child.children;
      const [named, says] = go.children;
      const [name, others, dot, arrow] = named.children;
      child.one = one;
      child.classList.toggle("chosen", id === picked);
      if (!isNew(child, "one", one)) return;
      child.classList.toggle("asks", Boolean(asks));
      child.style.setProperty("--depth", depth);
      go.ariaLabel = label;
      go.ariaExpanded = channel === undefined ? String(open) : null;
      turn.hidden = channel === undefined || open === undefined;
      turn.ariaExpanded = String(Boolean(open));
      name.textContent = title;
      others.textContent = rest;
      dot.hidden = !waits;
      says.textContent = text;
      if (isNew(arrow, "icon", channel === undefined)) arrow.replaceChildren(icon(channel === undefined ? "chevron-down" : "chevron-right", { size: 14 }));
    },
  });
}
