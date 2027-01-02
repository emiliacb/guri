/** The two sidebars, with the parts that the person has in each one, the column of what is in the center, and what the mouse does with their rows. It only draws what createNavigation() says. Where they are seen is in stage.js. */
import { createBorders } from "./border.js";
import { createColumn } from "./column.js";
import { button, element, named } from "./element.js";
import { attend, createNaming } from "./field.js";
import { createHand } from "./hand.js";
import { drawHead } from "./heads.js";
import { icon } from "./icon.js";
import { isNew, keep } from "./keep.js";
import { phone } from "./phone.js";
import { createRows } from "./rows.js";
import { createShift } from "./shift.js";
import { createSheet } from "./sheet.js";
import { createStack } from "./stack.js";
import { createStage, newInside } from "./stage.js";
import { FOLD } from "./spring.js";
import { withHint } from "./tooltip.js";
import "./sdk.js";

const HIDE = 36; // pixels of the first title that the button of a drawer takes, as in sidebar.css, but not on a phone
const NEAR = 400; // pixels from the end of a long list, where more of it comes

const keyOf = ({ naming, id, back }) => naming ?? (back ? `all of ${id}` : id); // the title of all that a channel has is not its row

/** The one that has a `row`, from what was pressed. */
function rowAt(node) {
  while (node && !node.row) node = node.parentElement;
  return node;
}

/**
 * @param {object} options
 * @param {Record<string, HTMLElement>} options.navs
 * @param {HTMLElement} options.conversation where the column goes
 * @param {any} options.app
 * @param {any} options.navigation
 * @param {any} options.sides what createSides() gives
 * @param {() => boolean} options.byKeys
 * @param {{ menu: (where: string, row: any, place: any, from: Element) => void, add: (name: string, above: any) => Promise<boolean>, close: () => void, taken: () => void, still: () => void, focus: () => void, seek: (from: Element, start: any) => void, redraw: () => void }} options.on
 */
