/** The foot of the left sidebar: the person, with the menu of what is theirs, and the settings. */
import { shownName } from "/ui.js";
import { avatar } from "./avatar.js";
import { button, element, named } from "./element.js";
import { arrow, icon } from "./icon.js";
import { askToNotify, notifyState } from "./notify.js";

/** @param {{ app: any, mine: () => any[], openMenu: Function, settings: () => void, close: () => void }} options `mine` gives the groups of the menu that are between its first and Log out */
export function createFoot({ app, mine, openMenu, settings, close }) {
  const name = element("span", "name");
  let face = avatar(app, app.state.person, "medium");
  const me = Object.assign(button("me", "me", face, name, arrow(15)), { ariaHasPopup: "menu" });
  me.addEventListener("click", () => openMenu("", [
    ...(notifyState() === "ask" ? [[{ title: "Allow notifications", image: "bell", run: askToNotify }]] : []),
    ...mine(),
    [{ title: "Log out", image: "log-out", run: app.quit }],
  ], me, { side: "top", from: me, look: "mine", close }));
  const go = button("settings", "icon-button go-settings", icon("sliders", { size: 17 }));
  go.addEventListener("click", settings);
  return {
    node: element("div", "foot", me, named(go, "Settings")),
    update() {
      const { person } = app.state;
      name.textContent = me.ariaLabel = shownName(app, person);
      if (!person || face.who === person) return;
      const now = avatar(app, person, "medium"); // they have another user name
      face.replaceWith(now);
      face = now;
    },
  };
}
