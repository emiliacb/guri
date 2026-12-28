/** The first page of a view of pages keeps its address, so another name is only its title, which the message of its text keeps. */
import { Fatal } from "./db.js";
import { NAMES, isPath, whole } from "./places.js";

/** @typedef {import("./guri.js").Guri} Guri */

const pageIn = (guri, id) => guri.find("c.id = ? AND m.content ->> '$.upto' IS NOT NULL", id)[0];

/** The other title of the first page in the channel `root`, if it has one. No other page can be called so: its links would be to two. @param {Guri} guri */
export const titleOfFirst = (guri, root) => guri.exists(root) ? pageIn(guri, guri.channelId(root))?.content.title : undefined;

/** Whether the channel is that one, and then it has the other title. @param {Guri} guri @param {number} id @param {string} wanted @param {string} by */
export function retitle(guri, id, wanted, by) {
  const path = guri.channelPath(id);
  const root = guri.views().find(({ channel, kind }) => kind === "pages" && `${path}/`.startsWith(`${channel}/`))?.channel;
  const name = whole(wanted);
  if (path !== root) {
    if (root && name === titleOfFirst(guri, root)) throw new Fatal(`there is already a page called ${name}`, 409);
    return false;
  }
  if (!isPath(name) || name.includes("/")) throw new Fatal(`a name can only have ${NAMES}`);
  if (guri.channels().some((one) => one.startsWith(`${path}/`) && one.endsWith(`/${name}`))) throw new Fatal(`there is already a page called ${name}`, 409);
  const page = pageIn(guri, id);
  if (page) guri.amend(page, by, { title: name });
  else guri.dispatch({ channel: id, author: by, content: { text: "", upto: 0, quiet: true, title: name } });
  guri.refreshViewOf(path);
  guri.onChange();
  return true;
}

/** The views, each one of pages with the title of its first page as `home`, if it was renamed and `reads` takes its channel. @param {Guri} guri */
export const titledViews = (guri, reads = (_id) => true) => guri.views().map((view) => {
  if (view.kind !== "pages" || !view.channel || !guri.exists(view.channel) || !reads(guri.channelId(view.channel))) return view;
  const home = titleOfFirst(guri, view.channel);
  return home ? { ...view, home } : view;
});
