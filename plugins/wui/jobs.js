/** The chats of the agents at the right: what each one needs, does or waits for. */
import { PARTS, isOver, plainText } from "/ui.js";
import { avatar } from "./avatar.js";
import { button, element } from "./element.js";
import { icon } from "./icon.js";
import { isNew } from "./keep.js";
import { newsDot } from "./sidebar.js";
import { sinceNode } from "./since.js";
import { withHint } from "./tooltip.js";

/** The rows with the title of each part. */
export const withParts = (rows) => Object.entries(PARTS).flatMap(([part, title]) => {
  const inside = rows.filter((row) => row.part === part);
  return inside.length ? [{ id: `page/${part}`, page: true, heading: title }, ...inside] : [];
});

export const partNode = ({ heading }) => element("div", "row plain", element("h2", "", heading));

/** The conversation with an agent, in one line. */
export const talkNode = () => element("div", "row chat-line", button("open", "open", element("b"), element("small"), newsDot()));

export function updateTalk(node, { title, text, unseen }) {
  const [name, said, dot] = node.firstChild.children;
  node.firstChild.title = [title, text].filter(Boolean).join(" · ");
  name.textContent = title;
  said.textContent = text;
  dot.hidden = !unseen;
}

export const jobNode = () => element("div", "row job", button("open", "open"), element("span", "acts"));

export function updateJob(node, { title, text, part, agent, progress, progress: { since } = {} }, app) {
  const isWorking = part === "working";
  if (!isNew(node, "job", [title, text, part, agent, agent && app.colorOf(agent), isWorking && since])) return;
  const [open, acts] = node.children;
  node.classList.toggle("old", isOver(progress));
  open.title = [title, plainText(text)].filter(Boolean).join(" · ");
  open.replaceChildren(agent ? avatar(app, agent) : icon("hash", { size: 15 }), element("span", "about-job", element("b", "", title), element("small", "", plainText(text))), isWorking ? sinceNode(since) : part === "needs" ? newsDot() : "");
  acts.replaceChildren(
    ...(isWorking ? [withHint(button("stop", "act extra", icon("stop", { size: 14 })), "Stop it")] : []),
    withHint(button("menu", "act extra", icon("more", { size: 15 })), "What to do with it", "⌃O"),
  );
}
