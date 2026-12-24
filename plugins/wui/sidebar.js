/** A sidebar: its tabs, and what the one on the screen shows, with what each row has inside below it. It only draws what createNavigation() says, and tells it what the mouse does. */
import { avatar } from "./avatar.js";
import { button, element } from "./element.js";
import { attend, smallField } from "./field.js";
import { icon } from "./icon.js";
import { isNew, keep } from "./keep.js";
import { withHint } from "./tooltip.js";
import { ROUTINES, clock, isRoutine, readRoutine } from "./routine.js";
import { workMark } from "./work.js";
import "./sdk.js";

const CHANNELS = "channels"; // the value of the first tab, which has no path
const DRAGGED = 4; // pixels, before it is not a click
const SETTLES_MS = 1_000; // for the gateway to say what a click did

const keyOf = ({ naming, id }) => naming ?? id;

/** What a row can say, or not yet: how many messages this person did not see, and whether only some people are in. */
const unseenOf = (row) => row.unseen ?? 0;
const isPrivate = (row) => Boolean(row.private);

/** What goes before the name: the icon of a channel, who a private conversation is with, or that somebody works there. One inside another has less room. */
function leadOf(row, works, app) {
  const { view, name, more, depth, header } = row;
  if (isRoutine({ view, id: row.id, header })) return clock();
  if (view) return view === ROUTINES ? icon("hash", { size: 15 }) : more || depth ? "" : element("span", "dot");
  if (name.startsWith("@") && !depth) return element("span", works ? "live" : "", avatar(name, app.colorOf(name.slice(1)), "row-size"));
  if (works) return workMark();
  return depth ? "" : icon(isPrivate(row) ? "lock" : "hash", { size: 15 });
}

function headerNode() {
  const title = element("span", "name");
  const open = button("open", "open", icon("chevron-down", { size: 13 }), title, element("small", "total"));
  return element("div", "row status", open, withHint(button("menu", "act menu-of", icon("more", { size: 15 })), "What to do with it", "⌃O"), withHint(button("add", "act", icon("plus", { size: 15 })), "New channel here"));
}

function updateHeader(node, { title, folded, count, view, busy, page }) {
  const [open] = node.children;
  open.querySelector(".name").textContent = title;
  open.querySelector(".total").textContent = folded ? count : "";
  open.setAttribute("aria-expanded", String(!folded));
  open.disabled = Boolean(page);
  node.classList.toggle("folded", Boolean(folded));
  node.classList.toggle("plain", Boolean(page));
  node.querySelector(".menu-of").parentNode.hidden = Boolean(page);
  node.lastChild.hidden = Boolean(view || busy || node.right);
}

function channelNode() {
  return element("div", "row channel", button("open", "open", element("span", "lead"), element("span", "name"), element("small", "about")), element("b", "count"), element("span", "acts"));
}

