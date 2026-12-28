/** The chats of the agents at the right: what each one needs, does or waits for. */
import { isOver, plainText } from "/ui.js";
import { avatar } from "./avatar.js";
import { button, element, named } from "./element.js";
import { icon } from "./icon.js";
import { isNew } from "./keep.js";
import { newsDot } from "./news.js";
import { sinceNode } from "./since.js";

export const partNode = ({ heading }) => element("div", "row plain", element("h2", "", heading));

/** The conversation with an agent, in one line. */
export const talkNode = () => element("div", "row chat-line", button("open", "open", element("b"), element("small"), newsDot()));

export function updateTalk(node, { title, text, fresh }) {
  const [name, said, dot] = node.firstChild.children;
  node.firstChild.title = [title, text].filter(Boolean).join(" · ");
  name.textContent = title;
  said.textContent = text;
  dot.hidden = !fresh;
}

export const jobNode = () => element("div", "row job", button("open", "open"), element("span", "acts"));

export function updateJob(node, { title, text, part, fresh, agent, progress, progress: { since } = {} }, app) {
  const isWorking = part === "working";
  if (!isNew(node, "job", [title, text, part, fresh, agent, agent && app.colorOf(agent), isWorking && since])) return;
  const [open, acts] = node.children;
  node.classList.toggle("old", isOver(progress));
  open.title = [title, plainText(text)].filter(Boolean).join(" · ");
  open.replaceChildren(agent ? avatar(app, agent) : icon("hash", { size: 15 }), element("span", "about-job", element("b", "", title), element("small", "", plainText(text))), isWorking ? sinceNode(since) : fresh ? newsDot() : "");
  acts.replaceChildren(
    ...(isWorking ? [named(button("stop", "act extra", icon("stop", { size: 14 })), "Stop it")] : []),
    named(button("menu", "act extra", icon("more", { size: 15 })), "What to do with it"),
  );
}
