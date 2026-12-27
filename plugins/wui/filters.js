/** The filters of a board: a button over it, and a panel beside its columns, or in a sheet where there is no room. What there is to choose is in createCenter(). */
import { avatar } from "./avatar.js";
import { button, element } from "./element.js";
import { icon } from "./icon.js";
import { isNew, keep } from "./keep.js";
import { glide, rest, slide } from "./motion.js";
import { ON_ITS_SIDE, phone } from "./phone.js";
import "./sdk.js";

const NARROW = matchMedia(`(max-width: 759.98px), ${ON_ITS_SIDE}`);
const WEEK = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

function calendarNode() {
  const turn = (by, name, text) => Object.assign(button("turn", "icon-button", icon(name, { size: 15 })), { by, ariaLabel: text });
  return element("div", "calendar", element("div", "month", Object.assign(element("b"), { ariaLive: "polite" }), turn(-1, "chevron-left", "The month before"), turn(1, "chevron-right", "The next month")), element("div", "days"));
}

function drawCalendar(node, calendar) {
  if (!isNew(node, "calendar", calendar)) return;
  const [{ firstChild: title }, days] = node.children;
  title.textContent = calendar.title;
  days.replaceChildren(...WEEK.map((day) => Object.assign(element("span", "", day[0]), { title: day, ariaHidden: "true" })), ...calendar.weeks.flat().map(({ day, n, out, today, edge, inside }) => {
    const one = Object.assign(button("day", "date", String(n)), { day, ariaLabel: new Date(`${day}T12:00`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" }), ariaPressed: String(edge) });
    if (today) one.ariaCurrent = "date";
    for (const [name, is] of Object.entries({ out, limit: edge, within: inside, at: day === calendar.at })) one.classList.toggle(name, is);
    return one;
  }));
}

function drawRow(node, { id, title, text = "", agent, count, checked, calendar }, many, app) {
  const [choice] = node.children;
  choice.stop = id;
  choice.ariaChecked = String(checked);
  if (isNew(choice, "words", [title, text, count, agent && app.colorOf(agent)])) choice.replaceChildren(
    element("span", "tick", ...(many ? [icon("check", { size: 12 })] : [])), ...(agent ? [avatar(app, agent)] : []),
    element("span", "name", title, ...(text ? [element("small", "", text)] : [])), ...(count === undefined ? [] : [element("span", "count", String(count))]));
  if (!calendar) return node.children[1]?.remove();
  if (!node.children[1]) node.append(calendarNode());
  drawCalendar(node.children[1], calendar);
}

/**
 * @param {object} options
 * @param {HTMLElement} options.board what scrolls with the columns
 * @param {any} options.app
 * @param {any} options.center what createCenter() has
 * @param {{ byKeys: () => boolean, redraw: () => void }} options.on
 */
export function createFilters({ board, app, center, on }) {
  const conversation = board.parentElement;
  const badge = element("span", "badge");
  const press = Object.assign(button("run", "stop filter-button", icon("filter", { size: 16 }), element("span", "", "Filters"), badge), { stop: "filters" });
  const seen = Object.assign(element("span", "seen"), { role: "status" });
  const clear = Object.assign(button("run", "stop link", "Clear"), { stop: "clear", ariaLabel: "Clear the filters" });
  const bar = element("div", "filter-bar", seen, clear, press);
  const panel = Object.assign(element("aside", "filters"), { id: "filters", ariaLabel: "Filters" });
  const content = element("ui-drawer-content", "drawer sheet");
  const drawer = element("ui-drawer", "", element("ui-drawer-backdrop", "backdrop"), content);
  const handle = element("div", "handle");
  let view; // the filters that are drawn
  let was; // the board that was there and whether its panel was open

  press.setAttribute("aria-controls", panel.id);
  drawer.setAttribute("side", "bottom");
  content.setAttribute("keep-mounted", "");
  content.setAttribute("initial-focus", "none");
  content.setAttribute("final-focus", "none");
  content.ariaLabel = "Filters";
  drawer.addEventListener("openchange", ({ detail }) => {
    if (detail.value || detail.reason === "imperative") return;
    center.filter(false);
  });
  content.append(handle);
  document.body.append(drawer);

  function put() {
    rest(panel);
    panel.classList.remove("leaving");
    if (NARROW.matches) content.append(panel);
    else {
      drawer.api.close();
      board.before(panel);
    }
  }
  put();
  NARROW.addEventListener("change", () => {
    was = undefined;
    put();
    on.redraw();
  });

  function attend({ target }) {
    const pressed = target.closest("button");
    if (!pressed) return;
    const calendar = view.groups.flatMap(({ rows }) => rows).find((row) => row.calendar)?.calendar;
    center.forget();
    if (pressed.act === "run") center.run(pressed.stop);
    else if (pressed.act === "day") calendar.pick(pressed.day);
    else if (pressed.act === "turn") calendar.turn(pressed.by);
    on.redraw();
  }
  bar.addEventListener("click", attend);
  panel.addEventListener("click", attend);

  /** Beside the columns, which go to their new place at once and slide there with it, from where they are seen if they were still moving. */
  function show(is, moves) {
    const go = moves ? glide(new Map([[board, board]]), 200) : undefined;
    conversation.classList.toggle("filtering", is);
    panel.inert = !is;
    if (go) {
      panel.hidden = false;
      slide(panel, "left", is, () => { panel.hidden = !is; });
      go(new Map([[board, board]]));
    } else {
      rest(panel);
      rest(board);
      panel.hidden = !is;
    }
  }

  function drawPanel(chosen) {
    const isPicking = view.groups.some(({ rows }) => rows.some(({ calendar }) => calendar));
    const go = isNew(panel, "calendar", isPicking) && panel.kept ? glide(panel.kept, 180) : undefined;
    keep(panel, view.groups, {
      key: ({ name }) => name,
      make: ({ title, many }) => Object.assign(element("section", "", ...(title ? [element("h2", "", title)] : []), element("div", "rows")), { role: many ? "group" : "radiogroup", ariaLabel: title }),
      update: (section, { rows, many }) => keep(section.lastChild, rows, {
        key: ({ id }) => id,
        make: () => element("div", "", Object.assign(button("run", "stop choice"), { role: many ? "checkbox" : "radio" })),
        update: (node, row) => drawRow(node, row, many, app),
      }),
    });
    if (isPicking && go) panel.querySelector(".calendar").parentElement.scrollIntoView({ block: "nearest" });
    go?.(panel.kept);
    for (const one of panel.querySelectorAll(".choice")) one.classList.toggle("chosen", one.stop === chosen);
    if (isNew(panel, "chosen", chosen) && on.byKeys()) panel.querySelector(".chosen")?.scrollIntoView({ block: "nearest" });
  }

  return {
    bar,
    /** @param {any} shown what is in the center, or nothing */
    update(shown) {
      const { path, filters } = shown ?? {};
      const is = Boolean(filters?.open);
      bar.hidden = !filters;
      if (filters) {
        const chosen = center.chosen();
        view = filters;
        badge.hidden = clear.hidden = seen.hidden = !filters.on;
        if (filters.on) {
          badge.textContent = filters.on;
          seen.textContent = `${filters.seen} of ${filters.all}`;
        }
        press.ariaExpanded = String(is);
        press.ariaLabel = filters.on ? `Filters, ${filters.on} on` : "Filters";
        for (const one of [press, clear]) one.classList.toggle("chosen", one.stop === chosen);
        if (is) drawPanel(chosen);
      }
      if (NARROW.matches) {
        conversation.classList.remove("filtering");
        rest(board);
        panel.hidden = panel.inert = false;
        if (is !== drawer.api.isOpen()) {
          drawer.physics = on.byKeys() ? { response: 0.001 } : undefined;
          drawer.setAttribute("modal", on.byKeys() ? "false" : "trap-focus");
          if (is) drawer.api.open();
          else drawer.api.close();
        }
      } else if (is !== was?.is || path !== was?.path) show(is, Boolean(was?.path && path === was.path));
      was = { path: filters && path, is };
    },
  };
}
