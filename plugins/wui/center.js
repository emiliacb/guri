/** What is in the place of the conversation: what a view of a plugin shows. What there is, and what the keys do, is in createCenter(). */
import { ADDS } from "/ui.js";
import { avatar } from "./avatar.js";
import { button, capital, element, hide, named } from "./element.js";
import { drawBoard } from "./board.js";
import { createCarry } from "./carry.js";
import { drawChanges } from "./changes.js";
import { drawChats } from "./chats.js";
import { icon } from "./icon.js";
import { imageData } from "./images.js";
import { createInto } from "./into.js";
import { isNew, keep } from "./keep.js";
import { callsMark } from "./news.js";
import { createWiki, listNode } from "./wiki.js";

const HOLD = { ms: 450, still: 9 }; // of a finger on a line, which scrolls the page until then

/** A row that is a single line, with its columns at the right. A phone has them below its name. */
function lineNode() {
  const more = named(button("more", "act extra", icon("more", { size: 15 })), "What to do with it");
  more.setAttribute("aria-haspopup", "menu");
  return element("div", "stop entry thin", button("run", "open"), more);
}

function updateLine(node, { title, icon: kind, facts, at, depth, held, aimed }) {
  const [open] = node.children;
  if (isNew(node, "words", [title, kind, facts, at])) open.replaceChildren(icon(kind, { size: 16 }), element("b", "", title),
    element("span", "facts", ...facts.map((fact) => element("small", "", fact))), element("small", "thin-at", at));
  node.style.setProperty("--depth", depth);
  node.classList.toggle("dragged", Boolean(held));
  node.classList.toggle("aimed", Boolean(aimed));
}

function itemNode({ header, icon: kind }) {
  if (header) return element("h2", "", header);
  if (kind) return lineNode();
  return element("div", "stop entry", button("run", "open"), element("span", "acts"), callsMark());
}

function updateItem(node, row) {
  if (row.header) return;
  if (row.icon) return updateLine(node, row);
  const [open, acts, mark] = node.children;
  if (isNew(node, "words", [row.title, row.text])) open.replaceChildren(element("b", "", row.title), element("small", "", row.text));
  node.style.setProperty("--depth", row.depth);
  const others = row.actions.slice(1);
  if (isNew(node, "acts", others)) acts.replaceChildren(...others.map(({ title, key }) => Object.assign(button("run", "button small-button", capital(title)), { key })));
  node.classList.toggle("unseen", row.news);
  hide(mark, !row.notifies);
}

const DRAW = {
  board: drawBoard,
  list(node, { rows, title, about, adds }) {
    if (!node.list) {
      node.adds = Object.assign(element("span", "stop acts"), { stop: ADDS });
      node.replaceChildren(element("div", "list-top", node.top = element("h1"), node.adds), node.about = element("p", "quiet list-about"), node.list = element("div", "items"));
    }
    node.top.textContent = title;
    node.about.textContent = about;
    if (isNew(node, "adds", adds)) node.adds.replaceChildren(...adds.map(({ title: name, key }) => Object.assign(button("run", "button small-button", icon("plus", { size: 14 }), capital(name)), { key })));
    keep(node.list, rows, { key: ({ id, header, icon: kind }) => header ? `/${header}` : kind ? `line ${id}` : id, make: itemNode, update: (one, row) => {
      one.stop = row.id;
      updateItem(one, row);
    } });
  },
};

function drawProfile(node, { name, called, role, about, does, doing, idle }, app) {
  node.changes = undefined; // or the changes would not be drawn here again
  const lines = element("div", "goal-lines");
  drawChats(lines, doing, app);
  node.replaceChildren(button("back", "button small-button", icon("chevron-left", { size: 14 }), "Back"),
    element("div", "profile", avatar(app, name, "big"), element("div", "", element("h1", "", called), element("p", "quiet", role))),
    element("div", "does", ...does.map(({ id, title }) => Object.assign(button(id, "button small-button", title), { who: name }))),
    element("h2", "", "Doing now"), lines, element("p", "quiet idle", idle), element("p", "about", about));
}

