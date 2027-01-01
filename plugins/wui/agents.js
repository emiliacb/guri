/** Whose work is on the screen: the one of everybody, or of only one agent or person. */
import { avatar } from "./avatar.js";
import { button, element, hide } from "./element.js";
import { icon } from "./icon.js";
import { isNew } from "./keep.js";
import { phone } from "./phone.js";
import { callsMark } from "./news.js";
import { withHint } from "./tooltip.js";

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
        const tab = button("agent", "agent", path ? avatar(app, path) : phone.matches ? icon("users", { size: 20 }) : title, callsMark());
        const hinted = withHint(tab, path ? title : "Everybody");
        Object.assign(tab, { agent: path, ariaLabel: name });
        return hinted;
      }));
      const all = [...node.children].map((one) => one.firstChild);
      for (const [i, { current, notifies }] of tabs.entries()) {
        all[i].ariaPressed = String(current);
        all[i].classList.toggle("chosen", current && chosen);
        hide(all[i].lastChild, !notifies);
      }
      const shown = tabs.findIndex(({ current }) => current);
      if (shown >= 0 && isNew(node, "shown", [shown, node.clientWidth])) node.scrollLeft = all[shown].offsetLeft - (node.clientWidth - all[shown].offsetWidth) / 2;
    },
  };
}
