/** What each part of the sidebars shows, as rows. What is done with them is in sidebar.js. The browser loads this file too. */
import { changed, frontOf, linksOf } from "./arrangement.js";
import { pageRows } from "./pages.js";
import { byId, channelIn, titleOf, viewOf } from "./view.js";

export const headOf = (id) => `part ${id}`;
/** Whether a row says that it has something new. A chat with an agent says it by its state, and the rest by the messages that nobody read, also in what it hides. */
const isFresh = ({ part, news, unseen, unfolded }) => Boolean(part && part !== "chat" ? news : unseen > 0 || (news && !unfolded));
const WHOSE = "whose work"; // the id of the row that chooses the agent

/**
 * @param {object} options what createSidebars() has
 * @param {any} options.app
 * @param {any} options.parts what createParts() gives
 * @param {(kind: "channels" | "direct") => any} options.channels their items, as tree() takes them
 * @param {(items: any[], isOpen: (item: any) => boolean) => any[]} options.tree
 * @param {() => { tabs: any[], rows: any[], note: string }} options.work
 * @param {(one: any) => boolean} options.isNew
 * @param {(place: any) => boolean} options.isChat whether it is with the work of the agents, and so not with the conversations
 * @param {(chat: any) => boolean} options.calls whether one of those has something for the person
 * @param {(channel: number) => void} options.go
 * @param {(path: string) => void} options.view
 * @param {(list: { title: string, rows: any[] }) => void} options.seek opens the field that finds one of some rows
 * @param {any} [options.pages]
 * @param {() => string | undefined} [options.renaming] the part of the channel that gets another name, if no side shows it
 * @param {() => boolean} options.isOver whether a row is carried over Favorites
 * @param {() => boolean} options.isCarrying whether the person has something that can go to Favorites
 * @param {() => string | undefined} options.centerOpen the path of the view that is in the center
 */
