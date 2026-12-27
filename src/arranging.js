/** What each person chose for their sidebars, in config.json: where the parts are, as arrangement.js says, and their favorites, which are channels by id. */
import { LEAST_ROWS, PLACES, arranged, changed, idsIn, sidePartsOf } from "./arrangement.js";
import { setSidebars, sidebarsOf } from "./config.js";
import { Fatal } from "./guri.js";

const MOST = 20_000; // characters of what one person can keep

function check(isRight, says) { if (!isRight) throw new Fatal(says, 400); }

/** Puts a channel among the favorites of a person, before another one or at the end, or takes it out. */
export function setFavorite(guri, person, id, isOne, before) {
  guri.readConfig(); // somebody can have changed the file by hand since then
  const { favorites } = sidebarsOf(guri.config, person);
  const rest = favorites.filter((one) => one !== id);
  const at = rest.indexOf(before);
  if (isOne && before === undefined && favorites.includes(id)) return;
  setSidebars(guri, person, { favorites: isOne ? rest.toSpliced(at < 0 ? rest.length : at, 0, id) : rest });
}

/** The parts of a person, with the ones of a plugin that is off, which keep their place. */
function partsFor(guri, saved) {
  const parts = sidePartsOf(guri.views());
  return [...idsIn(saved).filter(({ id }) => !parts.some((one) => one.id === id)), ...parts];
}

function keep(guri, person, places) {
  if (JSON.stringify(places ?? "").length > MOST) throw new Fatal("that is too long", 400);
  setSidebars(guri, person, { places });
}

/** The paths of the sidebars, which settingsPaths() adds to its own. */
export const arrangingPaths = (guri) => ({
  "PATCH /sidebars": {
    by: "person", params: ["part?", "side?", "before?", "with?", "front?", "folded?", "rows?", "favorite?"],
    help: "change a part of your sidebars, or the order of your favorites. part is the path of a view, favorites, channels, direct or agents. side is left, right or hidden, and before the part that it goes over, or null for the end. with is the part that it is a tab with, front puts its tab in front, folded is true or false, and rows how many are seen, or null for all. favorite is a favorite channel, and then before is another one",
    run({ favorite, ...change }, { person }) {
      guri.readConfig();
      if (favorite !== undefined) {
        const { favorites } = sidebarsOf(guri.config, person);
        if (!favorites.includes(Number(favorite))) throw new Fatal("that is not one of your favorites", 404);
        setFavorite(guri, person, Number(favorite), true, change.before === null ? null : Number(change.before));
        return {};
      }
      const saved = sidebarsOf(guri.config, person).places;
      const parts = partsFor(guri, saved);
      const { part, side, before, with: near, front, folded, rows } = change;
      const isPart = (id) => parts.some((one) => one.id === id);
      if (!isPart(part)) throw new Fatal(`there is no part called ${part}`, 404);
      check(side === undefined || PLACES.includes(side), "side is left, right or hidden");
      check(near === undefined || (isPart(near) && near !== part), "with is another part");
      check(before === undefined || before === null || typeof before === "string", "before is another part, or null");
      check([front, folded].every((one) => one === undefined || typeof one === "boolean"), "front and folded are true or false");
      check(rows === undefined || rows === null || (Number.isInteger(rows) && rows >= LEAST_ROWS), `rows is a whole number from ${LEAST_ROWS}, or null`);
      keep(guri, person, changed(arranged(saved, parts), { part, side, before, with: near, front, folded, rows }));
      return {};
    },
  },
  "PUT /sidebars": {
    by: "person", params: ["places?"], help: "put all the parts of your sidebars at once, as your row of GET /agents has them in sidebars.places. Without places they are as at first. Your favorites stay",
    run({ places }, { person }) {
      keep(guri, person, places && arranged(places, partsFor(guri, places)));
      return {};
    },
  },
});
