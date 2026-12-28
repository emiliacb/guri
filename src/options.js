/** What can be done with a row of a sidebar, which createSidebars() makes. Each screen shows the same options its own way. The browser loads this file too. */
import { titleOf, viewOf } from "./view.js";

/** A private conversation has the name of its agent, what a view shows is not a channel, and the name is written in its row, which a chat in its part has no room for. */
export const canRename = ({ view, header, part, name, listed = true }) => !view && !header && !part && listed && (name.startsWith("#") || name.includes("/"));

/** Whether the channel on the screen gets another name. A channel that a view keeps never does, because the view needs its name. */
export const renamesHere = (name, views) => /^#|\//.test(name) && !views.some(({ channel }) => `#${channel}` === name);

/** @returns {(channel: number, isWritten: boolean) => boolean} whether a press on the title of a page changes it. While the page is read it takes two, and a page whose view needs its name says that it keeps it. */
export function createRetitle(app) {
  let last = {};
  return (channel, isWritten) => {
    if (!isWritten) {
      const isSecond = last.channel === channel && Date.now() - last.at < 500;
      last = isSecond ? {} : { channel, at: Date.now() };
      if (!isSecond) return false;
    }
    if (renamesHere(app.placeName(channel), app.views())) return true;
    app.state.notice = "This page keeps its name";
    return false;
  };
}

/**
 * What the field of another name of the channel on the screen asks. A page is read by its title, and its name is in lowercase.
 * @param {(path: string, input: object) => Promise<any>} edit asks the gateway for the change
 */
export function renameOf(app, id, edit) {
  const path = app.placeName(id);
  const title = titleOf(app.views(), path);
  const isPage = title !== path;
  const start = isPage ? title : path.split("/").at(-1).replace(/^[@#]/, "");
  const save = async (text) => (isPage ? text.toLowerCase() === start.toLowerCase() : text === start) || edit("PATCH /channels/:channel", { channel: id, name: isPage ? text.toLowerCase() : text });
  return { id, start, hint: "new name", save };
}

/**
 * The options that there are, without the groups that have none.
 * @typedef {{ title: string, is?: string, key?: string, checked?: boolean, inside?: Option[], run?: () => void }} Option with `inside`, one of those is the one that it has now. `is` names the ones that a screen can do its own way
 * @param {(Option | false | undefined)[][]} groups
 * @returns {Option[][]}
 */
export const inGroups = (groups) => groups.map((group) => group.filter(Boolean)).filter((group) => group.length);

/**
 * The places where one of a list that the person orders can go, by the names of the ones beside it.
 * @param {{ name: string }[]} list
 * @param {number} at the one that moves
 * @param {(step: 1 | -1) => void} move
 */
export const movesIn = (list, at, move) => [
  ...(list[at - 1] ? [{ title: `Before ${list[at - 1].name}`, run: () => move(-1) }] : []),
  ...(list[at + 1] ? [{ title: `After ${list[at + 1].name}`, run: () => move(1) }] : []),
];

/**
 * The ones of the channel on the screen. A page and a chat get another name only there.
 * @param {Option[][]} groups all the ones that it has
 * @param {{ name: string, views: any[], rename?: () => void }} on `rename` opens the field of its name, for who can change it, and a page gets one inside from its own row
 * @returns {Option[][]}
 */
export function optionsHere(groups, { name, views, rename }) {
  const taken = ["open", "rename", ...(viewOf(views, name)?.kind === "pages" ? ["create"] : [])];
  const here = groups.map((group) => group.filter(({ is }) => !taken.includes(is)));
  const last = here.at(-1);
  const at = last?.findIndex(({ is }) => ["changes", "archive", "leave"].includes(is)) ?? -1;
  if (rename && renamesHere(name, views)) last?.splice(at < 0 ? last.length : at, 0, { title: "Rename", is: "rename", run: rename });
  return inGroups(here);
}
