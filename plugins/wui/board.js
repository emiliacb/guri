/** The board: what the agents do, in a column for each state. */
import { plainText } from "/ui.js";
import { avatar } from "./avatar.js";
import { button, element } from "./element.js";
import { pictureNode } from "./images.js";
import { isNew, keep } from "./keep.js";
import { newsDot } from "./sidebar.js";
import { sinceNode } from "./since.js";

const PICTURE = { width: 420, height: 150 }; // of a card, at most

function updateCard(node, { title, text, note, agent, mark, since, live, held, image, link }, app) {
  node.classList.toggle("held", Boolean(held));
  if (!isNew(node, "card", [title, text, note, agent, agent && app.colorOf(agent), mark, live && since, image?.name, link])) return;
  if (isNew(node, "picture", [image?.name])) node.picture = image && pictureNode(app, image.name, image.size, PICTURE);
  const end = live && since ? sinceNode(since) : mark ? newsDot() : "";
  node.replaceChildren(element("span", "line-one", agent ? avatar(app, agent) : "", element("b", "", title), end), ...(text ? [element("span", "goal", text)] : []), ...(note ? [element("span", "says", plainText(note))] : []), ...(image ? [node.picture] : []), ...(link ? [element("span", "goes", link)] : []));
}

/** @param {any} view what createCenter() has in shown() */
export function drawBoard(node, { columns, note }, app) {
  node.board ??= node.appendChild(element("div", "board"));
  node.board.hidden = Boolean(note);
  node.board.classList.toggle("moves", columns.some(({ drop }) => drop));
  keep(node.board, columns, {
    key: ({ title }) => title,
    make: ({ title }) => element("section", "", element("h2", "", title, element("small")), element("div", "cards"), element("p", "quiet", "Nothing")),
    update(section, { cards }) {
      const [name, list, nothing] = section.children;
      name.lastChild.textContent = cards.length || "";
      nothing.hidden = cards.length > 0;
      keep(list, cards, { key: ({ id }) => id, make: ({ id }) => Object.assign(button("run", "stop task-card"), { stop: id }), update: (card, row) => updateCard(card, row, app) });
    },
  });
}
