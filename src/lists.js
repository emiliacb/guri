/** What each part of the sidebars shows, as rows. What is done with them is in sidebar.js. The browser loads this file too. */
import { changed, frontOf, sidePartsOf } from "./arrangement.js";
import { favoriteIn, thingOf, viewWith } from "./favorites.js";
import { aboveOf, isWithin } from "./inside.js";
import { byId, channelIn, viewOf } from "./view.js";
import { shownPlace } from "./who.js";

export const headOf = (id) => `part ${id}`;
/** Whether a row says that it has something new. A chat with an agent says it by its state, and the rest by the messages that nobody read, also in what it hides. */
const isFresh = ({ part, news, unseen, unfolded }) => Boolean(part && part !== "chat" ? news : unseen > 0 || (news && !unfolded));
/** Whether a row is only another way to a channel, whose options it has. */
export const isAlias = (row) => row?.channel !== undefined && ["favorite", "again"].includes(row.apart);
const WHOSE = "whose work"; // the id of the row that chooses the agent
const isFolder = (item) => Boolean(item.actions[0]?.folds);

/**
 * @param {object} options what createSidebars() has
 * @param {any} options.app
 * @param {any} options.parts what createParts() gives
 * @param {(kind: "channels" | "direct") => any} options.channels their items, as tree() takes them
 * @param {(items: any[], isOpen: (item: any) => boolean, top?: string) => any[]} options.tree the ones whose parent is `top`, with what they have inside
 * @param {() => { tabs: any[], rows: any[], note: string }} options.work
 * @param {(one: any) => boolean} options.isNew
 * @param {(place: any) => boolean} options.isChat whether it is with the work of the agents, and so not with the conversations
 * @param {(chat: any) => boolean} options.isNewWork whether one of those has something new
 * @param {(chat: any) => boolean} options.calls whether one of those notifies the person
 * @param {(channel: number) => void} options.go
 * @param {(path: string) => void} options.view
 * @param {() => string | undefined} [options.renaming] the part of the channel that gets another name, if no side shows it
 * @param {() => boolean} options.isOver whether a row is carried over Favorites
 * @param {(path: string, item: any) => void} options.open shows a row of a view, or what a folder of it has, beside the column
 */
