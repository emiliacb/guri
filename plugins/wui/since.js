/** How long something has been going on. It moves alone, once a second. */
import { lasted } from "/ui.js";
import { element } from "./element.js";

export function sinceNode(since, app) {
  const says = () => lasted(app.now() - since);
  return Object.assign(element("time", "since", says()), { says });
}

setInterval(() => { for (const node of document.querySelectorAll(".since")) if (node.says) node.textContent = node.says(); }, 1000); // the copy of a card that the hand carries has none
