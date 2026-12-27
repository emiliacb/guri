/** A sidebar: its tabs, and what the one on the screen shows, with what each row has inside below it. It only draws what createNavigation() says, and tells it what the mouse does. */
import { HOLD_MS, canPin } from "/ui.js";
import { createAgents } from "./agents.js";
import { avatar } from "./avatar.js";
import { button, element } from "./element.js";
import { attend, createNaming, smallField } from "./field.js";
import { createFoot } from "./foot.js";
import { icon } from "./icon.js";
import { jobNode, partNode, talkNode, updateJob, updateTalk, withParts } from "./jobs.js";
import { isNew, keep } from "./keep.js";
import { glide, rest } from "./motion.js";
import { phone } from "./phone.js";
import { withHint } from "./tooltip.js";
import "./sdk.js";

const CHANNELS = "channels"; // the value of the first tab, which has no path
const DRAGGED = 4; // pixels, before it is not a click

/** What is below a row that folds it. */
const isFolded = ({ part }, _, rows) => rows.some((row) => row.header && row.part === part);

const keyOf = ({ naming, id }) => naming ?? id;

/** What goes before the name: the icon of a channel, or who a private conversation is with. One inside another has none. */
function leadOf(row, app) {
  const { view, name, more, depth } = row;
  if (view) return more || depth ? "" : element("span", "dot");
  if (depth) return "";
  return name.startsWith("@") ? avatar(app, name) : icon(row.private ? "lock" : "hash", { size: 15 });
}

/** What gives all the list to a channel that has more inside than what is seen. */
const allNode = () => element("div", "row channel nested all", button("open", "open", element("span", "name"), element("small", "total")));

/** The channel that has all the list, over it. */
function rootNode() {
  const back = button("unfold", "act back", icon("chevron-left", { size: 16 }), newsDot());
  return element("div", "row root", withHint(back, "Back", "←"), button("open", "open", element("span", "name")), element("span", "acts",
    withHint(button("find", "act", icon("search", { size: 15 })), "Search inside"), withHint(button("create", "act", icon("plus", { size: 15 })), "New subchannel"), withHint(button("menu", "act", icon("more", { size: 15 })), "What to do with it", "⌃O")));
}

function updateRoot(node, { title, alert, unseen }) {
  const open = node.querySelector(".open");
  node.querySelector(".news").hidden = !alert;
  open.firstChild.textContent = open.title = title;
  node.classList.toggle("unseen", unseen > 0);
}

/** The title of a group of a view. */
function headerNode() {
  const open = button("open", "open", icon("chevron-down", { size: 13 }), element("span", "name"), element("small", "total"));
  return element("div", "row status", open);
}

function updateHeader(node, { title, folded, count, bottom }) {
  const [open] = node.children;
  open.querySelector(".name").textContent = title;
  open.querySelector(".total").textContent = folded ? count : "";
  open.setAttribute("aria-expanded", String(!folded));
  node.classList.toggle("folded", Boolean(folded));
  node.classList.toggle("nested", Boolean(bottom));
}

/** A view that opens in the center. */
const linkNode = ({ icon: name, title }) => element("div", "view-link", button("open", "open", element("span", "lead", icon(name, { size: 16 })), element("span", "name", title)), newsDot());

/** The button that makes a page, on the link that has the pages below. */
const addNode = () => withHint(button("adds", "act", icon("plus", { size: 15 })), "New page");

/** Gives the link its button, or takes it away. */
function updateAdd(node, adds) {
  const add = node.querySelector("ui-tooltip-trigger");
  if (!adds) add?.remove();
  else if (!add) node.append(addNode());
}

/** What is above the channels, and above the private conversations. */
function sectionNode({ section, title, hint, start }, on) {
  const write = button("seek", "act", icon("plus", { size: 15 }));
  write.addEventListener("click", () => on.seek(write, start));
  return Object.assign(element("div", "row plain", element("h2", "", title), withHint(write, hint)), { section });
}
const SECTIONS = [
  { id: "page/channels", page: true, section: "channels", title: "Channels", hint: "Go to or create a channel", start: "#" },
  { id: "page/direct", page: true, section: "direct", title: "Direct messages", hint: "Write to somebody", start: "@" },
];

/** The only mark of the sidebars: there is something new here for the person. */
export const newsDot = () => Object.assign(element("span", "news"), { role: "img", ariaLabel: "Something new" });

