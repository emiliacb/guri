/** What is in the place of the conversation: what a view of a plugin shows. What there is, and what the keys do, is in createCenter(). */
import { button, capital, element } from "./element.js";
import { drawBoard } from "./board.js";
import { createCarry } from "./carry.js";
import { drawChanges } from "./changes.js";
import { isNew, keep } from "./keep.js";
import { newsDot } from "./sidebar.js";
import { createWiki } from "./wiki.js";

function itemNode({ header }) {
  if (header) return element("h2", "", header);
  return element("div", "stop entry", button("run", "open"), element("span", "acts"), newsDot());
}

function updateItem(node, row) {
  if (row.header) return;
  const [open, acts, dot] = node.children;
  if (isNew(node, "words", [row.title, row.text])) open.replaceChildren(element("b", "", row.title), element("small", "", row.text));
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

/** @param {{ node: HTMLElement, app: any, navigation: any, on: any }} options `on` has what createWiki() needs */
export function createCenterPage({ node, app, navigation, on }) {
  const { center } = navigation;
  const body = element("div", "view-body");
  const log = element("div", "view-body"); // over the other one, where something can be half written
  const note = Object.assign(element("p", "quiet note-center"), { role: "status" });
  const wiki = createWiki(app, navigation, on);
  const draw = { ...DRAW, pages: wiki.draw };
  let shown; // what is there
  let below; // what `body` has

  /** Shows a thing that was chosen. A heading of a page goes to the top, with what is below it. */
  function reveal(id) {
    const isHeading = String(id).startsWith("heading ");
    const chosen = [...node.querySelectorAll(isHeading ? ".text .stop" : ".stop")].find(({ stop }) => stop === id);
    chosen?.scrollIntoView({ block: isHeading ? "start" : "nearest", inline: "nearest" });
  }

  node.append(log, body, note);
  createCarry(node, center.move);
  node.addEventListener("click", ({ target }) => {
    const pressed = target.closest("button");
    if (!pressed && getSelection().isCollapsed && !target.closest("form")) on.close();
    if (pressed?.act === "back") {
      center.leave();
      on.redraw();
    }
    if (!pressed || (shown.kind === "pages" && wiki.click(pressed)) || pressed.act !== "run") return;
    const { stop } = pressed.closest(".stop");
    center.run(stop, pressed.key);
    reveal(stop);
    on.redraw();
  });

  return {
    /** @param {any} view what is in the place of the conversation, or nothing */
    update(view) {
      node.hidden = !view;
      if (node.hidden) return;
      const isLog = view.kind === "log";
      if (!isLog && (below?.path !== view.path || below.kind !== view.kind)) { // until it is loaded it is a list
        Object.assign(body, { list: undefined, board: undefined, wiki: undefined });
        body.replaceChildren();
      }
      if (view.kind !== "pages") node.append(note);
      [log.hidden, body.hidden] = [!isLog, isLog];
      if (shown?.path !== view.path || shown?.page?.channel !== view.page?.channel) node.scrollTop = 0;
      shown = view;
      if (!isLog) below = view;
      node.className = `page of-${view.kind}`;
      if (isLog) drawChanges(log, view);
      else draw[view.kind](body, view, view.kind === "pages" ? note : app);
      note.hidden = !view.note;
      note.textContent = view.note;
      note.classList.toggle("problem", view.failed);
      const chosen = center.chosen();
      for (const one of node.querySelectorAll(".stop")) one.classList.toggle("chosen", one.stop === chosen);
      if (isNew(node, "chosen", chosen)) reveal(chosen);
    },
  };
}
