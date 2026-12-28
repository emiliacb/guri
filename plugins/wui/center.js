/** What is in the place of the conversation: what a view of a plugin shows. What there is, and what the keys do, is in createCenter(). */
import { avatar } from "./avatar.js";
import { button, capital, element } from "./element.js";
import { drawBoard } from "./board.js";
import { createCarry } from "./carry.js";
import { drawChanges } from "./changes.js";
import { drawChats } from "./chats.js";
import { arrow, icon } from "./icon.js";
import { imageData } from "./images.js";
import { isNew, keep } from "./keep.js";
import { newsDot } from "./news.js";
import { createWiki } from "./wiki.js";

function itemNode({ header }) {
  if (header) return element("h2", "", header);
  return element("div", "stop entry", button("run", "open"), element("span", "acts"), newsDot());
}

function updateItem(node, row) {
  if (row.header) return;
  const [open, acts, dot] = node.children;
  if (isNew(node, "words", [row.title, row.text, row.unfolded === undefined])) open.replaceChildren(element("b", "", ...(row.unfolded === undefined ? [] : [arrow(13)]), row.title), element("small", "", row.text));
  if (row.unfolded === undefined) open.removeAttribute("aria-expanded");
  else open.setAttribute("aria-expanded", String(row.unfolded));
  node.style.setProperty("--depth", row.depth);
  const others = row.actions.slice(1);
  if (isNew(node, "acts", others)) acts.replaceChildren(...others.map(({ title, key }) => Object.assign(button("run", "button small-button", capital(title)), { key })));
  dot.hidden = !row.news;
}

const DRAW = {
  board: drawBoard,
  list(node, { rows, title }) {
    if (!node.list) node.replaceChildren(node.top = element("h1"), node.list = element("div", "items"));
    node.top.textContent = title;
    keep(node.list, rows, { key: ({ id, header }) => header ? `/${header}` : id, make: itemNode, update: (one, row) => {
      one.stop = row.id;
      updateItem(one, row);
    } });
  },
};

function drawProfile(node, { name, role, about, does, doing, idle }, app) {
  node.changes = undefined; // or the changes would not be drawn here again
  const lines = element("div", "goal-lines");
  drawChats(lines, doing, app);
  node.replaceChildren(button("back", "button small-button", icon("chevron-left", { size: 14 }), "Back"),
    element("div", "profile", avatar(app, name, "big"), element("div", "", element("h1", "", name), element("p", "quiet", role))),
    element("div", "does", ...does.map(({ id, title }) => Object.assign(button(id, "button small-button", title), { who: name }))),
    element("h2", "", "Doing now"), lines, element("p", "quiet idle", idle), element("p", "about", about));
}

/** @param {{ node: HTMLElement, app: any, navigation: any, on: any }} options `on` has what createWiki() needs */
export function createCenterPage({ node, app, navigation, on }) {
  const { center } = navigation;
  const body = element("div", "view-body");
  const log = element("div", "view-body"); // over the other one, where something can be half written
  const note = Object.assign(element("p", "quiet note-center"), { role: "status" });
  const files = Object.assign(element("input"), { type: "file", accept: "image/*", hidden: true });
  const wiki = createWiki(app, navigation, { ...on, reveal });
  const draw = { ...DRAW, pages: wiki.draw };
  let shown; // what is there
  let below; // what `body` has

  /** Shows a thing that was chosen. A heading or a block of a page goes to the top, with what is below it. */
  function reveal(id) {
    const [, kind, which] = /^(heading|block) (.+)$/.exec(id) ?? [];
    const chosen = kind === "heading" ? wiki.headings()[which] : (kind && wiki.lineOf(which)) || [...node.querySelectorAll(kind ? ".text *" : ".stop")].find(({ stop, block }) => kind ? block === which : stop === id);
    chosen?.scrollIntoView({ block: kind ? "start" : "nearest", inline: "nearest" });
  }

  files.addEventListener("change", async () => {
    const [file] = files.files;
    files.value = ""; // the same file again is a change too
    if (!file) return;
    try { await center.setPicture(files.who, await imageData(file)); } catch ({ message }) {
      app.state.notice = message;
      on.redraw();
    }
  });
  node.append(log, body, note, files);
  node.before(wiki.corner);
  node.addEventListener("scroll", wiki.mark, { passive: true });
  createCarry(node, center);
  const clicked = ({ target }) => {
    const pressed = target.closest("button");
    center.forget();
    if (!pressed && getSelection().isCollapsed && !target.closest("form, .writer, .late, [contenteditable]")) on.close();
    if (pressed?.act === "back") {
      center.leave();
      on.redraw();
    }
    if (pressed?.act === "picture") Object.assign(files, { who: pressed.who }).click();
    if (pressed?.act === "animal") center.setPicture(pressed.who);
    if (!pressed || (shown.kind === "pages" && wiki.click(pressed)) || pressed.act !== "run") return;
    const { stop } = pressed.closest(".stop");
    center.run(stop, pressed.key);
    if (!pressed.key) reveal(stop); // with one it does something where it is, which can be far from the start of what is chosen
    on.redraw();
  };
  for (const one of [node, wiki.corner]) one.addEventListener("click", clicked);

  return {
    /** @param {any} view what is in the place of the conversation, or nothing */
    update(view) {
      node.hidden = !view;
      wiki.corner.hidden = view?.kind !== "pages" || !view.page;
      if (node.hidden) return;
      const isOver = view.kind === "log" || view.kind === "profile";
      if (!isOver && (below?.path !== view.path || below.kind !== view.kind)) { // until it is loaded it is a list
        Object.assign(body, { list: undefined, board: undefined, wiki: undefined });
        body.replaceChildren();
      }
      if (view.kind !== "pages") node.append(note);
      [log.hidden, body.hidden] = [!isOver, isOver];
      if (shown?.path !== view.path || shown?.page?.channel !== view.page?.channel) node.scrollTop = 0;
      shown = view;
      if (!isOver) below = view;
      node.className = `page of-${view.kind}`;
      if (view.kind === "log") drawChanges(log, view);
      else if (view.kind === "profile") drawProfile(log, view, app);
      else draw[view.kind](body, view, view.kind === "pages" ? note : app);
      note.hidden = !view.note;
      if (isNew(note, "words", [view.note, view.filters?.on])) note.replaceChildren(view.note, ...(view.note && view.filters?.on ? [Object.assign(button("run", "stop button small-button", "Clear"), { stop: "clear" })] : []));
      note.classList.toggle("problem", view.failed);
      const chosen = center.chosen();
      for (const one of [node, wiki.corner].flatMap((where) => [...where.querySelectorAll(".stop")])) one.classList.toggle("chosen", one.stop === chosen);
      const seen = center.seen();
      if (isNew(node, "chosen", seen)) reveal(seen);
    },
  };
}