/** @param {{ node: HTMLElement, app: any, navigation: any, places: () => HTMLElement, on: any }} options `on` has what createWiki() needs, with `favorites` as createShift() has it, and `places` is what the column has, which is here where there is no room for one */
export function createCenterPage({ node, app, navigation, places, on }) {
  const { center } = navigation;
  const body = element("div", "view-body");
  const log = element("div", "view-body"); // over the other one, where something can be half written
  const note = Object.assign(element("p", "quiet note-center"), { role: "status" });
  const files = Object.assign(element("input"), { type: "file", accept: "image/*", hidden: true });
  const wiki = createWiki(app, navigation, { ...on, reveal });
  const draw = { ...DRAW, pages: wiki.draw, places: drawPlaces };
  /** What a view of pages has while none is open, and below it its column, where there is no room for one. */
  function drawPlaces(into, { title, start, under, isBeside }) {
    if (start) {
      if (!into.start) into.prepend(into.start = element("div", "view-start", element("h1"), element("div", "lists"), element("h2")));
      const [heading, lists, pages] = into.start.children;
      heading.textContent = title;
      pages.textContent = under;
      pages.hidden = !under;
      if (isNew(into.start, "rows", start)) lists.replaceChildren(...start.map(listNode));
    }
    if (!isBeside && places().parentElement !== into) into.append(places());
  }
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
  let held; // the line that a finger is on, until its menu is open or it is let go
  const menuOf = (line, place, from) => on.menu(line.stop, place, from);
  createInto(node, { center, favorites: on.favorites, menu: (line, at) => menuOf(line, { ...at, width: 0, height: 0 }, line) });
  function letGo() {
    clearTimeout(held?.timer);
    held = undefined;
  }
  node.addEventListener("pointerdown", ({ target, isPrimary, pointerType, clientX: x, clientY: y }) => {
    letGo();
    const line = target.closest(".entry");
    if (!line || !center.rowOf(line.stop) || !isPrimary || pointerType !== "touch" || target.closest('[aria-haspopup="menu"]') || center.canTake(line.stop)) return;
    held = { x, y, timer: setTimeout(() => {
      held.isOpen = true; // and the click that comes when it is let go is not one
      menuOf(line, { x, y, width: 0, height: 0 }, line);
    }, HOLD.ms) };
  });
  node.addEventListener("pointermove", ({ clientX, clientY }) => { if (held && !held.isOpen && Math.hypot(clientX - held.x, clientY - held.y) > HOLD.still) letGo(); });
  node.addEventListener("pointercancel", letGo);
  node.addEventListener("pointerup", () => clearTimeout(held?.timer));
  node.addEventListener("contextmenu", (event) => {
    const line = event.target.closest(".entry");
    if (!line || !center.rowOf(line.stop)) return;
    event.preventDefault();
    if (event.pointerType !== "touch") menuOf(line, { x: event.clientX, y: event.clientY, width: 0, height: 0 }, event.target);
  });
  const clicked = ({ target }) => {
    if (held?.isOpen) return letGo();
    const pressed = target.closest("button");
    center.forget();
    if (!pressed && getSelection().isCollapsed && !target.closest("form, .writer, .late, [contenteditable]")) on.close();
    if (pressed?.act === "more") return menuOf(pressed.closest(".thin"), pressed, pressed);
    if (pressed?.act === "back") {
      center.leave();
      on.redraw();
    }
    if (pressed?.act === "picture") Object.assign(files, { who: pressed.who }).click();
    if (pressed?.act === "animal") center.setPicture(pressed.who);
    if (!pressed || (shown.kind === "pages" && wiki.click(pressed)) || pressed.act !== "run") return;
    const { stop } = pressed.closest(".stop, .about");
    center.run(stop, pressed.key);
    if (!pressed.key) reveal(stop); // with one it does something where it is, which can be far from the start of what is chosen
    on.redraw();
  };
  for (const one of [node, wiki.corner]) one.addEventListener("click", clicked);

  return {
    /** Chooses the file of the picture of somebody, by name, or of a channel, by id. A browser only opens it while a press lasts. */
    pickPicture: (who) => Object.assign(files, { who }).click(),
    /** The menu of the row that the keys chose, below it. */
    showMenu(id) {
      const { x, bottom } = node.querySelector(".entry.chosen").getBoundingClientRect();
      on.menu(id, { x: x + 10, y: bottom, width: 0, height: 0 });
    },
    /** @param {any} view what is in the place of the conversation, or nothing */
    update(view) {
      node.hidden = !view;
      wiki.corner.hidden = view?.kind !== "pages" || !view.page;
      const isOver = view?.kind === "log" || view?.kind === "profile";
      if ((node.hidden || isOver) && body.board) body.board.isKnown = false;
      if (node.hidden) return;
      if (!isOver && (below?.path !== view.path || below.kind !== view.kind)) { // until it is loaded it is a list
        Object.assign(body, { list: undefined, board: undefined, wiki: undefined, start: undefined });
        body.replaceChildren();
      }
      if (view.kind !== "pages") node.append(note);
      [log.hidden, body.hidden] = [!isOver, isOver];
      if (shown?.path !== view.path || shown?.title !== view.title || shown?.page?.channel !== view.page?.channel) node.scrollTop = 0;
      shown = view;
      if (!isOver) below = view;
      node.className = `page of-${view.kind}`;
      if (view.kind === "log") drawChanges(log, view, { chosen: center.chosen(), open(stop) {
        center.run(stop);
        on.redraw();
      } });
      else if (view.kind === "profile") drawProfile(log, view, app);
      else draw[view.kind](body, view, view.kind === "pages" ? note : app);
      note.hidden = !view.note;
      if (isNew(note, "words", [view.note, view.filters?.on, view.kind === "places" && view.adds])) note.replaceChildren(view.note, ...(view.note && view.filters?.on ? [Object.assign(button("run", "stop button small-button", "Clear"), { stop: "clear" })] : []),
        ...(view.kind === "places" ? view.adds : []).map(({ title }) => Object.assign(button("run", "stop button small-button", icon("plus", { size: 14 }), capital(title)), { stop: ADDS })));
      note.classList.toggle("problem", view.failed);
      const chosen = center.chosen();
      for (const one of [node, wiki.corner].flatMap((where) => [...where.querySelectorAll(".stop")])) one.classList.toggle("chosen", one.stop === chosen);
      const seen = center.seen();
      if (isNew(node, "chosen", seen)) reveal(seen);
    },
  };
}
