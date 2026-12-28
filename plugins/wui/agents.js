/** Whose work is on the screen: the one of everybody, or of only one agent or person. */
import { avatar } from "./avatar.js";
import { button, element, hide } from "./element.js";
import { icon } from "./icon.js";
import { isNew } from "./keep.js";
import { phone } from "./phone.js";
import { newsDot } from "./news.js";

/**
 * @param {any} app
 * @param {(agent?: string) => void} choose
 */
export function createAgents(app, choose) {
  const node = Object.assign(element("div", "agents"), { role: "group", ariaLabel: "Whose work" });

  node.setAttribute("data-drawer-no-drag", ""); // who drags it moves the row, and not the drawer

  node.addEventListener("click", ({ target }) => {
    const pressed = target.closest("button");
    if (pressed) choose(pressed.agent);
  });
  return {
    node,
    /**
     * @param {any[]} tabs what workOf() says
     * @param {boolean} [chosen] whether they have the keys
     */
    update(tabs, chosen = false) {
      if (isNew(node, "tabs", [phone.matches, ...tabs.map(({ title, path }) => [title, path, path && app.colorOf(path)])])) node.replaceChildren(...tabs.map(({ title, path }) => {
        const name = path ? `The work of ${title}` : "The work of everybody";
        return Object.assign(button("agent", "agent", path ? avatar(app, path) : phone.matches ? icon("users", { size: 20 }) : title, newsDot()), { agent: path, title: path ? title : "Everybody", ariaLabel: name });
      }));
      for (const [i, { current, news }] of tabs.entries()) {
        node.children[i].ariaPressed = String(current);
        node.children[i].classList.toggle("chosen", current && chosen);
        hide(node.children[i].lastChild, !news);
      }
      const shown = tabs.findIndex(({ current }) => current);
      if (shown >= 0 && isNew(node, "shown", [shown, node.clientWidth])) node.scrollLeft = node.children[shown].offsetLeft - (node.clientWidth - node.children[shown].offsetWidth) / 2;
    },
  };
}
