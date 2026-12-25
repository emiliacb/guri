/** How long something has been going on. It moves alone, once a second. */
import { lasted } from "/ui.js";
import { element } from "./element.js";

export const sinceNode = (since) => Object.assign(element("time", "since", lasted(Date.now() - since)), { since });

setInterval(() => { for (const node of document.querySelectorAll(".since")) node.textContent = lasted(Date.now() - node.since); }, 1000);
