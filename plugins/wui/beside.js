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
    else center.run(pressed.act, pressed.key);
    redraw();
  });
  return {
    update(open) {
      node.hidden = !open;
      node.parentElement.classList.toggle("split", Boolean(open));
      if (!open) return;
      node.classList.toggle("chosen", ["beside", "whole"].includes(center.chosen()));
      if (!isNew(node, "open", open)) return;
      node.replaceChildren(button("back", "button small-button", icon("chevron-left", { size: 14 }), "Back"), element("h2", "", open.about),
        element("div", "acts", ...open.actions.map(({ title, key }) => Object.assign(button("beside", "button small-button", capital(title)), { key }))),
        ...(open.hides ? [element("p", "quiet", "Not all of this channel is shown."), button("whole", "button small-button", "Show the whole channel")] : []),
        ...open.groups.flatMap(groupNodes));
    },
  };
}
