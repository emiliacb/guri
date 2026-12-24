/** What is above the conversation: where it is, what it is for and what can be done with it. */
import { channelText } from "/ui.js";
import { button, element } from "./element.js";
import { attend, smallField } from "./field.js";
import { icon } from "./icon.js";
import { isNew } from "./keep.js";
import { withHint } from "./tooltip.js";

/**
 * @param {object} options
 * @param {HTMLElement} options.header
 * @param {HTMLElement} options.goal where the goal and the date of the channel go
 * @param {any} options.app
 * @param {any} options.navigation
 * @param {{ side: (where: string) => void, menu: (id: number, from: Element) => void, status: (name: string, id: number) => Promise<boolean>, redraw: () => void }} options.on
 */
export function createHeader({ header, goal, app, navigation, on }) {
  const { state } = app;
  const title = element("h1");
  const about = element("p");
  const [left, right] = [["left", "Show the channels", "←"], ["right", "Show the direct messages", "→"]]
    .map(([where, text, key]) => withHint(Object.assign(button("side", "icon-button side", icon(`panel-${where}`, { size: 17 })), { where }), text, key));
  const more = withHint(button("menu", "icon-button", icon("more", { size: 17 })), "What to do with this channel");
  let renaming; // the field that is open in the place of the name: for another name, or for a new status

  header.append(left, title, about, more, right);

  /** Each part of the name goes to its channel, and the last one is the one on the screen. */
  function names(name) {
    const parts = name.split("/");
    return parts.flatMap((part, i) => {
      const path = parts.slice(0, i + 1).join("/");
      const text = i ? part : part.slice(1);
      const sign = i ? [element("span", "slash", "/")] : [element("span", "sign", name[0])];
      if (i === parts.length - 1) return [...sign, Object.assign(element("span", "last", text), { title: path })];
      const place = app.places().find((one) => one.name === path);
      return [...sign, place ? Object.assign(button("up", "up", text), { title: `Go to ${path}`, channel: place.id }) : element("span", "", text)];
    });
  }

  const fieldOfName = {
    small: () => renaming,
    type: () => {},
    async finish(name) {
      const mine = renaming;
      if (!name.trim() || mine.sent) return;
      mine.sent = true;
      const done = name.trim() === mine.start || await (mine.path ? navigation.edit("PATCH /channels/:channel", { channel: mine.id, name: name.trim() }) : on.status(name.trim(), mine.id));
      mine.sent = false;
      if (done && renaming === mine) fieldOfName.leave();
    },
    leave() {
      renaming = undefined;
      on.redraw();
    },
  };

  header.addEventListener("click", ({ target }) => {
    const pressed = target.closest("button");
    if (pressed?.act === "side") on.side(pressed.where);
    else if (pressed?.act === "up") navigation.open(pressed.channel);
    else if (pressed?.act === "menu") on.menu(state.channel, pressed);
  });

  return {
    rename(id) {
      renaming = { id, path: "name", start: app.placeName(id).split("/").at(-1).replace(/^[@#]/, ""), hint: "new name" };
      on.redraw();
    },
    /** Opens the field for a new status, which the channel gets. */
    addStatus(id) {
      renaming = { id, start: "", hint: "new status" };
      on.redraw();
    },
    /**
     * @param {{ left: boolean, right: boolean }} visible which sidebars are on the screen
     * @param {string} [page] the title of the one that is over the conversation
     */
    update(visible, page) {
      const channel = page ? undefined : app.places().find(({ id }) => id === state.channel);
      const name = page ?? app.placeName(state.channel);
      const { description, goal: wanted, deadline } = channel ?? {};

      if (renaming && renaming.id !== state.channel) renaming = undefined;
      [left.hidden, right.hidden, more.hidden] = [visible.left, visible.right, !channel];
      if (isNew(title, "name", [name, page !== undefined, renaming?.hint])) {
        const field = renaming && smallField(renaming, fieldOfName);
        title.replaceChildren(...(field ? [field] : page ? [element("span", "last", page)] : name ? names(name) : [element("span", "nowhere", "guri")]));
        if (field) attend(field);
      }
      about.textContent = about.title = renaming ? "" : description ?? "";
      goal.hidden = !wanted && !deadline;
      if (!goal.hidden && isNew(goal, "goal", [wanted, deadline])) goal.replaceChildren(icon("target", { size: 14 }), Object.assign(element("span", "", channelText({ goal: wanted, deadline })), { title: wanted ?? "" }));
      document.title = name ? `${name} · guri` : "guri";
    },
  };
}
