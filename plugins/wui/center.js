/** What is in the place of the conversation: what a view of a plugin shows. What there is, and what the keys do, is in createCenter(). */
import { button, capital, element } from "./element.js";
import { drawBoard } from "./board.js";
import { isNew, keep } from "./keep.js";
import { newsDot } from "./sidebar.js";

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

/** @param {{ node: HTMLElement, app: any, navigation: any, on: { redraw: () => void } }} options */
export function createCenterPage({ node, app, navigation, on }) {
  const { center } = navigation;
  const body = element("div", "view-body");
  const note = Object.assign(element("p", "quiet note-center"), { role: "status" });
  let shown; // the path and the kind of what is there

  node.append(body, note);
  node.addEventListener("click", ({ target }) => {
    const pressed = target.closest("button");
    if (pressed?.act !== "run") return;
    const { stop } = pressed.closest(".stop");
    center.run(stop, pressed.key);
    on.redraw();
  });

  return {
    /** @param {any} view what covers the conversation, or nothing */
    update(view) {
      node.hidden = !DRAW[view?.kind];
      if (node.hidden) return;
      if (shown?.path !== view.path || shown.kind !== view.kind) { // until it is loaded it is a list
        shown = view;
        Object.assign(body, { list: undefined, board: undefined });
        body.replaceChildren();
        node.scrollTop = 0;
      }
      node.className = `page of-${view.kind}`;
      DRAW[view.kind](body, view, app);
      note.hidden = !view.note;
      note.textContent = view.note;
      note.classList.toggle("problem", view.failed);
      const chosen = center.chosen();
      for (const one of body.querySelectorAll(".stop")) one.classList.toggle("chosen", one.stop === chosen);
      if (isNew(node, "chosen", chosen)) body.querySelector(".chosen")?.scrollIntoView({ block: "nearest", inline: "nearest" });
    },
  };
}
