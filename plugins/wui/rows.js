/** The rows of what a part of the sidebars has inside. What is done with them is in sidebar.js. */
import { avatar, pictured } from "./avatar.js";
import { createAgents } from "./agents.js";
import { button, element, hide, named, say } from "./element.js";
import { smallField } from "./field.js";
import { arrow, icon } from "./icon.js";
import { jobNode, partNode, talkNode, updateJob, updateTalk } from "./jobs.js";
import { isNew } from "./keep.js";
import { callsMark } from "./news.js";
import { phone } from "./phone.js";
import { withHint } from "./tooltip.js";

export function leadOf(row, app) {
  const { name, depth, icon: own } = row;
  if (depth) return "";
  if (own !== undefined) return own ? icon(own, { size: 15 }) : element("span", "dot");
  return name.startsWith("@") ? avatar(app, name) : pictured(app, row.picture, icon(row.private ? "lock" : "hash", { size: 15 }), row.private);
}

/** What gives all the list to a channel that has more inside than what is seen. */
const allNode = () => element("div", "row channel nested all", button("open", "open", element("span", "name"), element("small", "total")));

/** The channel that has all the list, over it. */
function rootNode() {
  const back = button("unfold", "act back", icon("chevron-left", { size: 16 }), callsMark());
  return element("div", "row root", named(back, "Back"), button("open", "open", element("span", "name"), callsMark()), element("span", "acts",
    named(button("find", "act", icon("search", { size: 15 })), "Search inside"), named(button("create", "act", icon("plus", { size: 15 })), "New subchannel"), named(button("menu", "act", icon("more", { size: 15 })), "What to do with it")));
}

function updateRoot(node, { title, alert, notifies }) {
  const open = node.querySelector(".open");
  hide(node.querySelector(".back .calls"), !alert);
  hide(open.lastChild, !notifies);
  open.firstChild.textContent = open.whole = title;
}

/** The title of a group of a view. */
function headerNode() {
  const open = button("open", "open", arrow(13), element("span", "name"), element("small", "total"));
  return element("div", "row status", open);
}

function updateHeader(node, { title, folded, count, depth = 0 }) {
  const [open] = node.children;
  say(open.querySelector(".name"), title);
  say(open.querySelector(".total"), folded ? count : "");
  open.setAttribute("aria-expanded", String(!folded));
  node.classList.toggle("folded", Boolean(folded));
  node.classList.toggle("nested", depth > 0);
}

function channelNode() {
  return element("div", "row channel", button("open", "open", element("span", "lead"), element("span", "name"), callsMark(), element("small", "row-text")), element("span", "acts"));
}

function updateChannel(node, row, app) {
  const { title, actions = [], more, depth = 0, unfolded, name: place, icon: own } = row;
  const [open, acts] = node.children;
  const text = row.text ?? "";
  const name = own !== undefined || depth ? title : title.replace(/^[@#]/, ""); // the icon says it

  if (isNew(node, "lead", [place, row.private, row.picture, own, depth, app.colorOf(place?.slice(1))])) open.children[0].replaceChildren(leadOf(row, app));
  say(open.children[1], name);
  hide(open.children[2], !row.notifies);
  say(open.children[3], text);
  open.whole = [name, text].filter(Boolean).join(" · ");
  node.style.setProperty("--depth", depth);
  node.classList.toggle("nested", depth > 0);
  node.classList.toggle("unseen", row.fresh);
  if (isNew(node, "acts", [actions, more, depth > 0, row.empty && row.does, phone.matches])) acts.replaceChildren(
    ...(phone.matches || depth || more ? [] : actions.slice(1)).map((action, at) => withHint(Object.assign(button("action", "act extra letter", action.key), { action: at + 1 }), action.title, action.key)),
    ...(row.empty && row.does ? [] : [named(button("menu", "act extra", icon("more", { size: 15 })), "What to do with it")]),
    ...(more ? [named(button("unfold", "act turn", arrow(15)), "What is inside")] : []),
  );
  acts.querySelector(".turn")?.setAttribute("aria-expanded", String(Boolean(unfolded)));
}

const isCut = (node) => node.scrollWidth > node.clientWidth || node.scrollHeight > node.clientHeight;

/** Says the `whole` text of a row to who has the mouse over it, only while something of it is cut. */
function sayWhole(node) {
  const open = node.querySelector(".open");
  if (open) node.addEventListener("pointerenter", () => { open.title = open.whole && [...open.querySelectorAll(".name, .row-text, b, small")].some(isCut) ? open.whole : ""; });
  return node;
}

/**
 * @param {{ app: any, choose: (agent?: string) => void, fieldOf: (naming: any) => any }} options `choose` is for whose work is seen, and `fieldOf` says who has a name that is written
 * @returns {{ make: (row: any) => Element, update: (node: any, row: any, is: { open: boolean, chosen: boolean, held: boolean }) => void }}
 */
export function createRows({ app, choose, fieldOf }) {
  function nodeOf(row) {
    if (row.page && row.heading) return partNode(row);
    if (row.apart === "whose") {
      const agents = createAgents(app, choose);
      return Object.assign(element("div", "whose", agents.node), { agents });
    }
    if (row.naming) return element("div", "row naming", smallField(row.naming, fieldOf(row.naming)));
    if (row.part === "chat") return talkNode();
    if (row.back) return rootNode();
    if (row.does && !row.apart && !row.listed) return allNode();
    if (row.header) return headerNode();
    return row.part ? jobNode() : channelNode();
  }

  return {
    make: (row) => sayWhole(nodeOf(row)),
    update(node, row, is) {
      node.row = row;
      node.style.setProperty("--depth", row.depth ?? 0);
      if (row.page || row.naming) return;
      if (row.apart === "whose") {
        if (isNew(node, "leads", [Boolean(row.leads)])) node.replaceChildren(node.agents.node, ...(row.leads ? [named(button("menu", "act extra", icon("more", { size: 15 })), "What to do with it")] : [])); // its part has no title, which has this button
        return node.agents.update(row.tabs, is.chosen);
      }
      node.classList.toggle("current", is.open);
      node.classList.toggle("chosen", is.chosen);
      node.classList.toggle("held", is.held);
      node.firstChild.ariaCurrent = is.open ? "page" : null;
      if (row.header) updateHeader(node, row);
      else if (row.back) updateRoot(node, row);
      else if (node.classList.contains("all")) [node.firstChild.firstChild.textContent, node.firstChild.lastChild.textContent] = [row.title, row.count];
      else if (row.part === "chat") updateTalk(node, row);
      else if (row.part) updateJob(node, row, app);
      else updateChannel(node, row, app);
    },
  };
}
