/** What comes from the bottom of a phone, over the page. */
import { element } from "./element.js";
import "./sdk.js";

/**
 * @param {string} name
 * @param {{ byKeys: () => boolean, leave: () => void }} on `leave` is for who takes it away with a finger, or touches out of it
 */
export function createSheet(name, { byKeys, leave }) {
  const title = element("h2", "sheet-title");
  const content = Object.assign(element("ui-drawer-content", "drawer sheet", element("div", "handle"), title), { ariaLabel: name });
  const drawer = element("ui-drawer", "", element("ui-drawer-backdrop", "backdrop"), content);
  drawer.setAttribute("side", "bottom");
  content.setAttribute("keep-mounted", "");
  content.setAttribute("initial-focus", "none");
  content.setAttribute("final-focus", "none");
  drawer.addEventListener("openchange", ({ detail }) => { if (!detail.value && detail.reason !== "imperative") leave(); });
  document.body.append(drawer);
  return {
    content,
    /** @param {string} [heading] what is written over what it has */
    show(is, heading) {
      if (is && heading) content.ariaLabel = title.textContent = heading;
      if (is === drawer.api.isOpen()) return;
      drawer.physics = byKeys() ? { response: 0.001 } : undefined;
      drawer.setAttribute("modal", byKeys() ? "false" : "trap-focus");
      if (is) drawer.api.open();
      else drawer.api.close();
    },
  };
}
