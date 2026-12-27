/** What is above the conversation: where it is, what it is for and what can be done with it. */
import { channelText, headOf, titleOf } from "/ui.js";
import { createAgents } from "./agents.js";
import { avatar } from "./avatar.js";
import { button, element } from "./element.js";
import { attend, createNaming, smallField } from "./field.js";
import { icon } from "./icon.js";
import { isNew } from "./keep.js";
import { phone } from "./phone.js";
import { signs } from "./shortcuts.js";
import { newsDot } from "./sidebar.js";
import { withHint } from "./tooltip.js";

/**
 * @param {object} options
 * @param {HTMLElement} options.header
 * @param {HTMLElement} options.goal where the goal and the date of the channel go
 * @param {any} options.app
 * @param {any} options.navigation
 * @param {{ side: (where: string) => void, menu: (id: number, from: Element) => void, only: (agent?: string) => void, search: (from: Element) => void, redraw: () => void }} options.on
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
  const more = withHint(button("menu", "icon-button", icon("more", { size: 17 })), "What to do with it", "⌃O");
  more.classList.add("more");
  const find = withHint(button("search", "icon-button", icon("search", { size: 22 })), "Search"); // where there is no room for the field
  find.classList.add("short");
  const field = button("search", "find", icon("search", { size: 15 }), element("span", "", "Search…"), element("kbd"));
  const agents = createAgents(app, on.only);
  const naming = createNaming(on.redraw);

  header.append(sides[0].show, title, about, agents.node, field, element("div", "joined", find, more, sides[1].show));

  /** Each part of the name goes to its channel, and the last one is the one on the screen. */
  function names(name) {
    const parts = name.split("/");
    return parts.flatMap((part, i) => {
      const path = parts.slice(0, i + 1).join("/");
      const said = titleOf(app.views(), path);
      const isPage = said !== path;
      const text = isPage ? said : i ? part : part.slice(1);
      const sign = i ? element("span", "slash", "/") : isPage ? "" : name.startsWith("@") ? avatar(app, part) : element("span", "sign", name[0]);
      if (i === parts.length - 1) return [sign, Object.assign(element("span", "last", text), { title: said })];
      const place = app.places().find((one) => one.name === path);
      return [sign, place ? Object.assign(button("up", "up", text), { title: `Go to ${said}`, channel: place.id }) : element("span", "", text)];
    });
  }

  header.addEventListener("click", ({ target }) => {
    const pressed = target.closest("button");
    if (pressed?.act === "side") on.side(pressed.where);
    else if (pressed?.act === "up") navigation.open(pressed.channel);
    else if (pressed?.act === "search") on.search(pressed);
    else if (pressed?.act === "menu") on.menu(state.channel, pressed);
  });

  goal.addEventListener("click", ({ target }) => {
    const { channel } = target.closest("button") ?? {};
    if (channel) navigation.open(channel);
  });

  return {
    /** The one of the search that is seen, if there is one. */
    find: () => [field, find.firstElementChild].find((one) => one.offsetWidth),
    rename(id) {
      naming.ask({ id, start: app.placeName(id).split("/").at(-1).replace(/^[@#]/, ""), hint: "new name", save: (name) => navigation.edit("PATCH /channels/:channel", { channel: id, name }) });
    },
    /**
     * @param {{ left: boolean, right: boolean, empty: Record<string, boolean> }} visible which sidebars are on the screen, and which ones have no place now
     * @param {{ title: string, tabs?: any[] }} [page] what is over the conversation, with whose work it can show
     */
    update(visible, page) {
      const channel = page ? undefined : app.places().find(({ id }) => id === state.channel);
      const name = page?.title ?? app.placeName(state.channel);
      const said = page?.title ?? app.titleOf(state.channel);
      const { description, deadline } = channel ?? {};

      if (naming.small() && naming.small().id !== state.channel) naming.leave();
      const renaming = naming.small();
      field.lastElementChild.textContent = signs(navigation.shortcuts.hintsOf("Anywhere", "search")[0].text.split(" ")[0]);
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
      if (isNew(title, "name", [name, said, page !== undefined, Boolean(renaming)])) {
        const small = renaming && smallField(renaming, naming);
        title.replaceChildren(...(small ? [small] : page ? [element("span", "last", name)] : name ? names(name) : [element("span", "nowhere", "guri")]));
        if (small) attend(small);
      }
      if (isNew(agents.node, "place", phone.matches)) (phone.matches ? header : about).after(agents.node);
      agents.node.hidden = !page?.tabs;
      agents.update(page?.tabs ?? [], navigation.center.chosen() === "tabs");
      about.textContent = about.title = renaming ? "" : description ?? "";
      const { goal: wanted, asked } = channel ? headOf(app.places(), state.channel, app.views()) : {};
      const wants = [wanted, channelText({ deadline })].filter(Boolean).join(" · ");
      goal.hidden = !wants && !asked;
      if (!goal.hidden && isNew(goal, "goal", [wants, asked])) goal.replaceChildren(
        ...(wants ? [Object.assign(element("span", "", wants), { title: wants })] : []),
        ...(asked ? [Object.assign(button("up", "up", asked.title), { channel: asked.id })] : []),
      );
      document.title = said ? `${said} · guri` : "guri";
    },
  };
}