export function createSidebars({ navs, conversation, app, navigation, sides, byKeys, on }) {
  const { parts } = navigation;
  const adding = createNaming(on.redraw); // a channel `inside` another one
  const says = Object.assign(element("div", "unseen-text"), { role: "status" });
  const tops = new Map(); // how far the list was when a channel took it, by the channel
  const column = createColumn({ conversation, name: "Places" });
  const places = Object.assign(element("nav", "listing"), { ariaLabel: "Places" });
  const sheet = createSheet("Places", { byKeys, leave: navigation.turnColumn }); // where the column has no room on a phone
  const press = named(button("column", "icon-button listing-button", icon("tree", { size: 17 })), "");
  const hint = withHint(press, "");
  const lists = { ...navs, column: places };
  const nodesOf = { left: navs.left.querySelector(".top"), right: navs.right.querySelector(".top") };
  let shown = {}; // what navigation.sidebar() said last of each one
  let visible = {};
  let attended; // the field that already has the keys

  document.body.append(says);
  conversation.querySelector("#goal").after(element("div", "corner", element("div", "listing-corner", hint)));
  const stage = createStage({ navs, byKeys, draw, also: sides.step, still: on.still });
  const rows = createRows({
    app, fieldOf: (naming) => naming === adding.small() ? adding : navigation,
    choose(agent) {
      on.taken();
      navigation.choose("right", agent);
      on.redraw();
    },
  });
  const stack = createStack({ nav: navs.left, stage, rows });
  const hand = createHand({ stage, parts, sides, on: { copy, draw: drawNow, taken: on.taken } });
  const shift = createShift({ navigation, stage, places, on: { draw: drawAll, taken: on.taken, redraw: on.redraw } });
  const borderOf = createBorders({ stage, parts, draw: drawNow });

  // ─── What it draws ────────────────────────────────────────────────────────────────────────────────

  /** The rows of a part, with the ones that only the page has: the titles of the work, and the field for a new channel. */
  function itemsOf({ front, rows: all, root }) {
    if (front === "agents") return all.flatMap((row) => row.heading ? [{ id: `page/${row.part}`, page: true, heading: row.heading }, row] : [row]);
    const naming = adding.small();
    if (!naming || !["channels", "direct"].includes(front)) return all;
    const at = all.findIndex(({ id }) => id === naming.inside.id);
    if (at < 0) return all;
    const { depth } = all[at];
    const next = all.findIndex((row, i) => i > at && row.depth <= depth);
    const place = naming.inside.id === root ? at + 1 : next < 0 ? all.length : next;
    return all.toSpliced(place, 0, { id: "page/adding", page: true, naming, depth: depth + 1 });
  }

  /** How long it takes if the person opened or closed one of its rows. */
  function foldedIn(part, rows) {
    const was = part.inOpen;
    const is = part.inOpen = rows.filter((row) => row.unfolded || (row.header && !row.folded)).map(({ id }) => id);
    if (!was) return undefined;
    if (was.some((id) => !is.includes(id))) return FOLD.close;
    return is.some((id) => !was.includes(id)) ? FOLD.open : undefined;
  }

  function drawRows(part, group, items, moves, lasts) {
    const { content } = part;
    if (!content.childElementCount) content.append(element("p", "note"), element("div", "part-rows"));
    const [note, list] = content.children;
    note.hidden = !group.note;
    note.textContent = group.note;
    note.classList.toggle("failed", group.failed);
    list.classList.toggle("rooted", group.root !== undefined);
    keepRows(list, items, moves, lasts);
  }

  function keepRows(node, items, moves, lasts) {
    const marked = Object.values(shown).flatMap(({ rows: all, current, chosen, held }) => [{ open: all[current], chosen: all[chosen], held }]);
    keep(node, items, {
      key: keyOf, make: rows.make, moves, lasts,
      update: (child, row) => rows.update(child, row, { open: marked.some(({ open }) => open === row), chosen: marked.some(({ chosen }) => chosen === row), held: marked.some(({ chosen, held }) => held && chosen === row) }),
    });
  }

  const markOf = (is) => Object.values(shown).map(({ rows: all, ...at }) => all[at[is]]).find((row) => row?.apart === "part");
  const wideOf = (part) => sides.wideOf(part.side);

  function draw(part, group, coming, now) {
    const { inside, node } = part;
    const isFirst = part.side === "right" && group.ids[0] === shown.right.groups[0].ids[0];
    part.head.classList.toggle("first", isFirst);
    drawHead(part, group, { coming, isAway: Boolean(stage.hand?.isAway), now, wide: wideOf(part) - (isFirst && sides.isDrawer("right") && !phone.matches ? HIDE : 0), chosen: markOf("chosen"), current: markOf("current"), fade: stage.fade });
    const hasBorder = group.titled && !group.folded;
    if (hasBorder && !part.border) inside.append(part.border = borderOf(part));
    if (part.border) {
      part.border.hidden = !hasBorder;
      Object.assign(part.border, { ariaLabel: `Height of ${parts.titleOf(group.front)}`, ariaValueNow: group.most ?? "" });
    }
    node.classList.toggle("taken", Boolean(shown.left.carried) && !stage.hand && group.ids.includes(shown.left.carried));
    part.empty = () => { if (part.content.childElementCount) drawRows(part, { note: "", root: group.root }, [], false); };
    if (group.folded) {
      if (part.drawnOf !== group.front) part.empty();
      return; // it goes out with what it had
    }
    const isSame = part.drawnOf === group.front;
    part.drawnOf = group.front;
    const moves = !isNew(part.content, "list", [group.front, group.root, app.state.only, app.state.channel, group.note, group.rows.length > 0]); // another list, or the way to another channel, is there at once
    const folding = foldedIn(part, group.rows);
    part.folding = isSame && !now ? folding : undefined; // also on the way to another channel, so all that is below goes as when only that row is opened
    drawRows(part, group, itemsOf(group), isSame && moves && !now, part.folding);
  }

  const isWhose = ({ apart }) => phone.matches && apart === "whose"; // on a phone it is below the list, near the thumb
  const withoutWhose = (group) => ({ ...group, rows: group.rows.filter((row) => !isWhose(row)) });

  /** The same part alone, for the hand. */
  function copy(id) {
    const part = newInside();
    const group = withoutWhose(navigation.alone(id));
    drawHead(part, group, { now: true, wide: sides.wideOf("left"), fade() {} });
    if (!group.folded) drawRows(part, group, itemsOf(group), false);
    return Object.assign(part, { group });
  }

  const isBelow = ({ titled }) => phone.matches && !titled; // the links, which a phone has in the foot
  const groups = () => Object.keys(navs).flatMap((side) => shown[side].groups.filter((group) => !isBelow(group)).map((group) => ({ ...withoutWhose(group), side })));

  /** The places around what is open, in the column beside it. Without room for it they are over it, or in the center, which takes them. */
  function drawColumn() {
    const open = navigation.column();
    const [group = { note: "", rows: [] }] = shown.column.groups;
    const was = places.of;
    places.of = open?.id;
    if (was !== open?.id) column.node.scrollTop = places.scrollTop = 0;
    const isLow = Boolean(open?.isOver && phone.matches);
    const holder = isLow ? sheet.content : column.node;
    if ((open?.isBeside || open?.isOver) && places.parentElement !== holder) holder.append(places);
    drawRows({ content: places }, group, itemsOf(group), was === open?.id && !isNew(places, "root", group.root), foldedIn(places, group.rows));
    sheet.show(isLow && conversation.checkVisibility(), open?.title); // it is not inside, so it would stay over the settings
    column.show(isLow ? undefined : open?.isBeside ? "beside" : open?.isOver ? "over" : undefined, was !== undefined && was === open?.id);
    press.hidden = !open || (app.state.isNarrow && !navigation.center.goesBack()); // the center itself is the list
    if (press.hidden) return;
    const isOpen = open.isBeside || open.isOver;
    const text = `${isOpen ? "Hide" : "Show"} the list of ${open.title}`;
    press.ariaExpanded = String(isOpen);
    if (press.ariaLabel === text) return;
    press.ariaLabel = text;
    hint.payload = { text };
  }

  function drawNow(how) {
    for (const where of Object.keys(lists)) shown[where] = navigation.sidebar(where, where === "column" || visible[where]);
    drawColumn();
    for (const [where, { below }] of Object.entries(stage.sides)) keepRows(below, shown[where].rows.filter(isWhose));
    const roots = groups().map(({ root }) => root).filter((root) => root !== undefined);
    const isElsewhere = tops.root !== roots[0];
    const { scroller } = stage.sides[groups().find(({ front }) => front === "channels")?.side ?? "left"];
    if (isElsewhere) tops.set(tops.root, scroller.scrollTop);
    tops.root = roots[0];

    stage.lay(groups(), isElsewhere ? { now: true } : how);
    stack.update();
    hand.settle();
    stage.sides.left.divider.classList.toggle("seen", Boolean(shown.left.carried));
    if (isElsewhere) scroller.scrollTop = tops.get(roots[0]) ?? Math.min(scroller.scrollTop, stage.partOf("channels")?.y.to ?? 0);
    if (says.textContent !== (shown.left.says || shown.right.says)) says.textContent = shown.left.says || shown.right.says;
    for (const [selector, apart] of [[".me", "me"], [".go-settings", "settings"]]) navs.left.querySelector(selector)?.classList.toggle("chosen", shown.left.rows[shown.left.chosen]?.apart === apart);
    if (Object.values(shown).some(({ isShort }) => isShort)) requestAnimationFrame(more); // what there is may not fill a tall screen
    attendField();
  }

  /** With the sidebar that had nothing, which comes for the Favorites that is there now, and has room for it only then. */
  function drawAll() {
    drawNow();
    sides.update({ left: sideOf("left"), right: sideOf("right") });
    drawNow();
  }

  function attendField() {
    const field = Object.values(lists).map((nav) => nav.querySelector(".naming .small")).find(Boolean);
    if (field && field !== attended) attend(field);
    attended = field;
    if (isNew(navs.left, "height", visualViewport.height)) field?.scrollIntoView({ block: "nearest" }); // the keyboard of a phone came
    for (const [where, { focused, rows: all, chosen, carried }] of Object.entries(shown)) {
      const at = carried ? stage.partOf(carried)?.y.to : undefined;
      if (isNew(lists[where], "chosen", focused && [all[chosen]?.id, at])) lists[where].querySelector(".chosen, .naming")?.scrollIntoView({ block: "nearest" });
    }
  }

  function more() {
    const isNear = ({ group, side, y }) => {
      const { room, at } = stage.sides[side];
      return group.isShort && room > 0 && y.to + stage.sizeOf(stage.partOf(group.front)) - at < room + NEAR;
    };
    const { scrollHeight, scrollTop, clientHeight } = (places.closest(".sheet") ? places : places.parentElement) ?? {};
    const isColumnNear = shown.column.isShort && scrollHeight - scrollTop - clientHeight < NEAR;
    if (!isColumnNear && !stage.parts.some(isNear)) return;
    navigation.grow();
    on.redraw();
  }

  // ─── What the mouse does ──────────────────────────────────────────────────────────────────────────

  function open(where, row) {
    if (row.says === "opens it" || row.apart === "favorite" || row.id === app.state.channel) on.close(); // nothing else would take the drawer away
    navigation.click(where, row.id);
  }

  const click = {
    open,
    menu: (where, row, target) => on.menu(where, row, target, target),
    unfold: (where, row) => navigation.unfold(where, row.id),
    find: (where, row, target) => on.seek(target, { inside: row.id }),
    create: (where, row) => addInside(where, row),
    stop: (where, row) => navigation.edit("DELETE /channels/:channel/turn", { channel: row.id }),
    action: (where, row, { action }) => navigation.click(where, row.id, { action }),
  };

  /** Opens the field for a channel inside this row. */
  function addInside(where, row) {
    if (row.more && !row.unfolded) navigation.unfold(where, row.id);
    adding.ask({ inside: row, start: "", hint: row.name.startsWith("@") ? "new conversation" : "new subchannel", save: (name) => on.add(name, row) });
  }

  for (const node of [column.node, places]) node.addEventListener("scroll", more, { passive: true });
  press.addEventListener("click", navigation.turnColumn);
  document.addEventListener("pointerdown", ({ target }) => { // not in a menu of its rows, which is out of the chat
    if (navigation.column()?.isOver && target.closest("#chat") && !column.node.contains(target) && !press.contains(target)) navigation.turnColumn();
  });

  /** What the mouse does with the rows of a side, which are in `node`. */
  function attendRows(where, node) {
    node.addEventListener("click", ({ target }) => {
      const pressed = target.closest("button");
      const act = pressed ? pressed.act : target.closest(".part-top") && "open"; // all of a title is the part
      const { row } = rowAt(target) ?? {};
      if (!row || !click[act]) return;
      on.taken();
      click[act](where, row, pressed);
      on.redraw();
    });
    node.addEventListener("contextmenu", (event) => {
      const bare = event.target.closest(".part-in")?.querySelector(":scope > .part-top.bare"); // what has no row of its own has the menu of its part
      const { row } = rowAt(event.target) ?? (bare ? { row: bare.row } : {});
      if (!row || (!row.leads && (row.page || row.naming || row.header || row.apart === "whose" || (row.does && !row.apart)))) return;
      event.preventDefault();
      on.menu(where, row, { x: event.clientX, y: event.clientY, width: 0, height: 0 }, event.target);
    });
    node.addEventListener("pointerdown", ({ button, isPrimary, pointerType, target, clientX, clientY }) => {
      const pressed = rowAt(target);
      if (!button && isPrimary && pointerType !== "touch" && pressed?.closest(".part-rows") && !pressed.row.page) shift.press(pressed, where, clientX, clientY); // a finger moves the list
    });
  }
  attendRows("column", places);

  for (const [where, nav] of Object.entries(navs)) {
    const scroller = nav.querySelector(".list");
    scroller.addEventListener("scroll", more, { passive: true });
    attendRows(where, scroller);
    attendRows(where, stage.sides[where].below);
  }

  const sideOf = (where) => ({
    /** The row that the keys chose, with its node. */
    chosen: () => lists[where].querySelector(".chosen"),
    row: () => shown[where]?.rows[shown[where].chosen],
    focused: () => Boolean(shown[where]?.focused),
    /** Whether it has a field for a name, and then it has to be seen. */
    asks: () => Boolean(shown[where]?.asks),
    isEmpty: () => !shown[where]?.groups.length,
    addInside: (row) => addInside(where, row),
    top: nodesOf[where],
  });

  return {
    left: sideOf("left"), right: sideOf("right"), column: sideOf("column"),
    /** What the foot goes to on a phone. */
    views: () => shown.left.groups.filter(isBelow).map(({ heads: [head] }) => ({ title: head.title, icon: head.icon, notifies: head.notifies, isCurrent: shown.left.rows[shown.left.current] === head, more: () => navigation.options("left", head.id).map((group) => group.map((one) => one.is === "create" ? { ...one, run() { on.close(); one.run(); } } : one)), run: () => open("left", head) })),
    /** The rows of the column. */
    places,
    favorites: shift.favorites,
    /** Whether the mouse carries a row, or a part, or left the part and it is still on its way. */
    areMoving: () => !document.hidden && (shift.isCarrying() || [...stage.flies].some(({ isCarried }) => isCarried)),
    /** @param {{ left: boolean, right: boolean }} now the ones that are on the screen */
    update(now) {
      visible = now;
      drawNow();
    },
    /** What a menu did with a part, which goes to its new place from where it is seen. */
    moved(id) {
      if (!byKeys()) hand.send(id);
      requestAnimationFrame(() => requestAnimationFrame(() => stage.reveal(id))); // once it is drawn there
    },
  };
}
