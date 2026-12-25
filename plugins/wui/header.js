/** What is above the conversation: where it is, what it is for and what can be done with it. */
import { channelText, headOf } from "/ui.js";
import { avatar } from "./avatar.js";
import { button, element } from "./element.js";
import { attend, smallField } from "./field.js";
import { icon } from "./icon.js";
import { isNew } from "./keep.js";
import { newsDot } from "./sidebar.js";
import { withHint } from "./tooltip.js";

/**
 * @param {object} options
 * @param {HTMLElement} options.header
 * @param {HTMLElement} options.goal where the goal and the date of the channel go
 * @param {any} options.app
 * @param {any} options.navigation
 * @param {{ side: (where: string) => void, menu: (id: number, from: Element) => void, redraw: () => void }} options.on
 */
export function createHeader({ header, goal, app, navigation, on }) {
  const { state } = app;
  const title = element("h1");
  const about = element("p");
  const sides = Object.entries({ left: ["the left sidebar", "←"], right: ["the right sidebar", "→"] }).map(([where, [text, key]]) => {
    const press = Object.assign(button("side", "icon-button side", icon(`panel-${where}`, { size: 17 }), newsDot()), { where });
    const show = withHint(press, `Show ${text}`, key);
    return { where, press, show, text, key };
  });
  const more = withHint(button("menu", "icon-button", icon("more", { size: 17 })), "What to do with this channel");
  let renaming; // the name that changes, while its field is open

  header.append(sides[0].show, title, about, more, sides[1].show);

  /** Each part of the name goes to its channel, and the last one is the one on the screen. */
  function names(name) {
    const parts = name.split("/");
    return parts.flatMap((part, i) => {
      const path = parts.slice(0, i + 1).join("/");
      const text = i ? part : part.slice(1);
      const sign = i ? element("span", "slash", "/") : name.startsWith("@") ? avatar(app, part) : element("span", "sign", name[0]);
      if (i === parts.length - 1) return [sign, Object.assign(element("span", "last", text), { title: path })];
      const place = app.places().find((one) => one.name === path);
      return [sign, place ? Object.assign(button("up", "up", text), { title: `Go to ${path}`, channel: place.id }) : element("span", "", text)];
    });
  }

  const fieldOfName = {
    small: () => renaming,
    type: () => {},
    async finish(name) {
      const mine = renaming;
      if (!name.trim() || mine.sent) return;
      mine.sent = true;
      const done = name.trim() === mine.start || await navigation.edit("PATCH /channels/:channel", { channel: mine.id, name: name.trim() });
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

  goal.addEventListener("click", ({ target }) => {
    const { channel } = target.closest("button") ?? {};
    if (channel) navigation.open(channel);
  });

  return {
    rename(id) {
      renaming = { id, start: app.placeName(id).split("/").at(-1).replace(/^[@#]/, ""), hint: "new name" };
      on.redraw();
    },
    /**
     * @param {{ left: boolean, right: boolean, empty: Record<string, boolean> }} visible which sidebars are on the screen, and which ones have nothing to show
     * @param {string} [page] the title of the one that is over the conversation
     */
    update(visible, page) {
      const channel = page ? undefined : app.places().find(({ id }) => id === state.channel);
      const name = page ?? app.placeName(state.channel);
      const { description, deadline } = channel ?? {};

      if (renaming && renaming.id !== state.channel) renaming = undefined;
      more.hidden = !channel;
      const news = navigation.news();
      for (const { where, press, show, text, key } of sides) {
        const hint = `${visible[where] ? "Hide" : "Show"} ${text}`;
        show.hidden = visible.empty[where];
        press.querySelector(".news").hidden = visible[where] || !news[where];
        press.ariaExpanded = String(visible[where]);
        if (press.ariaLabel === hint) continue;
        press.ariaLabel = hint;
        show.payload = { text: hint, key: visible[where] ? undefined : key };
      }
      if (isNew(title, "name", [name, page !== undefined, Boolean(renaming)])) {
        const field = renaming && smallField(renaming, fieldOfName);
        title.replaceChildren(...(field ? [field] : page ? [element("span", "last", page)] : name ? names(name) : [element("span", "nowhere", "guri")]));
        if (field) attend(field);
      }
      about.textContent = about.title = renaming ? "" : description ?? "";
      const { goal: wanted, asked } = channel ? headOf(app.places(), state.channel) : {};
      const wants = [wanted, channelText({ deadline })].filter(Boolean).join(" · ");
      goal.hidden = !wants && !asked;
      if (!goal.hidden && isNew(goal, "goal", [wants, asked])) goal.replaceChildren(
        ...(wants ? [Object.assign(element("span", "", wants), { title: wants })] : []),
        ...(asked ? [Object.assign(button("up", "up", asked.title), { channel: asked.id })] : []),
      );
      document.title = name ? `${name} · guri` : "guri";
    },
  };
}
