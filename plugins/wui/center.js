/** What is in the place of the conversation: what a view of a plugin shows. What there is, and what the keys do, is in createCenter(). */
import { button, capital, element } from "./element.js";
import { drawBoard } from "./board.js";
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
  log: drawChanges,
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
  const note = Object.assign(element("p", "quiet note-center"), { role: "status" });
  const wiki = createWiki(app, navigation, on);
  const draw = { ...DRAW, pages: wiki.draw };
  let shown; // the path and the kind of what is there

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
    on.redraw();
  });

  return {
    /** @param {any} view what is in the place of the conversation, or nothing */
    update(view) {
      node.hidden = !view;
      if (node.hidden) return;
      if (shown?.path !== view.path || shown?.kind !== view.kind) { // until it is loaded it is a list
        Object.assign(body, { list: undefined, board: undefined, wiki: undefined, changes: undefined });
        body.replaceChildren();
        node.replaceChildren(body, note);
      }
      if (shown?.path !== view.path || shown?.page?.channel !== view.page?.channel) node.scrollTop = 0;
      shown = view;
      node.className = `page of-${view.kind}`;
      draw[view.kind](body, view, view.kind === "pages" ? note : app);
      note.hidden = !view.note;
      note.textContent = view.note;
      note.classList.toggle("problem", view.failed);
      const chosen = center.chosen();
      for (const one of body.querySelectorAll(".stop")) one.classList.toggle("chosen", one.stop === chosen);
      if (isNew(node, "chosen", chosen)) body.querySelector(".chosen")?.scrollIntoView({ block: "nearest", inline: "nearest" });
    },
  };
}
