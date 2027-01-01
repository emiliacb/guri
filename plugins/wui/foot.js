/** The foot of the left sidebar: the person, with the menu of what is theirs, and the settings. On a phone it also goes to each view and to the start, near the thumb. */
import { shownName, signedOf } from "/ui.js";
import { avatar, pictured } from "./avatar.js";
import { button, element, hide, named } from "./element.js";
import { arrow, icon } from "./icon.js";
import { isNew } from "./keep.js";
import { callsMark } from "./news.js";
import { phone } from "./phone.js";

/** @param {{ app: any, notices: any, mine: () => any[], views: () => any[], openMenu: Function, settings: () => void, home: () => void, close: () => void }} options `mine` gives the groups of the menu that are between its first and Log out, and `views` what the sidebar of a phone has here and not in its list */
export function createFoot({ app, notices, mine, views, openMenu, settings, home, close }) {
  const name = element("span", "name");
  let face = avatar(app, app.state.person, "medium");
  const me = Object.assign(button("me", "me", face, name, arrow(15)), { ariaHasPopup: "menu" });
  me.addEventListener("click", () => openMenu("", [
    ...notices.options(),
    ...mine(),
    ...(phone.matches ? [[{ title: "Settings", image: "sliders", run: settings }]] : []),
    [{ title: "Log out", image: "log-out", run: app.quit }],
  ], me, { side: "top", from: me, look: "mine", close }));
  const go = button("settings", "icon-button go-settings", icon("sliders", { size: 17 }));
  go.addEventListener("click", settings);

  const mark = callsMark();
  const [image, where] = [element("span", "lead"), element("span", "name")];
  const choose = Object.assign(button("views", "go-views", image, where, mark, arrow(15)), { ariaHasPopup: "menu" });
  const start = { title: "Home", icon: "house", run: home };
  const isHome = () => app.state.channel === null && !app.state.center;
  choose.addEventListener("click", () => openMenu("", [[{ ...start, isCurrent: isHome() }, ...views()].map(({ title, icon: image, ...one }) => ({ ...one, title, image }))], choose, { side: "top", from: choose, look: "mine", close() {} }));
  const back = named(button("home", "icon-button go-home", icon("house", { size: 20 })), "Home");
  back.addEventListener("click", home);

  /** What is open: a view, the start, or a conversation. */
  function updateViews() {
    const all = views();
    const { center, channel } = app.state;
    const view = center && app.views().find(({ path }) => path === center.path); // it can be out of the links
    const open = all.find(({ isCurrent }) => isCurrent) ?? view ?? (isHome() ? start : signedOf(app, channel));
    back.ariaCurrent = isHome() ? "page" : null;
    hide(mark, !all.some(({ notifies, isCurrent }) => notifies && !isCurrent));
    if (!isNew(choose, "open", [open.title, open.icon, open.face, open.picture, open.face && app.colorOf(open.face.slice(1))])) return;
    image.replaceChildren(open.face ? avatar(app, open.face) : pictured(app, open.picture, icon(open.icon ?? "list", { size: 20 })));
    where.textContent = open.name ?? open.title;
    choose.ariaLabel = `${open.title}, go to a view`;
  }

  return {
    node: element("div", "foot", me, choose, back, named(go, "Settings")),
    update() {
      const { person } = app.state;
      name.textContent = me.ariaLabel = shownName(app, person);
      if (phone.matches) updateViews();
      if (!person || face.who === person) return;
      const now = avatar(app, person, "medium"); // they have another user name
      face.replaceWith(now);
      face = now;
    },
  };
}
