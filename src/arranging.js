/** What each person chose for their sidebars, in config.json: where the parts are, as arrangement.js says, and their favorites, as favorites.js says. */
import { LEAST_ROWS, PLACES, arranged, changed, joins, sidePartsOf, withOff } from "./arrangement.js";
import { viewWith } from "./favorites.js";
import { setSidebars, sidebarsOf } from "./config.js";
import { Fatal } from "./guri.js";

const MOST = 20_000; // characters of what one person can keep
const LONGEST = 500; // of a favorite

function check(isRight, says) { if (!isRight) throw new Fatal(says, 400); }

/** Puts something among the favorites of a person, before another one or at the end, or takes it out. */
export function setFavorite(guri, person, favorite, isOne, before) {
  guri.readConfig(); // somebody can have changed the file by hand since then
  const { favorites } = sidebarsOf(guri.config, person);
  const rest = favorites.filter((one) => one !== favorite);
  const at = rest.indexOf(before);
  if (isOne && before === undefined && favorites.includes(favorite)) return;
  setSidebars(guri, person, { favorites: isOne ? rest.toSpliced(at < 0 ? rest.length : at, 0, favorite) : rest });
}

const partsFor = (guri, saved) => withOff(saved, sidePartsOf(guri.views()));

function keep(guri, person, places) {
  if (JSON.stringify(places ?? "").length > MOST) throw new Fatal("that is too long", 400);
  setSidebars(guri, person, { places });
}

/** The paths of the sidebars, which settingsPaths() adds to its own. */
export const arrangingPaths = (guri, { channelOf, needPlace, personOf }) => ({
  "PATCH /sidebars": {
    by: "guest", params: ["part?", "side?", "before?", "with?", "link?", "front?", "folded?", "rows?"],
    help: "change a part of your sidebars. part is the path of a view, favorites, channels, direct or agents. side is left, right or hidden, and before the part that it goes over, or null for the end. link is true to be the last of the links that go first at the left, when before is the first list or null. with is the part that it is a tab with, and no view or link is one, front puts its tab in front, folded is true or false, and rows how many are seen, or null for all",
    run(change, { person }) {
      guri.readConfig();
      const saved = sidebarsOf(guri.config, person).places;
      const parts = partsFor(guri, saved);
      const places = arranged(saved, parts);
      const { part, side, before, with: near, link, front, folded, rows } = change;
      const isPart = (id) => parts.some((one) => one.id === id);
      if (!isPart(part)) throw new Fatal(`there is no part called ${part}`, 404);
      check(side === undefined || PLACES.includes(side), "side is left, right or hidden");
      check(near === undefined || (isPart(near) && near !== part && joins(part, [near]) && !places.links.includes(near)), "with is another part, which is not a link, and none of the two is a view");
      check(before === undefined || before === null || typeof before === "string", "before is another part, or null");
      check([link, front, folded].every((one) => one === undefined || typeof one === "boolean"), "link, front and folded are true or false");
      check(rows === undefined || rows === null || (Number.isInteger(rows) && rows >= LEAST_ROWS), `rows is a whole number from ${LEAST_ROWS}, or null`);
      keep(guri, person, changed(places, { part, side, before, with: near, link, front, folded, rows }));
      return {};
    },
  },
  "PUT /sidebars": {
    by: "guest", params: ["places?"], help: "put all the parts of your sidebars at once, as your row of GET /agents has them in sidebars.places. Its links says which parts of the left are links, and without it, or without places, they are as at first. Your favorites stay",
    run({ places }, { person }) {
      check(places == null || (typeof places === "object" && !Array.isArray(places)), "places is an object, or null");
      keep(guri, person, places && arranged(places, partsFor(guri, places)));
      return {};
    },
  },
  "PUT /usual": {
    by: "guest", params: ["channel?"], help: "choose where what you write while no conversation is open goes, if you choose no other place for it. Without a channel you choose each time, as at first",
    run({ channel }, who) { setSidebars(guri, who.person, { usual: channel ? needPlace(channelOf(channel, who)) : undefined }); },
  },
  "PATCH /favorites": {
    by: "guest bot", params: ["favorite", "before?", "out?"],
    help: "put something in your favorites, order it or take it out. favorite is a channel, or a row of a view as the path of the view and the id of the row, like GET /files folder 12. before is another favorite, which it goes over, or null for the end: without it, one that is there stays where it is. With out true it leaves them",
    call: "{favorite, before?, out?}: puts a channel in the Favorites of the person who asks, before another one of them or at the end, and with out true takes it out.",
    run({ favorite, before, out }, who) {
      const person = personOf(who);
      check([undefined, null, "", true, false].includes(out), "out is true or false");
      const read = (given) => {
        const view = viewWith(guri.views(), given);
        if (!view) return needPlace(channelOf(String(given ?? ""), who));
        if (!guri.can({ person }, guri.paths.get(view.path).by)) throw new Fatal(`you cannot see ${view.title}`, 403);
        check(given.length <= LONGEST, "that is too long");
        return given;
      };
      setFavorite(guri, person, read(favorite), !out, before == null ? before : read(before));
      return {};
    },
  },
});
