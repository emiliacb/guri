/** What can be done with a row of a sidebar. Each screen shows the same options its own way. The browser loads this file too. */
import { awayOptions, levelOptions } from "./alerts.js";
import { viewOf } from "./view.js";

/** A private conversation has the name of its agent, what a view shows is not a channel, and the name is written in its row, which a task in its part has no room for. */
export const canRename = ({ view, header, part, name, listed = true }) => !view && !header && !part && listed && (name.startsWith("#") || name.includes("/"));

/**
 * @typedef {{ title: string, is?: string, key?: string, checked?: boolean, inside?: Option[], run?: () => void }} Option with `inside`, one of those is the one that it has now. `is` names the ones that a screen can do its own way
 * @param {any} row what sidebar() says of it
 * @param {any} me the row of the person who looks
 * @param {any} on what each option does, by name
 * @returns {Option[][]} in groups
 */
export function optionsOf(row, me, on) {
  const inside = row.more ? [{ title: "See what is inside", is: "inside", run: on.inside }] : [];
  if (row.header) return [[{ title: row.folded ? "Unfold" : "Fold", run: on.open }]];
  if (row.view) return [row.actions.map(({ title, key }, i) => ({ title, key: i ? key : "", run: () => on.action(i) })), inside].filter((group) => group.length);
  const away = awayOptions(me, on.away);
  const task = row.task ? [[...(row.task.state === "working" ? [{ title: "Stop it", is: "stop", run: on.stop }] : []), ...(row.task.state === "done" ? [] : [{ title: "Archive it", is: "archive", run: on.archive }])]].filter((group) => group.length) : [];
  return [[{ title: "Open", is: "open", run: on.open }, ...inside], ...task, [{ title: "Notify me of", is: "alerts", inside: levelOptions(row, on.alerts) }, ...(away.length ? [{ title: "If I do not see it, tell me", is: "away", inside: away }] : [])],
    [...(row.task ? [] : [{ title: `New ${row.page ? "page" : "channel"} inside…`, is: "create", run: on.create }]), ...(canRename(row) ? [{ title: "Rename…", is: "rename", run: on.rename }] : []), ...(row.changed ? [{ title: "Changes", is: "changes", run: on.changes }] : [])]].filter((group) => group.length);
}

/**
 * The ones of the channel on the screen. A page and a task get another name only there. A channel that a view keeps never does, because the view needs its name.
 * @param {Option[][]} groups all the ones that it has
 * @param {{ name: string, views: any[], rename: () => void, create?: boolean }} on `rename` opens the field of its name, and with `create` a page can get one inside
 * @returns {Option[][]}
 */
export function optionsHere(groups, { name, views, rename, create = false }) {
  const isPage = viewOf(views, name)?.kind === "pages";
  const here = groups.map((group) => group.filter(({ is }) => is !== "open" && is !== "rename" && (is !== "create" || create || !isPage)));
  const last = here.at(-1);
  const at = last?.findIndex(({ is }) => is === "changes") ?? -1;
  if (/^#|\//.test(name) && !views.some(({ channel }) => `#${channel}` === name)) last?.splice(at < 0 ? last.length : at, 0, { title: "Rename…", is: "rename", run: rename });
  return here.filter((group) => group.length);
}
