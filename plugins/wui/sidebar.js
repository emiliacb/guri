/** The two sidebars: the parts that the person has in each one, and what the mouse does with their rows. It only draws what createNavigation() says. Where they are seen is in stage.js. */
import { createBorders } from "./border.js";
import { element } from "./element.js";
import { attend, createNaming } from "./field.js";
import { createHand } from "./hand.js";
import { drawHead } from "./heads.js";
import { withParts } from "./jobs.js";
import { isNew, keep } from "./keep.js";
import { glide, rest } from "./motion.js";
import { createRows } from "./rows.js";
import { createStage, newInside } from "./stage.js";
import { FOLD } from "./spring.js";
import "./sdk.js";

const DRAGGED = 4; // pixels, before it is not a click
const NEAR = 400; // pixels from the end of a long list, where more of it comes

/** What is below a row that folds it. */
const isFolded = ({ part }, _, rows) => rows.some((row) => row.header && row.part === part);
const keyOf = ({ naming, id, back }) => naming ?? (back ? `all of ${id}` : id); // the title of all that a channel has is not its row

/** The one that has a `row`, from what was pressed. */
function rowAt(node) {
  while (node && !node.row) node = node.parentElement;
  return node;
}

/**
 * @param {object} options
 * @param {Record<string, HTMLElement>} options.navs
 * @param {any} options.app
 * @param {any} options.navigation
 * @param {any} options.sides what createSides() gives
 * @param {() => boolean} options.byKeys
 * @param {{ menu: (where: string, row: any, place: any, from: Element) => void, add: (name: string, above: any) => Promise<boolean>, close: () => void, taken: () => void, still: () => void, focus: () => void, seek: (from: Element, start: any) => void, redraw: () => void }} options.on
 */
