/** The board: what agents and people do, in a column for each state. */
import { plainText } from "/ui.js";
import { avatar } from "./avatar.js";
import { button, element } from "./element.js";
import { pictureNode } from "./images.js";
import { isNew, keep } from "./keep.js";
import { glide } from "./motion.js";
import { newsDot } from "./news.js";
import { sinceNode } from "./since.js";

const PICTURE = { width: 420, height: 150 }; // of a card, at most

function updateCard(node, { title, text, note, agent, mark, since, live, needs, held, image, link }, app) {
  node.classList.toggle("held", Boolean(held));
  node.classList.toggle("waits", needs);
  if (!isNew(node, "card", [title, text, note, agent, agent && app.colorOf(agent), mark, live && since, image?.name, link])) return;
  if (isNew(node, "picture", [image?.name])) node.picture = image && pictureNode(app, image.name, image.size, { largest: PICTURE });
  const end = live && since ? sinceNode(since, app) : mark ? newsDot() : "";
  node.replaceChildren(element("span", "line-one", agent ? avatar(app, agent) : "", element("b", "", title), end), ...(text ? [element("span", "goal", text)] : []), ...(note ? [element("span", "says", plainText(note))] : []), ...(image ? [node.picture] : []), ...(link ? [element("span", "goes", link)] : []));
}

/** The cards by their id, without the one that a hand takes: carry.js moves that one. */
function cardsOf(board) {
  const { stop } = document.querySelector(".goal-card.carried") ?? {};
  return new Map([...board.querySelectorAll(".goal-card")].filter((card) => card.stop !== stop).map((card) => [card.stop, card]));
}

/** @param {any} view what createCenter() has in shown() */
export function drawBoard(node, { path, columns, filters, note }, app) {
  node.board ??= node.appendChild(element("div", "board"));
  const isOther = isNew(node.board, "list", [filters?.key, note]);
  const isMoved = isNew(node.board, "cards", columns.map(({ cards }) => cards.map(({ id }) => id)));
  if (!node.board.checkVisibility()) node.board.isKnown = false; // one that opens shows what it had, until it has what it asked for
  const go = isMoved && !isOther && node.board.isKnown ? glide(cardsOf(node.board), 200) : undefined; // one that goes to another column is another node
  node.board.hidden = Boolean(note);
  node.board.classList.toggle("moves", Boolean(filters) || columns.some(({ drop }) => drop));
  keep(node.board, columns, {
    key: ({ title }) => title,
    make: ({ title }) => element("section", "", element("h2", "", title, element("small")), element("div", "cards"), element("p", "quiet", "Nothing")),
    update(section, { cards }) {
      const [name, list, nothing] = section.children;
      name.lastChild.textContent = cards.length || "";
      nothing.hidden = cards.length > 0;
      keep(list, cards, { key: ({ id }) => id, make: ({ id }) => Object.assign(button("run", "stop goal-card"), { stop: id }), update: (card, row) => updateCard(card, row, app) });
    },
  });
  go?.(cardsOf(node.board));
  const { asked, stale } = app.view(path);
  node.board.isKnown ||= !asked && !stale;
}