function updateChannel(node, row, { app, works, about, unseen }) {
  const { title, actions = [], view, more, depth = 0, unfolded } = row;
  const [open, count, acts] = node.children;
  const routine = isRoutine(row) ? readRoutine(row) : undefined;
  const text = about ?? (routine ? routine.often : row.text) ?? "";
  const name = routine?.asks ?? (view || depth ? title : title.replace(/^[@#]/, "")); // the icon says it

  if (isNew(node, "lead", [row.name, isPrivate(row), more, depth, works, app.colorOf(row.name.slice(1))])) open.children[0].replaceChildren(leadOf(row, works, app));
  open.children[1].textContent = name;
  open.children[2].textContent = text;
  open.title = [name, text].filter(Boolean).join(" · ");
  node.style.setProperty("--depth", depth);
  node.classList.toggle("nested", depth > 0);
  count.hidden = !unseen;
  count.textContent = unseen > 99 ? "99+" : unseen || "";
  count.ariaLabel = `${unseen} new`;
  node.classList.toggle("unseen", unseen > 0);
  if (isNew(node, "acts", [routine ? [] : actions, view, more])) acts.replaceChildren(
    ...(routine ? [] : actions.slice(1)).map((action, at) => withHint(Object.assign(button("action", "act extra", action.key), { action: at + 1 }), action.title, action.key)),
    withHint(button("menu", "act extra", icon("more", { size: 15 })), "What to do with it", "⌃O"),
    ...(more ? [withHint(button("unfold", "act", icon("chevron-right", { size: 15 })), "What is inside", "→")] : []),
  );
  acts.querySelector(".act:not(.extra)")?.setAttribute("aria-expanded", String(Boolean(unfolded)));
}

/**
 * @param {object} options
 * @param {"left" | "right"} options.where
 * @param {HTMLElement} options.tabs
 * @param {HTMLElement} options.list
 * @param {any} options.app
 * @param {any} options.navigation
 * @param {any} options.work what createWork() gives
 * @param {{ menu: (row: any, place: any, from: Element) => void, add: (name: string, status: string | undefined, above: any) => Promise<boolean>, status: (name: string, id: number) => Promise<boolean>, routine: (id: number) => void, leave: () => void, taken: () => void, redraw: () => void }} options.on `routine` opens the page of one, and `leave` goes back from it
 */
export function createSidebar({ where, tabs, list, app, navigation, work, on }) {
  const note = element("p", "note");
  const rows = element("div", "rows");
  let shown; // what navigation.sidebar() said last
  let adding; // the field that only the page has: for a channel with a `status` or `inside` another one, or for a status, `for` a channel
  let attended; // the field that already has the keys
  let held; // the row that is dragged
  let dropped = false;
  let order = []; // of the rows, by their key
  let over = false; // whether the mouse is on them
  let settles = 0; // until when a change is of what the person did

  list.append(note, rows);

  // ─── What it draws ────────────────────────────────────────────────────────────────────────────────

  function drawTabs({ tabs: all }) {
    if (isNew(tabs, "tabs", all.map(({ path, title }) => [path, title]))) {
      const bar = element("ui-tabs-list", "bar", ...all.map(({ path = CHANNELS, title }) => {
        const tab = element("ui-tabs-tab", "", withHint(element("button", "tab", title), title));
        tab.setAttribute("value", path);
        return tab;
      }));
      const root = element("ui-tabs", "", bar);
      bar.setAttribute("aria-label", where === "left" ? "Views" : "More views");
      root.addEventListener("valuechange", ({ detail }) => {
        on.taken();
        navigation.choose(where, detail.value === CHANNELS ? undefined : detail.value);
      });
      tabs.replaceChildren(...(all.length ? [root] : []));
    }
    if (!all.length) return;
    const current = all.find((tab) => tab.current);
    tabs.firstChild.value = current.path ?? CHANNELS;
    for (const [i, tab] of [...tabs.querySelectorAll(".tab")].entries()) {
      tab.classList.toggle("current", all[i] === current);
      tab.classList.toggle("chosen", all[i] === current && shown.onBar);
      tab.classList.toggle("held", all[i] === current && shown.onBar && shown.held);
    }
  }

  /** The ones without a status are under a title too, so there is a place to create the first one. */
  function withTitles({ path, rows: known }) {
    if (path || where === "right") return known;
    const at = known.findIndex(({ header, status, naming }) => !header && !naming && !status);
    const end = known.findIndex(({ header, pinned }) => header && !pinned);
    const place = at >= 0 ? at : end >= 0 ? end : known.length;
    return known.toSpliced(place, 0, { id: "page/channels", title: "Channels", header: true, page: true });
  }

  function itemsOf(list) {
    const items = withTitles(list);
    if (!adding) return items;
    const over = adding.inside ?? adding.for;
    const at = items.findIndex(({ id, header, name, page }) => over ? id === over.id : header && (adding.status === undefined ? page : name === adding.status));
    if (at < 0) return items;
    const next = items.findIndex(({ depth = 0 }, i) => i > at && depth <= (over?.depth ?? 0));
    const end = !over ? at + 1 : next < 0 ? items.length : next;
    return items.toSpliced(end, 0, { id: "page/adding", page: true, naming: adding, depth: adding.inside ? (over.depth ?? 0) + 1 : 0 });
  }

  /** Whether somebody works in a row, for the one of an agent where, and what is new. What is inside counts while it is not seen. */
  function newsOf(row) {
    const { view, id, name, depth, more, unfolded } = row;
    if (view) return { unseen: 0 };
    const hidden = more && !unfolded ? app.places().filter((place) => place.name.startsWith(`${name}/`)) : [];
    const about = !depth && name.startsWith("@") ? work.of(name.slice(1))?.text : undefined;
    return { works: Boolean(about ?? app.work(id) ?? hidden.find((place) => app.work(place.id))), about, unseen: [row, ...hidden].reduce((sum, one) => sum + unseenOf(one), 0) };
  }

  /**
   * A channel changes its group when somebody works in it, and it would go from under the mouse. So while the mouse is over the rows
   * they stay where they were, unless there are others or the person did something.
   */
  function inPlace(items) {
    const keys = items.map(keyOf);
    const isRow = (key) => typeof key === "number";
    const same = order.filter(isRow).sort().join() === keys.filter(isRow).sort().join();
    if (!same || !over || Date.now() < settles || document.documentElement.dataset.by === "keys") {
      order = keys;
      return items;
    }
    return order.map((key) => items[keys.indexOf(key)] ?? rows.kept.get(key).row);
  }

  /**
   * @param {boolean} visible
   * @param {number} [opened] the routine whose page is on the screen
   */
  function update(visible, opened) {
    shown = navigation.sidebar(where, visible);
    if (held) return;
    drawTabs(shown);
    note.hidden = !shown.note;
    note.textContent = shown.note;
    note.classList.toggle("failed", shown.failed);
    keep(rows, inPlace(itemsOf(shown)), {
      key: keyOf,
      make(row) {
        if (row.naming) return element("div", "row naming", smallField(row.naming, row.naming === adding ? fieldOfPage : navigation));
        return Object.assign(row.header ? headerNode() : channelNode(), { right: where === "right" });
      },
      update(node, row) {
        const at = shown.rows.indexOf(row);
        node.row = row;
        node.style.setProperty("--depth", row.depth ?? 0);
        if (row.naming) return;
        const isOpen = isRoutine(row) ? row.id === opened : row.view === ROUTINES ? row.id === `#${app.state.channel}` && opened === undefined : at >= 0 && at === shown.current && opened === undefined;
        node.classList.toggle("current", isOpen);
        node.classList.toggle("chosen", at >= 0 && at === shown.chosen);
        node.classList.toggle("held", at >= 0 && at === shown.chosen && shown.held);
        node.firstChild.ariaCurrent = isOpen ? "page" : null;
        if (row.header) updateHeader(node, row);
        else {
          const news = newsOf(row);
          updateChannel(node, row, { app, ...news });
          if (!over || isRoutine(row)) node.classList.toggle("two", Boolean(news.about) || isRoutine(row)); // it is higher, so the ones below move
        }
      },
    });

    const field = rows.querySelector(".small");
    if (field && field !== attended) attend(field);
    attended = field;
    if (isNew(rows, "chosen", shown.focused && shown.rows[shown.chosen]?.id)) rows.querySelector(".chosen, .naming")?.scrollIntoView({ block: "nearest" });
  }

  // ─── What the mouse does ──────────────────────────────────────────────────────────────────────────

  const fieldOfPage = {
    small: () => adding,
    type: () => {},
    async finish(name) {
      const mine = adding;
      if (!name.trim() || mine.sent) return;
      mine.sent = true;
      const done = await (mine.for ? on.status(name.trim(), mine.for.id) : on.add(name.trim(), mine.status, mine.inside));
      mine.sent = false;
      if (done && adding === mine) adding = undefined;
      on.redraw();
    },
    leave() {
      adding = undefined;
      on.redraw();
    },
  };

  function open({ row }) {
    if (isRoutine(row)) return on.routine(row.id);
    if (!row.header) on.leave();
    navigation.click(where, row.id);
  }

  const click = {
    open,
    menu: ({ row }, target) => on.menu(row, target, target),
    unfold: ({ row }) => navigation.unfold(where, row.id),
    action: ({ row }, { action }) => navigation.click(where, row.id, { action }),
    add({ row }) {
      adding = { status: row.page ? undefined : row.name, start: "", hint: "new channel" };
      if (row.folded) navigation.click(where, row.id);
      on.redraw();
    },
  };

  list.addEventListener("click", ({ target }) => {
    const pressed = target.closest("button");
    if (dropped || !click[pressed?.act]) return;
    on.taken();
    click[pressed.act](pressed.closest(".row") ?? {}, pressed);
  });

  list.addEventListener("contextmenu", (event) => {
    const { row } = event.target.closest(".row") ?? {};
    if (!row || row.page || row.naming) return;
    event.preventDefault();
    held = undefined;
    on.menu(row, { x: event.clientX, y: event.clientY, width: 0, height: 0 }, event.target);
  });

  /** The rows that have a place, without the ones that only the page has. */
  const placed = () => [...rows.children].filter(({ row }) => !row.page);

  addEventListener("pointerup", () => { settles = Date.now() + SETTLES_MS; }, { capture: true });
  rows.addEventListener("pointerenter", ({ pointerType }) => { over = pointerType === "mouse"; });
  rows.addEventListener("pointerleave", () => {
    over = false;
    on.redraw();
  });

  rows.addEventListener("pointerdown", ({ button: pressed, pointerType, target, clientY, pointerId }) => {
    const node = target.closest(".row");
    dropped = false;
    if (pressed || pointerType === "touch" || !node || node.row.view || node.row.page || node.row.naming) return; // a finger moves the list
    held = { node, y: clientY, pointerId };
  });
  rows.addEventListener("pointermove", ({ clientY }) => {
    if (!held || (held.index === undefined && Math.abs(clientY - held.y) < DRAGGED)) return;
    if (held.index === undefined) rows.setPointerCapture(held.pointerId); // not before, because then the click would not be of the button
    const all = placed();
    const below = all.findIndex((one) => one !== held.node && one.getBoundingClientRect().top + one.offsetHeight / 2 > clientY);
    held.index = below < 0 ? all.length : below;
    held.node.classList.add("dragged");
    held.node.style.transform = `translateY(${clientY - held.y}px)`;
    for (const [i, one] of all.entries()) {
      one.classList.toggle("before", i === held.index);
      one.classList.toggle("after", i === all.length - 1 && held.index === all.length);
    }
  });

  function letGo() {
    const { node, index } = held ?? {};
    const next = placed()[index]?.row;
    held = undefined;
    if (index === undefined) return undefined;
    node.classList.remove("dragged");
    node.style.transform = "";
    for (const one of placed()) one.classList.remove("before", "after");
    return { row: node.row, index: next ? shown.rows.indexOf(next) : shown.rows.length };
  }
  rows.addEventListener("pointerup", () => {
    const { row, index } = letGo() ?? {};
    dropped = row !== undefined;
    if (dropped) navigation.click(where, row.id, { index });
    on.redraw();
  });
  rows.addEventListener("pointercancel", () => {
    letGo();
    on.redraw();
  });

  return {
    update,
    /** The row that the keys chose, with its node. */
    chosen: () => rows.querySelector(".chosen"),
    focused: () => Boolean(shown?.focused),
    /** Opens the field for a channel inside this row. */
    addInside(row) {
      if (row.more && !row.unfolded) navigation.unfold(where, row.id);
      adding = { inside: row, start: "", hint: where === "left" ? "new subchannel" : "new conversation" };
      on.redraw();
    },
    /** Opens the field for a new status, which the channel of this row gets. */
    addStatus(row) {
      adding = { for: row, start: "", hint: "new status" };
      on.redraw();
    },
  };
}