export function createLists({ app, parts, channels, tree, work, isNew, isChat, isNewWork, calls, go, view, open, renaming = () => undefined, isOver }) {
  const { state } = app;

  /** Whether a row of a view is what is on the screen. */
  function isHere(path, item) {
    const open = state.center?.path ? state.center : state.beside;
    const id = open?.inside ?? open?.id;
    return id === undefined ? !state.center?.path && channelIn(item) !== undefined && channelIn(item) === state.channel : open.path === path && item.id === id;
  }
  /** What shows a row of a view that has more than its first action: its conversation with the rest beside it, or what a folder has. */
  const choosing = (path, item) => (item.beside || isFolder(item)) && { chooses: () => open(path, item) };

  const seenOf = (channel) => ({ unseen: app.unseen(channel), notifies: app.notifies(channel) });
  /** What the title of some channels says of them. */
  const saysOf = (all) => ({ news: all.some(({ unseen }) => unseen > 0), notifies: all.some(({ notifies }) => notifies) });

  /** The row of a channel in the favorites: a conversation, a chat or a page. */
  function favoriteChannel(place) {
    const view = viewOf(app.views(), place.name);
    const isWhole = place.name === `#${view?.channel}`;
    return { ...place, channel: place.id, ...(view && { icon: view.icon ?? "" }), title: shownPlace(app, place.name), ...seenOf(place.id), isHere: !state.center && !state.beside && place.id === state.channel, says: "opens it", does: () => go(place.id), ...(isWhole && { link: view.path }) };
  }
  const favoriteRow = ({ path, icon = "" }, item) => ({ ...item, view: path, parent: undefined, text: "", icon: item.icon || icon, ...seenOf(channelIn(item)), isHere: isHere(path, item), ...choosing(path, item) });
  function favorites() {
    const rows = (app.me().sidebars?.favorites ?? []).flatMap((favorite) => {
      const thing = thingOf(app, favorite);
      const view = viewWith(app.views(), favorite);
      return thing ? [{ ...(view ? favoriteRow(view, thing) : favoriteChannel(thing)), id: `favorite ${favorite}`, favorite, apart: "favorite" }] : [];
    });
    return { rows, note: rows.length ? "" : "Leave it here", count: rows.length, ...saysOf(rows) };
  }

  function conversations(kind) {
    const { items, isOpen, isShort, root } = channels(kind);
    const marked = items.map((item) => ({ ...item, failed: app.hasFailed(item.id), ...seenOf(item.id) }));
    return { rows: tree(marked, isOpen), isOpen, isShort, root, count: marked.filter(({ empty, does, header, bottom }) => !empty && !does && !header && !bottom).length, ...saysOf(marked) };
  }

  function agents() {
    const { tabs, rows, note, isOpen } = work();
    const bar = { id: WHOSE, apart: "whose", name: "", title: "Whose work", tabs, stays: true, does() {} };
    return { rows: tabs.length > 1 ? [bar, ...rows] : rows, note, isOpen, count: app.places().filter(isChat).filter(({ progress }) => !["done", "archived"].includes(progress?.state)).length, news: app.places().some((one) => isChat(one) && isNewWork(one)), notifies: app.places().some((one) => isChat(one) && calls(one)) };
  }

  /** The pages, and below them the lists of the view, which have some of them `again`. @param {number[]} [away] the pages that are somewhere else, and not here */
  function pagesOf(part, visible, away = []) {
    const { pages: all = [], lists = [], loaded, error } = app.view(part.view, visible);
    const top = headOf(part.id);
    const pages = all.filter(({ channel }) => !away.includes(channel)).map(({ channel: id, title }) => ({ ...byId(app.places(), id), id, name: app.placeName(id) ?? "", title, failed: app.hasFailed(id), ...seenOf(id) }));
    const here = app.placeName(state.channel);
    const isOpen = ({ name }) => isWithin(here, name);
    const rows = tree(pages.map((page) => ({ ...page, parent: aboveOf(pages, page)?.id ?? top })), isOpen, top);
    for (const { title, folds, rows: some } of lists) {
      const id = `/${title} of ${part.id}`;
      const folded = state.folded[id.slice(1)] ?? Boolean(folds);
      const inside = some.map(({ channel, title: name, text }) => ({ id: `${title} ${channel} of ${part.id}`, channel, parent: id, apart: "again", name: app.placeName(channel) ?? "", title: name, text, depth: 0, says: "opens it", does: () => go(channel) }));
      rows.push({ id, name: "", title, header: true, folded, count: some.length, depth: 0 }, ...(folded ? [] : inside));
    }
    return { rows, isOpen, count: all.length, note: error || (loaded ? "" : "…"), failed: Boolean(error) };
  }

  /** The rows of a view, or the few that it gives for a sidebar. Their ids are of the view, and can be the ones of a channel too. */
  function listOf({ id: part, view: path, short }, visible) {
    if (!short) return { rows: [] };
    const { items, loaded, error } = app.view(short, visible);
    const { rows } = listed(part, short, items, () => false, path);
    return { rows, count: short === path ? items.filter(({ status }) => !status).length : undefined, note: error || (items.length ? "" : loaded ? "Nothing here yet" : "…"), failed: Boolean(error) };
  }

  /** The items of the view in `path` as rows of a part. One that does nothing opens `whole`, if it is there. */
  function listed(part, path, items, isOpen, whole) {
    const idOf = (id) => id === undefined ? undefined : favoriteIn(part, id);
    const opened = items.map(channelIn);
    const marked = items.map((item, i) => ({
      ...item, id: idOf(item.id), parent: item.parent === undefined && item.status ? `/${item.status}/${part}` : idOf(item.parent), view: path, failed: app.hasFailed(opened[i]), ...(opened.indexOf(opened[i]) === i && seenOf(opened[i])),
      ...(!item.actions.length && whole && { view: undefined, listed: whole, empty: true, text: String(item.count ?? item.text ?? ""), count: undefined, says: "opens it", does: () => view(whole) }),
    }));
    const heads = [...Map.groupBy(marked.filter(({ parent }) => String(parent).startsWith("/")), ({ parent }) => parent)]
      .map(([id, { length: count, 0: { status: title } }]) => ({ id, name: "", title, header: true, view: path, folded: Boolean(state.folded[id.slice(1)]), count }));
    return { rows: tree([...marked, ...heads], isOpen) };
  }

  /** The rows of a view that take somewhere, to a conversation or to what a folder has, and the ones that they are inside of. */
  function placesOf({ id: part, view: path }, visible) {
    const { kind = "list", items, loaded, error } = app.view(path, visible);
    if (kind !== "list") return undefined;
    /** One that opens a conversation of the view. What only goes to another place is not of its navigation. */
    const isPlace = (item) => Boolean(item.beside) || viewOf(app.views(), app.placeName(channelIn(item)) ?? "")?.path === path;
    const kept = new Set();
    for (const item of items.filter((one) => isFolder(one) || isPlace(one))) for (let one = item; one; one = byId(items, one.parent)) kept.add(one);
    const way = new Set();
    for (let one = items.find((item) => isHere(path, item)); one; one = byId(items, one.parent)) way.add(one.id);
    const { rows } = listed(part, path, items.filter((one) => kept.has(one)).map((item) => ({ ...item, text: "", isHere: isHere(path, item), isOnWay: way.has(item.id), ...choosing(path, item) })), ({ isOnWay }) => isOnWay);
    return kept.size || !loaded ? { isPlace, rows, isOpen: ({ isOnWay }) => isOnWay, note: error || (loaded ? "" : "…"), failed: Boolean(error) } : undefined;
  }

  const ownOf = (id) => ({ favorites, agents, channels: () => conversations("channels"), direct: () => conversations("direct") })[id];
  function bodyOf(part, visible) {
    if (part.list) return ownOf(part.id)();
    return { ...(part.kind === "pages" ? pagesOf(part, visible, parts.favored()) : listOf(part, visible)), ...saysOf(app.places().filter((one) => isNew(one) && viewOf(app.views(), one.name)?.path === part.view).map(({ id }) => seenOf(id))) };
  }

  /** A view that has nothing short to list is only its title. */
  const hasBody = (part) => part.list || part.kind === "pages" || Boolean(part.short);

  /** The page or the channel that gets a name has to be seen, also when the person hid its part or another tab is in front of it. */
  function placesNow() {
    const now = isOver() ? changed(parts.now(), { part: "favorites", front: true, folded: false }) : parts.now();
    const wanted = renaming();
    const naming = wanted && !hasView(wanted) ? wanted : undefined;
    return { naming, now: naming ? changed(now, { part: naming, front: true, ...(now.hidden.flat().includes(naming) && { side: "left", before: null }) }) : now };
  }

  /** The rows with the first ones at the edge, whatever they are inside of. */
  function drawnOf({ view: path, icon = "" }, rows) {
    const step = Math.min(...rows.map(({ depth = 0 }) => depth));
    return rows.map((row) => ({ ...row, depth: (row.depth ?? 0) - step, fresh: isFresh(row), ...(path && { icon: row.icon || icon }) }));
  }

  // ─── What is in the center, with a navigation of its own ──────────────────────────────────────────

  /** Whether a part opens in the center: a list only from the area of links, and a view unless it is a list of a side. */
  function hasView(id) {
    const { left, right, links } = parts.places();
    return links.includes(id) || (!byId(sidePartsOf([]), id) && ![...left, ...right].flat().includes(id));
  }

  /** The part of what is on the screen. */
  function partHere() {
    if (state.center?.path ?? state.beside) return (state.center ?? state.beside).path;
    const name = app.placeName(state.channel);
    if (!name) return undefined;
    if (parts.favored().includes(state.channel) && hasView("favorites")) return "favorites";
    return viewOf(app.views(), name)?.path ?? (isChat(byId(app.places(), state.channel) ?? { name }) ? "agents" : name.startsWith("@") ? "direct" : "channels");
  }

  /** What is marked in the sidebars as open in the center: a view, or a list that is a link. */
  function centerOpen() {
    const id = partHere();
    return byId(sidePartsOf([]), id) && !hasView(id) ? undefined : id;
  }

  /** The part whose places go in the column beside what is in the center, and its `body`. A view that has no place to go to is all in the center. */
  function section(visible = true) {
    const part = byId(sidePartsOf(app.views()), partHere());
    if (!part || !hasView(part.id)) return undefined;
    const body = part.list ? ownOf(part.id)() : part.kind === "pages" ? pagesOf(part, visible) : placesOf(part, visible);
    return body && { ...part, isPlace: body.isPlace, body };
  }

  /** The column as a group of a side, without a title. */
  function groupsIn(visible) {
    const { body, ...part } = section(visible) ?? {};
    return body ? [{ ids: [part.id], front: part.id, titled: true, bare: false, folded: false, heads: [], notifies: false, isOpen: () => false, isShort: false, failed: false, ...body, note: body.note ?? "", rows: drawnOf(part, body.rows) }] : [];
  }

  /** The row of the column that is open beside it. */
  function hereIn([group]) {
    const rows = (group?.rows ?? []).filter((row) => !row.header && !row.naming);
    const here = rows.find(({ isHere }) => isHere);
    if (here || state.center?.path) return here;
    return rows.find(({ id, channel }) => id === state.channel || channel === state.channel) ?? rows.filter((row) => !row.apart && group.isOpen(row)).at(-1);
  }

  function groupOf(ids, now, visible, naming, isAlone = false) {
    const all = ids.map((id) => byId(parts.all(), id));
    const front = byId(all, frontOf(ids, now));
    const titled = !now.links.includes(front.id);
    const isList = titled && hasBody(front);
    const mayBeBare = isAlone && titled && isList && ids.length === 1 && parts.carried()?.id !== front.id;
    const isKept = naming !== front.id && (!isList || Boolean(now.folded[front.id]));
    const bodies = new Map(all.map((part) => [part.id, bodyOf(part, visible && part === front && (mayBeBare || !isKept))]));
    const body = bodies.get(front.id);
    const bare = mayBeBare && body.rows.length > 0; // without a title it cannot be folded, and without rows the title is all that there is of it
    const isShut = !bare && isKept;
    const isBare = isList && naming !== front.id && !body.rows.length && !body.note; // there is nothing to unfold
    const can = isList && !isBare;
    const folded = isShut || isBare;
    const heads = all.map((part) => {
      const isFront = part === front;
      const { id, title, icon, view: path } = part;
      const shuts = isFront && can;
      const opens = isFront && !can && !isBare;
      const says = opens ? "opens it" : !isFront ? "shows it" : isBare ? "is empty" : folded ? "unfolds it" : "folds it";
      return {
        id: headOf(id), apart: "part", of: id, name: "", title, icon, front: isFront, tabs: ids.length, says, stays: shuts || !isFront || isBare, folded: shuts ? folded : undefined,
        count: isFront ? body.count : undefined, news: Boolean(bodies.get(id).news) && (!isFront || folded || !body.rows.some(isFresh)), notifies: Boolean(bodies.get(id).notifies) && (!isFront || folded || !body.rows.some((row) => row.notifies)), ...(ids.length === 1 && (path || !titled) && { link: path ?? id }),
        does() {
          if (!isFront) parts.change({ part: id, front: true, ...(now.folded[id] && { folded: false }) });
          else if (can) parts.change({ part: id, folded: !folded });
          else if (opens) view(path ?? id);
        },
      };
    });
    const rows = folded ? [] : drawnOf(front, body.rows);
    if (bare && rows.length) rows[0] = { ...rows[0], leads: front.id };
    return { ids, front: front.id, titled, bare, folded, most: now.rows[front.id], count: body.count, notifies: all.some((part) => bodies.get(part.id).notifies), heads, note: folded ? "" : body.note ?? "", failed: Boolean(body.failed), root: body.root, isShort: !folded && Boolean(body.isShort), rows, isOpen: body.isOpen ?? (() => false) };
  }

  /**
   * The groups of a side, from the top: the `ids` that are together, a row for the title of each one in `heads`, the one in `front`, and its `rows` if it is not `folded`. `most` is how many of them the person wants to see.
   * @param {"left" | "right"} where
   * @param {boolean} visible a view that cannot be seen is not asked for
   */
  function groupsAt(where, visible) {
    const { now, naming } = placesNow();
    return now[where].map((ids) => groupOf(ids, now, visible, naming, now[where].length === 1));
  }

  /** The row that is marked as the open one: the channel itself, or what it is inside of. */
  function openIn(groups) {
    const rows = groups.flatMap((group) => [...group.heads, ...group.rows]);
    const favorite = rows.find((row) => row.apart === "favorite" && row.isHere);
    if (favorite) return favorite;
    const here = !(state.center?.path ?? state.beside) && (rows.find(({ id }) => id === state.channel) ?? groups.flatMap(({ rows: all, isOpen }) => all.filter((row) => !row.header && !row.naming && !row.apart && isOpen(row))).at(-1));
    const center = centerOpen();
    return here || (center && rows.findLast(({ link }) => link === center));
  }

  return {
    groupsAt, openIn, section, groupsIn, hereIn, hasView,
    /** A part as it is without the ones that it is together with, where it is now or where it would go. */
    alone: (id) => groupOf([id], parts.now(), true, undefined),
  };
}