export function createLists({ app, parts, channels, tree, work, isNew, isChat, calls, go, view, seek, pages, renaming = () => undefined, isOver, isCarrying, centerOpen }) {
  const { state } = app;

  /** What opens a favorite: a conversation, a chat or a page. */
  function favorites() {
    const rows = (app.me().sidebars?.favorites ?? []).map((id) => byId(app.places(), id)).filter(Boolean).map((place) => {
      const view = viewOf(app.views(), place.name);
      return { ...place, id: `favorite ${place.id}`, channel: place.id, apart: "favorite", ...(view && { icon: view.icon ?? "" }), title: titleOf(app.views(), place.name), unseen: app.unseen(place.id), says: "opens it", does() {
        go(place.id);
        state.favorite = place.id; // the row that was opened is the one that is marked
      } };
    });
    return { rows, note: rows.length ? "" : isCarrying() ? "Leave it here" : "Drag here what you use the most", count: rows.length, news: rows.some(({ unseen }) => unseen > 0) };
  }

  function conversations(kind) {
    const { items, isOpen, isShort, root } = channels(kind);
    const marked = items.map((item) => ({ ...item, failed: app.hasFailed(item.id), unseen: app.unseen(item.id) }));
    return { rows: tree(marked, isOpen), isOpen, isShort, root, count: marked.filter(({ empty, does, header, bottom }) => !empty && !does && !header && !bottom).length, news: marked.some(isNew) };
  }

  function agents() {
    const { tabs, rows, note, isOpen } = work();
    const bar = { id: WHOSE, apart: "whose", name: "", title: "Whose work", tabs, stays: true, does() {} };
    return { rows: tabs.length > 1 ? [bar, ...rows] : rows, all: app.places().filter(isChat).map((one) => ({ ...one, title: titleOf(app.views(), one.name) })), note, isOpen, count: app.places().filter(isChat).filter(({ progress }) => !["done", "archived"].includes(progress?.state)).length, news: app.places().some((one) => isChat(one) && calls(one)) };
  }

  function pagesOf(part, visible) {
    const { pages: all = [], loaded, error } = app.view(part.view, visible);
    const rows = pageRows(app, { top: headOf(part.id), pages: [undefined, ...all], naming: pages.naming() })
      .map((row) => row.id === null ? { ...row, id: `home ${part.id}`, empty: true, says: "opens it", does: () => view(part.view) } : row); // the first page, before somebody opens the wiki
    return { rows, count: all.length, note: error || (loaded ? "" : "…"), failed: Boolean(error) };
  }

  /** The rows of a view, or the few that it gives for a sidebar. Their ids are of the view, and can be the ones of a channel too. */
  function listOf({ id: part, view: path, short }, visible) {
    if (!short) return { rows: [] };
    const { items, loaded, error } = app.view(short, visible);
    const idOf = (id) => id === undefined ? undefined : `${part} ${id}`;
    const opened = items.map(channelIn);
    const marked = items.map((item, i) => ({
      ...item, id: idOf(item.id), parent: item.parent === undefined && item.status ? `/${item.status}/${part}` : idOf(item.parent), view: short, failed: app.hasFailed(opened[i]), unseen: opened.indexOf(opened[i]) === i ? app.unseen(opened[i]) : 0,
      ...(!item.actions.length && { view: undefined, listed: path, empty: true, text: String(item.count ?? item.text ?? ""), count: undefined, says: "opens it", does: () => view(path) }),
    }));
    const heads = [...Map.groupBy(marked.filter(({ parent }) => String(parent).startsWith("/")), ({ parent }) => parent)]
      .map(([id, { length: count, 0: { status: title } }]) => ({ id, name: "", title, header: true, view: short, folded: Boolean(state.folded[id.slice(1)]), count }));
    return { rows: tree([...marked, ...heads], () => false), count: short === path ? items.filter(({ status }) => !status).length : undefined, note: error || (items.length ? "" : loaded ? "Nothing here yet" : "…"), failed: Boolean(error) };
  }

  const isNewIn = (path) => app.places().some((one) => isNew(one) && viewOf(app.views(), one.name)?.path === path);
  function bodyOf(part, visible) {
    const own = { favorites, agents, channels: () => conversations("channels"), direct: () => conversations("direct") }[part.id];
    if (own) return own();
    return { ...(part.kind === "pages" ? pagesOf(part, visible) : listOf(part, visible)), news: isNewIn(part.view) };
  }

  /** A view that has nothing short to list is only its title. */
  const hasBody = (part) => part.list || part.kind === "pages" || Boolean(part.short);

  /** The page or the channel that gets a name has to be seen, also when the person hid its part or another tab is in front of it. */
  function placesNow() {
    const now = isOver() ? changed(parts.now(), { part: "favorites", front: true, folded: false }) : parts.now();
    const naming = (pages?.naming() && parts.all().find(({ kind }) => kind === "pages")?.id) || renaming();
    return { naming, now: naming ? changed(now, { part: naming, front: true, ...(now.hidden.flat().includes(naming) && { side: "left", before: null }) }) : now };
  }

  function groupOf(ids, now, visible, naming, { isLink = false, isAlone = false } = {}) {
    const all = ids.map((id) => byId(parts.all(), id));
    const front = byId(all, frontOf(ids, now));
    const titled = ids.length > 1 || !isLink;
    const isList = titled && hasBody(front);
    const mayBeBare = isAlone && isList && ids.length === 1 && parts.carried()?.id !== front.id;
    const isKept = naming !== front.id && (!isList || now.folded[front.id]);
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
        count: isFront ? body.count : undefined, news: Boolean(bodies.get(id).news) && (!isFront || folded || !body.rows.some(isFresh)), ...(ids.length === 1 && path && { link: path }),
        does() {
          if (!isFront) parts.change({ part: id, front: true, ...(now.folded[id] && { folded: false }) });
          else if (can) parts.change({ part: id, folded: !folded });
          else if (opens) path ? view(path) : seek({ title, rows: body.all ?? body.rows });
        },
      };
    });
    const seen = folded ? [] : titled ? body.rows : body.rows.filter((row) => row.naming); // a link has below it only the name that is being written
    const step = Math.min(...seen.map(({ depth = 0 }) => depth));
    const rows = seen.map((row) => ({ ...row, depth: (row.depth ?? 0) - step, fresh: isFresh(row), ...(front.view && { icon: front.icon ?? "" }) }));
    if (bare && rows.length) rows[0] = { ...rows[0], leads: front.id };
    return { ids, front: front.id, titled, bare, folded, most: now.rows[front.id], count: body.count, news: all.some((part) => bodies.get(part.id).news), heads, note: folded ? "" : body.note ?? "", failed: Boolean(body.failed), root: body.root, isShort: !folded && Boolean(body.isShort), rows, isOpen: body.isOpen ?? (() => false) };
  }

  /**
   * The groups of a side, from the top: the `ids` that are together, a row for the title of each one in `heads`, the one in `front`, and its `rows` if it is not `folded`. `most` is how many of them the person wants to see.
   * @param {"left" | "right"} where
   * @param {boolean} visible a view that cannot be seen is not asked for
   */
  function groupsAt(where, visible) {
    const { now, naming } = placesNow();
    const links = where === "left" ? linksOf(now.left, parts.all()) : 0;
    const isUnused = (ids, i) => where === "left" && i === links && ids.length === 1 && ids[0] === "favorites" && !isCarrying() && !favorites().rows.length; // empty, and where it is at first
    const seen = now[where].filter((ids, i) => !isUnused(ids, i));
    return seen.map((ids) => groupOf(ids, now, visible, naming, { isLink: now[where].indexOf(ids) < links, isAlone: seen.length === 1 }));
  }

  /** The row that is marked as the open one: the favorite that was opened, or the channel itself, or what it is inside of. `others` gives the groups of the other side, where the favorite, or its channel, can be the one that is marked. */
  function openIn(groups, others) {
    const rows = groups.flatMap((group) => [...group.heads, ...group.rows]);
    const isFavorite = ({ apart, channel }) => apart === "favorite" && channel === state.channel;
    const isThere = (check) => others().some((group) => group.rows.some(check));
    const favorite = rows.find(isFavorite);
    const isByFavorite = !state.center && !state.beside && state.favorite === state.channel;
    if (favorite && isByFavorite) return favorite;
    const center = centerOpen();
    if (center) return rows.findLast((row) => row.link === center || (row.apart === "page" && row.id === state.channel));
    if (isByFavorite && isThere(isFavorite)) return undefined;
    return rows.find(({ id }) => id === state.channel) ?? groups.flatMap(({ rows: all, isOpen }) => all.filter((row) => !row.header && !row.naming && !row.apart && isOpen(row))).at(-1) ?? (favorite && !isThere(({ id }) => id === state.channel) ? favorite : undefined);
  }

  return {
    groupsAt, openIn,
    /** A part as it is when it goes without the ones that it is together with. */
    alone(id) {
      const now = parts.places();
      const isLink = now.left.slice(0, linksOf(now.left, parts.all())).some((ids) => ids.length === 1 && ids[0] === id);
      return groupOf([id], parts.now(), true, undefined, { isLink });
    },
  };
}
