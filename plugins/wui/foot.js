/** The foot of the left sidebar: the person, with the menu of what is theirs, and the settings. */
import { avatar } from "./avatar.js";
import { button, element, named } from "./element.js";
import { arrow, icon } from "./icon.js";
import { askToNotify, notifyState } from "./notify.js";

/** @param {{ app: any, mine: () => any[], openMenu: Function, settings: () => void, close: () => void }} options `mine` gives the groups of the menu that are between its first and Log out */
export function createFoot({ app, mine, openMenu, settings, close }) {
  const { person } = app.state;
  const me = Object.assign(button("me", "me", avatar(app, person, "medium"), element("span", "name", person), arrow(15)), { ariaLabel: person, ariaHasPopup: "menu" });
  me.addEventListener("click", () => openMenu("", [
    ...(notifyState() === "ask" ? [[{ title: "Allow notifications", image: "bell", run: askToNotify }]] : []),
    ...mine(),
    [{ title: "Log out", image: "log-out", run: app.quit }],
  ], me, { side: "top", from: me, look: "mine", close }));
  const go = button("settings", "icon-button go-settings", icon("sliders", { size: 17 }));
  go.addEventListener("click", settings);
  return element("div", "foot", me, named(go, "Settings"));
}
