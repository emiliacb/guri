/** What can be done with a row of a sidebar. Each screen shows the same options its own way. The browser loads this file too. */
import { awayOptions, levelOptions } from "./alerts.js";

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
  return [[{ title: "Open", is: "open", run: on.open }, ...inside], ...task, [{ title: "Notify me of", inside: levelOptions(row, on.alerts) }, ...(away.length ? [{ title: "If I do not see it, tell me", inside: away }] : [])],
    [...(row.task ? [] : [{ title: `New ${row.page ? "page" : "channel"} inside…`, is: "create", run: on.create }]), ...(canRename(row) ? [{ title: "Rename…", is: "rename", run: on.rename }] : []), ...(row.changed ? [{ title: "Changes", is: "changes", run: on.changes }] : [])]].filter((group) => group.length);
}
