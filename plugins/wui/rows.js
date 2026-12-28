/** The rows of what a part of the sidebars has inside. What is done with them is in sidebar.js. */
import { avatar } from "./avatar.js";
import { createAgents } from "./agents.js";
import { button, element, hide, named, say } from "./element.js";
import { smallField } from "./field.js";
import { arrow, icon } from "./icon.js";
import { jobNode, partNode, talkNode, updateJob, updateTalk } from "./jobs.js";
import { isNew } from "./keep.js";
import { newsDot } from "./news.js";
import { phone } from "./phone.js";
import { withHint } from "./tooltip.js";

/** What goes before the name: the icon of a channel or of a page, or who a private conversation is with. One inside another has none. */
function leadOf(row, app) {
  const { view, name, more, depth, apart, isPage } = row;
  if (apart === "favorite" && isPage) return icon("book", { size: 15 });
  if (view) return more || depth ? "" : element("span", "dot");
  if (depth) return "";
  return name.startsWith("@") ? avatar(app, name) : icon(row.private ? "lock" : "hash", { size: 15 });
}

/** What gives all the list to a channel that has more inside than what is seen. */
const allNode = () => element("div", "row channel nested all", button("open", "open", element("span", "name"), element("small", "total")));

/** The channel that has all the list, over it. */
function rootNode() {
  const back = button("unfold", "act back", icon("chevron-left", { size: 16 }), newsDot());
  return element("div", "row root", named(back, "Back"), button("open", "open", element("span", "name")), newsDot(), element("span", "acts",
    named(button("find", "act", icon("search", { size: 15 })), "Search inside"), named(button("create", "act", icon("plus", { size: 15 })), "New subchannel"), named(button("menu", "act", icon("more", { size: 15 })), "What to do with it")));
}

function updateRoot(node, { title, alert, fresh }) {
  const open = node.querySelector(".open");
  node.querySelector(".back .news").hidden = !alert;
  node.querySelector(":scope > .news").hidden = !fresh;
  open.firstChild.textContent = open.title = title;
}

/** The title of a group of a view. */
function headerNode() {
  const open = button("open", "open", arrow(13), element("span", "name"), element("small", "total"));
  return element("div", "row status", open);
}

function updateHeader(node, { title, folded, count }) {
  const [open] = node.children;
  say(open.querySelector(".name"), title);
  say(open.querySelector(".total"), folded ? count : "");
  open.setAttribute("aria-expanded", String(!folded));
  node.classList.toggle("folded", Boolean(folded));
}

function channelNode() {
  return element("div", "row channel", button("open", "open", element("span", "lead"), element("span", "name"), element("small", "about")), element("span", "acts"), newsDot());
}

function updateChannel(node, row, app) {
  const { title, actions = [], view, more, depth = 0, unfolded, name: place } = row;
  const [open, acts, dot] = node.children;
  const text = row.text ?? "";
  const name = view || depth ? title : title.replace(/^[@#]/, ""); // the icon says it

  if (isNew(node, "lead", [place, row.private, more, depth, app.colorOf(place?.slice(1))])) open.children[0].replaceChildren(leadOf(row, app));
  say(open.children[1], name);
  say(open.children[2], text);
  open.title = [name, text].filter(Boolean).join(" · ");
  node.style.setProperty("--depth", depth);
  node.classList.toggle("nested", depth > 0);
  node.classList.toggle("unseen", row.fresh);
  hide(dot, !row.fresh);
  if (isNew(node, "acts", [actions, view, more, row.empty && row.does, phone.matches])) acts.replaceChildren(
    ...(phone.matches ? [] : actions.slice(1)).map((action, at) => withHint(Object.assign(button("action", "act extra", action.key), { action: at + 1 }), action.title, action.key)),
    ...(row.empty && row.does ? [] : [named(button("menu", "act extra", icon("more", { size: 15 })), "What to do with it")]),
    ...(more ? [named(button("unfold", "act turn", arrow(15)), "What is inside")] : []),
  );
  acts.querySelector(".turn")?.setAttribute("aria-expanded", String(Boolean(unfolded)));
}

/**
 * @param {{ app: any, choose: (agent?: string) => void, fieldOf: (naming: any) => any }} options `choose` is for whose work is seen, and `fieldOf` says who has a name that is written
 * @returns {{ make: (row: any) => Element, update: (node: any, row: any, is: { open: boolean, chosen: boolean, held: boolean }) => void }}
 */
export function createRows({ app, choose, fieldOf }) {
  return {
    make(row) {
      if (row.page && row.heading) return partNode(row);
      if (row.apart === "whose") {
        const agents = createAgents(app, choose);
        return Object.assign(element("div", "whose", agents.node), { agents });
      }
      if (row.naming) return element("div", "row naming", smallField(row.naming, fieldOf(row.naming)));
      if (row.part === "chat") return talkNode();
      if (row.back) return rootNode();
      if (row.does && !row.apart && !row.view) return allNode();
      if (row.header) return headerNode();
      return row.part ? jobNode() : channelNode();
    },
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
