/** What is above the conversation: where it is, what it is for and what can be done with it. */
import { channelText, headOf, pictureIn, renameOf, renamesHere, shownPlace, wayTo } from "/ui.js";
import { avatar, pictured } from "./avatar.js";
import { button, element, named } from "./element.js";
import { attend, createNaming, smallField } from "./field.js";
import { icon } from "./icon.js";
import { isNew } from "./keep.js";
import { ON_ITS_SIDE, phone } from "./phone.js";

const NARROW = matchMedia(`(max-width: 759.98px), ${ON_ITS_SIDE}`);

/**
 * @param {object} options
 * @param {HTMLElement} options.header
 * @param {HTMLElement} options.goal where the goal and the date of the channel go
 * @param {any} options.app
 * @param {any} options.navigation
 * @param {any} options.search what createSearch() gives
 * @param {HTMLElement[]} options.presses the ones of what is in the center
 * @param {{ side: (where: string, from: Element) => void, menu: (id: number | string, from: Element) => void, redraw: () => void }} options.on
 */
export function createHeader({ header, goal, app, navigation, search, presses, on }) {
  const { state } = app;
  const title = element("h1");
  const about = element("p");
  const sides = Object.entries({ left: "the left sidebar", right: "the right sidebar" }).map(([where, text]) => {
    const press = Object.assign(button("side", "icon-button side", icon(`panel-${where}`, { size: 17 })), { where });
    return { where, press, text };
  });
  const more = named(button("menu", "icon-button", icon("more", { size: 17 })), "What to do with it");
  more.classList.add("more");
  const naming = createNaming(on.redraw);
  const retyping = { ...naming, blur: (name) => name.trim() ? naming.finish(name) : naming.leave() };

  header.append(sides[0].press, title, about, ...presses, element("div", "joined", search.node, sides[1].press));
  /** Beside the name, or in a narrow page with the buttons at the end. */
  const putMore = () => (NARROW.matches ? search.node : title).after(more);
  NARROW.addEventListener("change", putMore);
  putMore();

  /** Each part of the name goes to its channel. The last one is the one on the screen, and a click on it writes its name in its place. */
  function names(name, renames, renaming) {
    const parts = name.split("/");
    return parts.flatMap((part, i) => {
      const path = parts.slice(0, i + 1).join("/");
      const said = shownPlace(app, path);
      const isPage = !path.startsWith("@") && said !== path;
      const text = isPage ? said : i ? part : said.replace(/^#/, "");
      const sign = i || isPage ? "" : name.startsWith("@") ? avatar(app, part) : pictured(app, pictureIn(app, path), element("span", "sign", name[0]));
      const slash = i ? [element("span", "slash", "/")] : [];
      const inside = [sign, element("span", "said", text)];
      if (i < parts.length - 1) {
        const { channel, view } = wayTo(app, path);
        return [...slash, channel || view ? Object.assign(button("up", "part up", ...inside), { title: said, channel, view }) : Object.assign(element("span", "part", ...inside), { title: said })];
      }
      if (renaming) return [...slash, element("span", "part last renaming", sign, retype(renaming))];
      return [...slash, Object.assign(renames ? button("rename", "part last", ...inside) : element("span", "part last", ...inside), { title: said })];
    });
  }

  /** The field of another name, as wide as what is written in it. */
  function retype(renaming) {
    const input = smallField(renaming, retyping);
    const box = element("span", "retype", input);
    box.dataset.text = input.value;
    input.addEventListener("input", () => { box.dataset.text = input.value; });
    return box;
  }

  /** What is the same stays, so a click on it is not lost when the field closes under it. */
  function redrawTitle(nodes) {
    const open = title.querySelector(".renaming");
    const at = nodes.findIndex((node) => node.matches(".renaming"));
    if (open && at >= 0) { // the open field is never moved nor replaced: what is typed would be lost, and its blur would save a half of it
      for (let more = at - [...title.children].indexOf(open); more; more -= Math.sign(more)) if (more > 0) title.prepend(element("span")); else title.firstChild.remove();
      nodes[at] = open;
    }
    nodes.forEach((node, i) => {
      const old = title.children[i];
      if (!old) title.append(node);
      else if (!old.isEqualNode(node) || old.channel !== node.channel || old.view !== node.view || old.act !== node.act) old.replaceWith(node);
    });
    while (title.children.length > nodes.length) title.lastChild.remove();
  }

  header.addEventListener("click", ({ target }) => {
    const pressed = target.closest("button");
    if (pressed?.act === "side") on.side(pressed.where, pressed);
    else if (pressed?.act === "up") {
      if (pressed.view) navigation.openView(pressed.view);
      else navigation.open(pressed.channel);
    }
    else if (pressed?.act === "rename") rename(state.channel);
    else if (pressed?.act === "menu") on.menu(pressed.of, pressed);
  });

  const rename = (id) => naming.ask(renameOf(app, id, navigation.edit));

  goal.addEventListener("click", ({ target }) => {
    const { channel } = target.closest("button") ?? {};
    if (channel) navigation.open(channel);
  });

  return {
    rename,
    /**
     * @param {{ left: boolean, right: boolean }} visible which sidebars are on the screen
     * @param {{ title: string, path: string }} [page] what is over the conversation
     * @param {{ left?: boolean, right?: boolean }} [empty] the ones without any part
     */
    update(visible, page, empty = {}) {
      const channel = page ? undefined : app.places().find(({ id }) => id === state.channel);
      const name = page?.title ?? app.placeName(state.channel);
      const said = page?.title ?? shownPlace(app, name);
      const { description, deadline } = channel ?? {};

      if (naming.small() && naming.small().id !== state.channel) naming.leave();
      const renaming = naming.small();
      search.hint();
      const isStart = !page && state.channel === null;
      const isPart = phone.matches && navigation.parts.all().some(({ id }) => id === page?.path); // with a mouse its title in the sidebar is as near
      more.hidden = !channel && !isPart && !isStart;
      more.of = isPart ? `part ${page.path}` : state.channel;
      const calls = phone.matches && isStart ? {} : navigation.calls(); // the start of a phone has all of it
      for (const { where, press, text } of sides) {
        const hint = empty[where] ? `The ${where} sidebar is empty` : `${visible[where] ? "Hide" : "Show"} ${text}`;
        if (empty[where]) press.setAttribute("aria-haspopup", "menu");
        else press.removeAttribute("aria-haspopup");
        const called = Boolean(!visible[where] && calls[where]);
        if (isNew(press, "icon", called)) press.replaceChildren(icon(`panel-${where}${called ? "-calls" : ""}`, { size: 17 }));
        press.classList.toggle("called", called);
        press.ariaDescription = called ? "Something there is for you" : null;
        press.ariaExpanded = String(visible[where]);
        press.ariaLabel = hint;
      }
      const renames = Boolean(channel) && app.can("member") && renamesHere(channel.name, app.views());
      if (isNew(title, "name", [name, said, page !== undefined, Boolean(renaming), renames, pictureIn(app, name?.split("/")[0])])) {
        redrawTitle(page ? [element("span", "part last", name)] : name ? names(name, renames, renaming) : [element("span", "nowhere", "guri")]);
        const input = renaming && title.querySelector("input");
        if (input && input !== document.activeElement) attend(input);
      }
      about.textContent = about.title = renaming ? "" : description ?? "";
      const { goal: wanted, asked } = channel ? headOf(app, state.channel) : {};
      const wants = [wanted, channelText({ deadline })].filter(Boolean).join(" · ");
      goal.hidden = !wants && !asked;
      if (!goal.hidden && isNew(goal, "goal", [wants, asked])) goal.replaceChildren(
        ...(wants ? [Object.assign(element("span", "", wants), { title: wants })] : []),
        ...(asked ? [Object.assign(button("up", "up", asked.title), { channel: asked.id })] : []),
      );
      document.title = [said, app.name ?? "guri"].filter(Boolean).join(" · ");
    },
  };
}
