/** The chats of the agents at the right: what each one needs, does or waits for. */
import { isOver, plainText } from "/ui.js";
import { avatar } from "./avatar.js";
import { button, element, hide, named } from "./element.js";
import { icon } from "./icon.js";
import { isNew } from "./keep.js";
import { callsMark } from "./news.js";
import { sinceNode } from "./since.js";

export const partNode = ({ heading }) => element("div", "row plain", element("h2", "", heading));

/** The conversation with an agent, in one line. */
export const talkNode = () => element("div", "row chat-line", button("open", "open", element("b"), callsMark(), element("small")));

export function updateTalk(node, { title, text, fresh, notifies }) {
  const [name, mark, said] = node.firstChild.children;
  node.firstChild.whole = [title, text].filter(Boolean).join(" · ");
  name.textContent = title;
  said.textContent = text;
  node.classList.toggle("unseen", fresh);
  hide(mark, !notifies);
}

export const jobNode = () => element("div", "row job", button("open", "open"), element("span", "acts"));

export function updateJob(node, { title, text, live, fresh, agent, progress, progress: { since } = {}, notifies }, app) {
  if (!isNew(node, "job", [title, text, isOver(progress), fresh, notifies, agent, agent && app.colorOf(agent), live && since])) return;
  const [open, acts] = node.children;
  node.classList.toggle("old", isOver(progress));
  node.classList.toggle("waits", notifies);
  node.classList.toggle("unseen", fresh);
  open.whole = [title, plainText(text)].filter(Boolean).join(" · ");
  open.replaceChildren(agent ? avatar(app, agent) : icon("hash", { size: 15 }), element("span", "about-job", element("b", "", title), element("small", "", plainText(text))), live ? sinceNode(since, app) : notifies ? callsMark() : "");
  acts.replaceChildren(
    ...(live ? [named(button("stop", "act extra", icon("stop", { size: 14 })), "Stop it")] : []),
    named(button("menu", "act extra", icon("more", { size: 15 })), "What to do with it"),
  );
}