function channelNode() {
  return element("div", "row channel", button("open", "open", element("span", "lead"), element("span", "name"), element("small", "about")), Object.assign(element("span", "pin", icon("pin", { size: 12 })), { role: "img", ariaLabel: "Pinned" }), element("span", "acts"), newsDot());
}

function updateChannel(node, row, app) {
  const { title, actions = [], view, more, depth = 0, unfolded, name: place } = row;
  const [open, , acts, dot] = node.children;
  const hasNews = Boolean(row.unseen > 0 || (row.news && !unfolded));
  const text = row.text ?? "";
  const name = view || depth ? title : title.replace(/^[@#]/, ""); // the icon says it

  if (isNew(node, "lead", [place, row.private, more, depth, app.colorOf(place?.slice(1))])) open.children[0].replaceChildren(leadOf(row, app));
  open.children[1].textContent = name;
  open.children[2].textContent = text;
  open.title = [name, text].filter(Boolean).join(" · ");
  node.style.setProperty("--depth", depth);
  node.classList.toggle("nested", depth > 0);
  node.classList.toggle("pinned", Boolean(row.pinned));
  node.classList.toggle("unseen", hasNews);
  dot.hidden = !hasNews;
  if (isNew(node, "acts", [actions, view, more, row.empty, phone.matches])) acts.replaceChildren(
    ...(phone.matches ? [] : actions.slice(1)).map((action, at) => withHint(Object.assign(button("action", "act extra", action.key), { action: at + 1 }), action.title, action.key)),
    ...(row.empty ? [] : [withHint(button("menu", "act extra", icon("more", { size: 15 })), "What to do with it", "⌃O")]),
    ...(more ? [withHint(button("unfold", "act turn", icon("chevron-right", { size: 15 })), "What is inside", "→")] : []),
  );
  acts.querySelector(".turn")?.setAttribute("aria-expanded", String(Boolean(unfolded)));
}

/**
 * @param {object} options
 * @param {"left" | "right"} options.where
 * @param {HTMLElement} options.tabs
 * @param {HTMLElement} options.list
 * @param {any} options.app
 * @param {any} options.navigation
 * @param {{ menu: (row: any, place: any, from: Element) => void, add: (name: string, above: any) => Promise<boolean>, close: () => void, taken: () => void, focus: () => void, seek: (from: Element, start: string) => void, redraw: () => void }} options.on
 */
export function createSidebar({ where, tabs, list, app, navigation, on }) {
  const note = element("p", "note");
  const rows = element("div", "rows");
  const links = element("div", "links");
  const talk = element("div", "chat-over"); // over the list, which moves
  const archive = element("div", "archive");
  const nav = list.parentNode;
  const over = element("div", "over"); // the channel that has all the list
  const block = element("div", "block");
  const end = element("div", "end");
  const tops = new Map(); // how far the list of each channel was
  const agents = where === "right" ? createAgents(app, (agent) => { on.taken(); navigation.choose(where, agent); on.redraw(); }) : undefined;
  const foot = agents ? undefined : createFoot({ nav, go: openView });
  let shown; // what navigation.sidebar() said last
  const adding = createNaming(on.redraw); // a channel `inside` another one
  let attended; // the field that already has the keys
  let naming; // the one of a page
  let held; // the row that is dragged
  let dropped = false;

  list.append(note, rows);
  tabs.before(links);
  if (agents) tabs.append(agents.node);
  if (agents) list.before(talk);
  if (agents) list.after(archive);
  else {
    list.append(end);
    list.replaceWith(block);
    block.append(over, list, archive);
    nav.addEventListener("scroll", more, { capture: true, passive: true }); // on a phone all of it scrolls, and not only the list
    addEventListener("resize", more);
  }

  function more() {
    if (!shown?.isShort || !end.checkVisibility() || end.getBoundingClientRect().top > innerHeight) return;
    navigation.grow();
    on.redraw();
  }

  // ─── What it draws ────────────────────────────────────────────────────────────────────────────────

  function drawTabs({ tabs: all }) {
    if (agents) return agents.update(all, shown.onBar);
    if (isNew(tabs, "tabs", all.map(({ path, title }) => [path, title]))) {
      const bar = element("ui-tabs-list", "bar", ...all.map(({ path = CHANNELS, title }) => {
        const tab = element("ui-tabs-tab", "", Object.assign(element("button", "tab", title), { title }));
        tab.setAttribute("value", path);
        return tab;
      }));
      const root = element("ui-tabs", "", bar);
      bar.setAttribute("data-drawer-no-drag", ""); // who drags it moves the tabs, and not the drawer
      bar.setAttribute("aria-label", where === "left" ? "Views" : "More views");
      root.addEventListener("valuechange", ({ detail }) => {
        on.taken();
        navigation.choose(where, detail.value === CHANNELS ? undefined : detail.value);
      });
      root.addEventListener("click", ({ detail }) => { if (detail) on.focus(); }); // UI SDK gives the keys to the tab, and with the mouse they stay in the field
      tabs.replaceChildren(...(all.length ? [root] : []));
    }
    if (!all.length) return;
    const current = all.find((tab) => tab.current);
    tabs.firstChild.value = current.path ?? CHANNELS;
    if (isNew(tabs.firstChild, "current", [current.path, tabs.clientWidth])) tabs.querySelectorAll(".tab")[all.indexOf(current)].scrollIntoView({ block: "nearest", inline: "nearest" });
    for (const [i, tab] of [...tabs.querySelectorAll(".tab")].entries()) {
      tab.classList.toggle("current", all[i] === current);
      tab.classList.toggle("unseen", Boolean(all[i].news));
      tab.classList.toggle("chosen", all[i] === current && shown.onBar);
      tab.classList.toggle("held", all[i] === current && shown.onBar && shown.held);
    }
  }

  /** What is over the channels and below them, which the keys choose too. */
  function drawApart({ rows: all, chosen, current }) {
    const how = {
      key: keyOf,
      make(row) {
        if (row.tree) return element("div", "tree");
        if (row.naming) return element("div", "row naming", smallField(row.naming, navigation));
        return row.apart === "link" ? linkNode(row) : channelNode();
      },
      update(node, row) {
        if (row.tree) return keep(node, row.tree, how); // only the pages scroll, between the views that are over and below them
        const at = all.indexOf(row);
        node.row = row;
        node.style.setProperty("--depth", row.depth ?? 0);
        if (row.naming) return;
        const isOpen = at === current;
        node.classList.toggle("current", isOpen);
        node.firstChild.ariaCurrent = isOpen ? "page" : null;
        if (row.apart === "page") {
          updateChannel(node, row, app);
          node.classList.toggle("chosen", at === chosen);
          if (row.starts) node.dataset.starts = row.starts;
          else delete node.dataset.starts;
          return;
        }
        node.querySelector(".news").hidden = !row.news;
        updateAdd(node, row.adds);
      },
    };
    const views = all.filter(({ apart }) => apart === "link");
    const pages = all.filter(({ apart }) => apart === "page");
    if (pages.length) views.splice(views.findIndex(({ adds }) => adds) + 1, 0, { id: "tree", tree: pages });
    keep(links, views, how);
    for (const node of [...links.querySelectorAll(".view-link"), nav.querySelector(".me")]) node?.classList.toggle("chosen", (node.row?.id ?? "me") === all[chosen]?.id);
    const field = links.querySelector(".small");
    if (field && field !== naming) attend(field);
    naming = field;
    if (isNew(links, "chosen", all[chosen]?.apart === "page" && all[chosen].id)) links.querySelector(".chosen")?.scrollIntoView({ block: "nearest" });
  }

  /** The rows, with the ones that only the page has: the titles, and the field for a new channel. */
  function itemsOf({ rows, path }) {
    const items = rows.filter(({ apart, back, bottom }) => !apart && !back && !bottom);
    const root = rows.find(({ back }) => back);
    const naming = adding.small();
    if (naming && naming.inside.id === root?.id) items.unshift({ id: "page/adding", page: true, naming, depth: 1 });
    const at = naming ? items.findIndex(({ id }) => id === naming.inside.id) : -1;
    if (at >= 0) {
      const { depth } = items[at];
      const next = items.findIndex((row, i) => i > at && row.depth <= depth);
      items.splice(next < 0 ? items.length : next, 0, { id: "page/adding", page: true, naming, depth: depth + 1 });
    }
    if (where === "right") return withParts(items.filter((...row) => !isFolded(...row)));
    if (path || root) return items;
    const first = rows.find(({ name }) => name.startsWith("@"));
    return [SECTIONS[0], ...items.toSpliced(first ? items.indexOf(first) : items.length, 0, SECTIONS[1])];
  }

  /**
   * @param {boolean} visible
   */
  function update(visible) {
    shown = navigation.sidebar(where, visible);
    if (held) return;
    drawTabs(shown);
    foot?.update(shown);
    note.hidden = !shown.note;
    note.textContent = shown.note;
    note.classList.toggle("failed", shown.failed);
    drawApart(shown);
    const { path, tabs: all, note: said } = shown;
    const root = shown.rows.find(({ back }) => back)?.id;
    const scroller = phone.matches ? nav : list;
    const isElsewhere = !agents && rows.root !== root;
    if (isElsewhere) tops.set(rows.root, scroller.scrollTop);
    rows.root = root;
    const moves = !isNew(rows, "list", [path, root, all.find(({ current }) => current)?.path, app.state.channel, said, shown.rows.length > 0]); // another list, or the way to another channel, is there at once
    const how = {
      key: keyOf,
      make(row) {
        if (row.heading) return partNode(row);
        if (row.part === "chat") return talkNode();
        if (row.back) return rootNode();
        if (row.does) return allNode();
        if (row.part && !row.header && where === "right") return jobNode();
        if (row.naming) return element("div", "row naming", smallField(row.naming, row.naming === adding.small() ? adding : navigation));
        return row.section ? sectionNode(row, on) : row.header ? headerNode() : channelNode();
      },
      update(node, row) {
        const at = shown.rows.indexOf(row);
        node.row = row;
        node.style.setProperty("--depth", row.depth ?? 0);
        if (row.naming || (row.page && !row.header)) return;
        const isOpen = at >= 0 && at === shown.current;
        node.classList.toggle("current", isOpen);
        node.classList.toggle("chosen", at >= 0 && at === shown.chosen);
        node.classList.toggle("held", at >= 0 && at === shown.chosen && shown.held);
        node.firstChild.ariaCurrent = isOpen ? "page" : null;
        if (row.header) updateHeader(node, row);
        else if (row.back) updateRoot(node, row);
        else if (row.does) [node.firstChild.firstChild.textContent, node.firstChild.lastChild.textContent] = [row.title, row.count];
        else if (row.part === "chat") updateTalk(node, row);
        else if (node.classList.contains("job")) updateJob(node, row, app);
        else updateChannel(node, row, app);
      },
    };
    keep(rows, itemsOf(shown), { ...how, moves });
    if (agents) {
      const archived = shown.rows.filter(isFolded);
      keep(talk, shown.rows.filter(({ part }) => part === "chat"), how);
      const go = isNew(archive, "rows", archived.map(keyOf)) && moves ? glide(new Map([[archive, archive]])) : undefined;
      keep(archive, archived, how);
      go?.(new Map([[archive, archive]]));
    } else {
      block.classList.toggle("rooted", root !== undefined);
      keep(over, shown.rows.filter(({ back }) => back), how);
      keep(archive, shown.rows.filter(({ bottom }) => bottom), how);
      if (isElsewhere) scroller.scrollTop = tops.get(root) ?? 0;
      if (shown.isShort) requestAnimationFrame(more); // what there is may not fill a tall screen
    }

    const field = rows.querySelector(".small");
    if (field && field !== attended) attend(field);
    attended = field;
    if (isNew(rows, "height", visualViewport.height)) field?.scrollIntoView({ block: "nearest" }); // the keyboard of a phone came
    if (isNew(rows, "chosen", shown.focused && shown.rows[shown.chosen]?.id)) nav.querySelector(".row.chosen, .naming")?.scrollIntoView({ block: "nearest" });
  }

  // ─── What the mouse does ──────────────────────────────────────────────────────────────────────────

  function open({ row }) {
    if (row.id === app.state.channel) on.close(); // nothing else would take the drawer away
    navigation.click(where, row.id);
  }

  function openView(id) {
    on.close();
    navigation.click(where, id);
  }

  links.addEventListener("click", (event) => {
    const { row } = event.target.closest(".view-link, .row") ?? {};
    const act = event.target.closest("button")?.act;
    if (act === "open" && row) openView(row.id);
    else if (act !== "adds") press(event);
    else {
      on.taken();
      row.adds();
      on.redraw();
    }
  });

  const click = {
    open,
    menu: ({ row }, target) => on.menu(row, target, target),
    unfold: ({ row }) => navigation.unfold(where, row.id),
    find: ({ row }, target) => on.seek(target, { inside: row.id }),
    create: ({ row }) => sidebar.addInside(row),
    stop: ({ row }) => navigation.edit("DELETE /channels/:channel/turn", { channel: row.id }),
    action: ({ row }, { action }) => navigation.click(where, row.id, { action }),
  };

  function press({ target }) {
    const pressed = target.closest("button");
    if (dropped || !click[pressed?.act]) return;
    on.taken();
    click[pressed.act](pressed.closest(".row") ?? {}, pressed);
  }

  function ask(event) {
    if (letGo()) return event.preventDefault();
    const { row } = event.target.closest(".row") ?? {};
    if (!row || row.page || row.naming || row.empty || row.header || row.does) return;
    event.preventDefault();
    on.menu(row, { x: event.clientX, y: event.clientY, width: 0, height: 0 }, event.target);
  }

  for (const region of [talk, over, list, archive]) {
    region.addEventListener("click", press);
    region.addEventListener("contextmenu", ask);
  }
  links.addEventListener("contextmenu", ask);

  /** The rows that have a place, without the ones that only the page has. */
  const placed = () => [...rows.children].filter(({ row }) => !row.page && !row.does);

  rows.addEventListener("pointerdown", ({ button: pressed, pointerType, target, clientY, pointerId }) => {
    const node = target.closest(".row");
    dropped = false;
    if (pressed || pointerType === "touch" || !node || node.row.view || node.row.page || node.row.naming || node.row.empty || node.row.does) return; // a finger moves the list
    held = { node, y: clientY, pointerId };
  });
  /** Over the title of the private conversations for a while, letting it go pins it. */
  function holdOver(isOver) {
    if (isOver === Boolean(held.timer)) return;
    const { classList } = held.node;
    clearTimeout(held.timer);
    held.pins = false;
    held.timer = isOver ? setTimeout(() => {
      held.pins = true;
      classList.add("pins");
    }, HOLD_MS) : undefined;
    classList.toggle("holding", isOver);
    classList.remove("pins");
  }

  rows.addEventListener("pointermove", ({ clientY }) => {
    if (!held || (held.index === undefined && Math.abs(clientY - held.y) < DRAGGED)) return;
    if (held.index === undefined) {
      rows.setPointerCapture(held.pointerId); // not before, because then the click would not be of the button
      rest(held.node); // or it would not follow the mouse
    }
    const all = placed();
    const below = all.findIndex((one) => one !== held.node && one.getBoundingClientRect().top + one.offsetHeight / 2 > clientY);
    const isThere = Math.abs(clientY - held.y) < held.node.offsetHeight / 2; // still in its own place
    held.index = isThere ? all.indexOf(held.node) : below < 0 ? all.length : below;
    held.node.classList.add("dragged");
    const title = canPin(held.node.row) && !held.node.row.pinned && [...rows.children].find(({ row }) => row.section === "direct").getBoundingClientRect();
    holdOver(Boolean(title) && clientY >= title.top && clientY < title.bottom);
    held.node.style.transform = `translateY(${clientY - held.y}px)`;
    for (const [i, one] of all.entries()) {
      one.classList.toggle("before", !held.timer && i === held.index && one !== held.node);
      one.classList.toggle("after", !held.timer && i === all.length - 1 && held.index === all.length);
    }
  });

  function letGo() {
    const { node, index, pins } = held ?? {};
    const next = placed()[index]?.row;
    if (held) holdOver(false);
    held = undefined;
    if (index === undefined) return undefined;
    const go = glide(new Map([[node, node]]));
    node.classList.remove("dragged");
    node.style.transform = "";
    go(new Map([[node, node]]));
    for (const one of placed()) one.classList.remove("before", "after");
    return { row: node.row, pins, index: next ? shown.rows.indexOf(next) : shown.rows.length };
  }
  rows.addEventListener("pointerup", () => {
    const { row, ...at } = letGo() ?? {};
    dropped = row !== undefined;
    if (dropped) navigation.click(where, row.id, at);
    on.redraw();
  });
  rows.addEventListener("pointercancel", () => {
    letGo();
    on.redraw();
  });

  const sidebar = {
    update,
    /** The row that the keys chose, with its node. */
    chosen: () => nav.querySelector(".chosen:not(.tab)"),
    row: () => shown?.rows[shown.chosen],
    focused: () => Boolean(shown?.focused),
    /** Whether it has a field for a name, and then it has to be seen. */
    asks: () => Boolean(shown?.asks),
    /** Opens the field for a channel inside this row. */
    addInside(row) {
      if (row.more && !row.unfolded) navigation.unfold(where, row.id);
      adding.ask({ inside: row, start: "", hint: row.name.startsWith("@") ? "new conversation" : "new subchannel", save: (name) => on.add(name, row) });
    },
  };
  return sidebar;
}
