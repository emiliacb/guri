/** The data of the row of a view that is open, next to its conversation. */
import { button, capital, element } from "./element.js";
import { icon } from "./icon.js";
import { isNew } from "./keep.js";

const groupNodes = ({ title, facts, empty }) => [
  ...(title ? [element("h3", "", title)] : []),
  facts.length ? element("dl", "", ...facts.flatMap(([name, value]) => [element("dt", "", name), element("dd", "", value)])) : element("p", "quiet", empty),
];

export function createBeside(node, navigation, redraw) {
  const { center } = navigation;
  node.addEventListener("click", ({ target }) => {
    const pressed = target.closest("button");
    if (!pressed) return;
    if (pressed.act === "back") center.back();
    else center.run("beside", pressed.key);
    redraw();
  });
  return {
    update(open) {
      node.hidden = !open;
      node.parentElement.classList.toggle("split", Boolean(open));
      if (!open) return;
      node.classList.toggle("chosen", center.chosen() === "beside");
      if (!isNew(node, "open", open)) return;
      node.replaceChildren(button("back", "button small-button", icon("chevron-left", { size: 14 }), "Back"), element("h2", "", open.about),
        element("div", "acts", ...open.actions.map(({ title, key }) => Object.assign(button("run", "button small-button", capital(title)), { key }))),
        ...open.groups.flatMap(groupNodes));
    },
  };
}