export function createSidebars({ navs, app, navigation, sides, byKeys, on }) {
  const { parts } = navigation;
  const adding = createNaming(on.redraw); // a channel `inside` another one
  const says = Object.assign(element("div", "unseen-text"), { role: "status" });
  const tops = new Map(); // how far the list was when a channel took it, by the channel
  const nodesOf = { left: navs.left.querySelector(".top"), right: navs.right.querySelector(".top") };
  let shown = {}; // what navigation.sidebar() said last of each one
  let visible = {};
  let dragged; // the row that the mouse moves
  let dropped = false;
  let attended; // the field that already has the keys

  document.body.append(says);
  const stage = createStage({ navs, byKeys, draw, also: sides.step, still: on.still });
  const rows = createRows({
    app, fieldOf: (naming) => naming === adding.small() ? adding : navigation,
    choose(agent) {
      on.taken();
      navigation.choose("right", agent);
      on.redraw();
    },
  });
  const hand = createHand({ stage, parts, sides, on: { copy, draw: drawNow, taken: on.taken } });
  const borderOf = createBorders({ stage, parts, draw: drawNow });

  // ─── What it draws ────────────────────────────────────────────────────────────────────────────────

  /** The rows of a part, with the ones that only the page has: the titles of the work, and the field for a new channel. */
  function itemsOf({ front, rows: all, root }) {
    if (front === "agents") {
      const work = all.filter(({ apart, part }) => !apart && part !== "chat");
      return [...all.filter((row) => row.apart === "whose" || row.part === "chat"), ...withParts(work.filter((...row) => !isFolded(...row))), ...work.filter(isFolded)];
    }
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
    const marked = Object.values(shown).flatMap(({ rows: all, current, chosen, held }) => [{ open: all[current], chosen: all[chosen], held }]);
    keep(list, items, {
      key: keyOf, make: rows.make, moves, lasts,
      update: (node, row) => rows.update(node, row, { open: marked.some(({ open }) => open === row), chosen: marked.some(({ chosen }) => chosen === row), held: marked.some(({ chosen, held }) => held && chosen === row) }),
    });
  }

  const markOf = (is) => Object.values(shown).map(({ rows: all, ...at }) => all[at[is]]).find((row) => row?.apart === "part");
  const wideOf = (part) => sides.wideOf(part.side);

  function draw(part, group, coming, now) {
    const { inside, node } = part;
    drawHead(part, group, { coming, isAway: Boolean(stage.hand?.isAway), now, wide: wideOf(part), chosen: markOf("chosen"), current: markOf("current"), fade: stage.fade });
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
    part.folding = isSame && moves && !now ? folding : undefined;
    drawRows(part, group, itemsOf(group), isSame && moves && !now, part.folding);
  }

  /** The same part alone, for the hand. */
  function copy(id) {
    const part = newInside();
    const group = navigation.alone(id);
    drawHead(part, group, { now: true, wide: sides.wideOf("left"), fade() {} });
    if (!group.folded) drawRows(part, group, itemsOf(group), false);
    return Object.assign(part, { group });
  }

  const groups = () => Object.entries(shown).flatMap(([side, one]) => one.groups.map((group) => ({ ...group, side })));

  function drawNow(how) {
    if (dragged?.index !== undefined) return;
    for (const where of ["left", "right"]) shown[where] = navigation.sidebar(where, visible[where]);
    const roots = groups().map(({ root }) => root).filter((root) => root !== undefined);
    const isElsewhere = tops.root !== roots[0];
    const { scroller } = stage.sides[groups().find(({ front }) => front === "channels")?.side ?? "left"];
    if (isElsewhere) tops.set(tops.root, scroller.scrollTop);
    tops.root = roots[0];

    stage.lay(groups(), isElsewhere ? { now: true } : how);
    hand.settle();
    if (isElsewhere) scroller.scrollTop = tops.get(roots[0]) ?? Math.min(scroller.scrollTop, stage.partOf("channels")?.y.to ?? 0);
    if (says.textContent !== (shown.left.says || shown.right.says)) says.textContent = shown.left.says || shown.right.says;
    navs.left.querySelector(".me")?.classList.toggle("chosen", shown.left.rows[shown.left.chosen]?.apart === "me");
    if (Object.values(shown).some(({ isShort }) => isShort)) requestAnimationFrame(more); // what there is may not fill a tall screen
    attendField();
  }

  function attendField() {
    const field = Object.values(navs).map((nav) => nav.querySelector(".naming .small")).find(Boolean);
    if (field && field !== attended) attend(field);
    attended = field;
    if (isNew(navs.left, "height", visualViewport.height)) field?.scrollIntoView({ block: "nearest" }); // the keyboard of a phone came
    for (const [where, { focused, rows: all, chosen, carried }] of Object.entries(shown)) {
      const at = carried ? stage.partOf(carried)?.y.to : undefined;
      if (isNew(navs[where], "chosen", focused && [all[chosen]?.id, at])) navs[where].querySelector(".chosen, .naming")?.scrollIntoView({ block: "nearest" });
    }
  }

  function more() {
    const isNear = ({ group, side, y }) => {
      const { room, at } = stage.sides[side];
      return group.isShort && room > 0 && y.to + stage.sizeOf(stage.partOf(group.front)) - at < room + NEAR;
    };
    if (!stage.parts.some(isNear)) return;
    navigation.grow();
    on.redraw();
  }

  // ─── What the mouse does ──────────────────────────────────────────────────────────────────────────

  function open(where, row) {
    if (row.says === "opens it" || ["page", "favorite"].includes(row.apart) || row.id === app.state.channel) on.close(); // nothing else would take the drawer away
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

  for (const [where, nav] of Object.entries(navs)) {
    const scroller = nav.querySelector(".list");
    scroller.addEventListener("scroll", more, { passive: true });
    scroller.addEventListener("click", ({ target }) => {
      const pressed = target.closest("button");
      const act = pressed ? pressed.act : target.closest(".part-top") && "open"; // all of a title is the part
      const node = rowAt(target);
      if (dropped || !node || !click[act]) return;
      on.taken();
      click[act](where, node.row, pressed);
      on.redraw();
    });
    scroller.addEventListener("contextmenu", (event) => {
      if (letGo()) return event.preventDefault();
      const { row } = rowAt(event.target) ?? {};
      if (!row || row.page || row.naming || row.empty || row.header || row.apart === "whose" || (row.does && !row.apart)) return;
      event.preventDefault();
      on.menu(where, row, { x: event.clientX, y: event.clientY, width: 0, height: 0 }, event.target);
    });
    scroller.addEventListener("pointerdown", ({ button, pointerType, target, clientY, pointerId }) => {
      const node = rowAt(target);
      const { row } = node ?? {};
      dropped = false;
      if (button || pointerType === "touch" || !row || !node.closest(".part-rows") || row.view || row.page || row.naming || row.empty || row.header || row.part || (row.does && row.apart !== "favorite") || row.apart === "whose") return; // a finger moves the list
      dragged = { where, node, y: clientY, pointerId, list: node.parentNode };
    });
    scroller.addEventListener("pointermove", drag);
    scroller.addEventListener("pointerup", () => {
      const { row, index } = letGo() ?? {};
      dropped = row !== undefined;
      if (dropped) navigation.click(where, row.id, { index });
      on.redraw();
    });
    scroller.addEventListener("pointercancel", () => {
      letGo();
      on.redraw();
    });
  }

  /** The rows that have a place, without the ones that only the page has. */
  const placed = ({ list }) => [...list.children].filter(({ row }) => row && !row.page && (!row.does || row.apart === "favorite"));

  function drag({ clientY }) {
    if (!dragged || (dragged.index === undefined && Math.abs(clientY - dragged.y) < DRAGGED)) return;
    const { node, y, list, pointerId } = dragged;
    if (dragged.index === undefined) {
      list.setPointerCapture(pointerId); // not before, because then the click would not be of the button
      rest(node); // or it would not follow the mouse
    }
    const all = placed(dragged);
    const below = all.findIndex((one) => one !== node && one.getBoundingClientRect().top + one.offsetHeight / 2 > clientY);
    const isThere = Math.abs(clientY - y) < node.offsetHeight / 2; // still in its own place
    dragged.index = isThere ? all.indexOf(node) : below < 0 ? all.length : below;
    node.classList.add("dragged");
    node.style.transform = `translateY(${clientY - y}px)`;
    for (const [i, one] of all.entries()) {
      one.classList.toggle("before", i === dragged.index && one !== node);
      one.classList.toggle("after", i === all.length - 1 && dragged.index === all.length);
    }
  }

  function letGo() {
    if (!dragged) return undefined;
    const { node, index, where } = dragged;
    const all = placed(dragged);
    const next = all[index]?.row;
    dragged = undefined;
    if (index === undefined) return undefined;
    const go = glide(new Map([[node, node]]));
    node.classList.remove("dragged");
    node.style.transform = "";
    go(new Map([[node, node]]));
    for (const one of all) one.classList.remove("before", "after");
    return { row: node.row, index: shown[where].rows.indexOf(next ?? all.at(-1).row) + (next ? 0 : 1) };
  }

  const sideOf = (where) => ({
    /** The row that the keys chose, with its node. */
    chosen: () => navs[where].querySelector(".chosen"),
    row: () => shown[where]?.rows[shown[where].chosen],
    focused: () => Boolean(shown[where]?.focused),
    /** Whether it has a field for a name, and then it has to be seen. */
    asks: () => Boolean(shown[where]?.asks),
    isEmpty: () => !shown[where]?.groups.length,
    addInside: (row) => addInside(where, row),
    top: nodesOf[where],
  });

  return {
    left: sideOf("left"), right: sideOf("right"),
    /** Whether the hand carries a part, or left it and it is still on its way. */
    areMoving: () => !document.hidden && [...stage.flies].some(({ isCarried }) => isCarried),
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
