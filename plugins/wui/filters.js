/** The filters of a board: a button over it, and a panel beside its columns, or in a sheet where there is no room. What there is to choose is in createCenter(). */
import { WEEK } from "/ui.js";
import { avatar } from "./avatar.js";
import { NARROW, createColumn } from "./column.js";
import { button, element } from "./element.js";
import { icon } from "./icon.js";
import { isNew, keep } from "./keep.js";
import { glide } from "./motion.js";
import { createSheet } from "./sheet.js";

function calendarNode() {
  const turn = (by, name, text) => Object.assign(button("turn", "icon-button", icon(name, { size: 15 })), { by, ariaLabel: text });
  return element("div", "calendar", element("div", "month", Object.assign(element("b"), { ariaLive: "polite" }), turn(-1, "chevron-left", "The month before"), turn(1, "chevron-right", "The next month")), element("div", "days"));
}

function drawCalendar(node, calendar) {
  if (!isNew(node, "calendar", calendar)) return;
  const [{ firstChild: title }, days] = node.children;
  title.textContent = calendar.title;
  keep(days, [...WEEK, ...calendar.weeks.flat()], {
    key: (one) => one.day ?? one,
    make: (one) => one.day ? Object.assign(button("day", "date", String(one.n)), { day: one.day }) : Object.assign(element("span", "", one[0]), { title: one, ariaHidden: "true" }),
    update(node, { day, label, out, today, edge, inside }) {
      if (!day) return;
      Object.assign(node, { ariaLabel: label, ariaPressed: String(edge), ariaCurrent: today ? "date" : null });
      for (const [name, is] of Object.entries({ out, limit: edge, within: inside, at: day === calendar.at })) node.classList.toggle(name, is);
    },
  });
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
  const panel = Object.assign(element("div", "filters"), { id: "filters" });
  const column = createColumn({ conversation, name: "Filters" });
  const sheet = createSheet("Filters", { byKeys: on.byKeys, leave: () => center.filter(false) });
  let view; // the filters that are drawn
  let was; // the board that was there

  press.setAttribute("aria-controls", panel.id);

  function put() {
    if (NARROW.matches) {
      column.show();
      sheet.content.append(panel);
    } else {
      sheet.show(false);
      column.node.append(panel);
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
    center.forget();
    if (pressed.act === "run") center.run(pressed.stop);
    else if (pressed.act === "day") view.calendar.pick(pressed.day);
    else if (pressed.act === "turn") view.calendar.turn(pressed.by);
    on.redraw();
  }
  bar.addEventListener("click", attend);
  panel.addEventListener("click", attend);

  function drawPanel(chosen) {
    const isPicking = Boolean(view.calendar);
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
      if (NARROW.matches) sheet.show(is);
      else column.show(is ? "beside" : undefined, Boolean(was) && path === was);
      was = filters && path;
    },
  };
}
