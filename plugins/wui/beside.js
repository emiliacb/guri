/** The data of the row of a view that is open, over its conversation. */
import { button, capital, element } from "./element.js";
import { isNew } from "./keep.js";

const groupNode = ({ title, facts, empty }) => element("div", "group", ...(title ? [element("h3", "", title)] : []),
  facts.length ? element("dl", "", ...facts.map(([name, value]) => element("div", "", element("dt", "", name), element("dd", "", value)))) : element("p", "quiet", empty));

export function createBeside(node, navigation, redraw) {
  const { center } = navigation;
  node.addEventListener("click", ({ target }) => {
    const pressed = target.closest("button");
    if (!pressed) return;
    center.run(pressed.act, pressed.key);
    redraw();
  });
  return {
    update(open) {
      node.hidden = !open;
      if (!open) return;
      node.classList.toggle("chosen", ["beside", "whole"].includes(center.chosen()));
      if (!isNew(node, "open", open)) return;
      node.replaceChildren(element("div", "line-one", element("h2", "", open.about),
        element("div", "acts", ...open.actions.map(({ title, key }) => Object.assign(button("beside", "button small-button", capital(title)), { key })))),
      ...open.groups.map(groupNode),
      ...(open.hides ? [element("p", "quiet hides", "Not all of this channel is shown.", button("whole", "button small-button", "Show the whole channel"))] : []));
    },
  };
}
