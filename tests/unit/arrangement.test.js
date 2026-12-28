/** Where the parts of the sidebars are, and the favorites: what a person changes, what is kept, and who sees it. */
import { expect, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { arranged, changeTo, changed, frontOf, isFolded, linksOf, moved, saysOf, sidePartsOf, spotOf, spotsFor } from "../../src/arrangement.js";
import { sidebarsOf } from "../../src/config.js";
import { ask, client, close, createData, createGateway, createGuri, until } from "../setup.js";

const parts = sidePartsOf([{ path: "GET /a", title: "A", icon: "board" }, { path: "GET /b", title: "B", icon: "book" }]).map((one) => ({ ...one, side: one.id === "GET /b" ? "right" : one.side }));
const first = arranged(undefined, parts);
const titleOf = (id) => parts.find((one) => one.id === id).title;

test("at first the views go over the parts of guri, and what somebody wrote by hand never loses or repeats a part", () => {
  expect(first).toEqual({ left: [["GET /a"], ["favorites"], ["channels"], ["direct"]], right: [["GET /b"], ["agents"]], hidden: [], on: [], folded: {}, rows: {} });
  for (const wrong of [null, "x", [], { left: "x", right: [3, ["gone"], null], on: {}, folded: [], rows: "x" }]) expect(arranged(wrong, parts)).toEqual(first);
  expect(arranged({ left: [["direct", "direct"], ["gone", "GET /a"]], right: [["direct"]], hidden: [["channels"]], folded: { direct: 1, gone: true }, rows: { direct: 1, channels: 4 } }, parts))
    .toEqual({ left: [["direct"], ["GET /a"], ["favorites"]], right: [["GET /b"], ["agents"]], hidden: [["channels"]], on: [], folded: {}, rows: { channels: 4 } });
});

test("a part can go to every spot of both sides, and what the gateway does with a change is what the screen showed", () => {
  const places = moved(moved(first, "direct", { side: "left", i: 2, join: true }), "agents", { side: "hidden", i: 0 });
  expect([places.left, places.hidden]).toEqual([[["GET /a"], ["favorites"], ["channels", "direct"]], [["agents"]]]);
  for (const { id } of parts) {
    const spots = spotsFor(places, id);
    for (const spot of [...spots, { side: "hidden", i: 0 }]) expect(changed(places, changeTo(places, id, spot))).toEqual(moved(places, id, spot));
    if (id !== "agents") expect(spots).toContainEqual({ ...spotOf(places, id), ...(id === "direct" || id === "channels" ? { join: true } : {}) });
  }
});

test("a place always has a tab in front, also when it goes", () => {
  const together = moved(moved(first, "direct", { side: "left", i: 2, join: true }), "favorites", { side: "left", i: 1, join: true });
  const ids = ["channels", "direct", "favorites"];
  expect([together.left[1], frontOf(ids, together)]).toEqual([ids, "channels"]);
  const chosen = changed(changed(together, { part: "direct", front: true }), { part: "favorites", front: true });
  expect([chosen.on, frontOf(ids, chosen)]).toEqual([["favorites"], "favorites"]);
  expect(frontOf(["direct", "favorites"], changed(chosen, { part: "channels", side: "right", before: null }))).toBe("favorites");
  const gone = changed(chosen, { part: "favorites", side: "right", before: "agents" });
  expect([frontOf(gone.left[1], gone), gone.right]).toEqual(["channels", [["GET /b"], ["favorites"], ["agents"]]]);
});

test("a list starts unfolded and a view folded, and a spot is said in words", () => {
  expect([isFolded("GET /b", first, true), isFolded("GET /b", first, false), isFolded("direct", changed(first, { part: "direct", folded: true }), false)]).toEqual([true, false, true]);
  expect(changed(changed(first, { part: "direct", rows: 3 }), { part: "direct", rows: null })).toEqual(first);
  const together = moved(first, "channels", { side: "left", i: 1, join: true });
  expect([{ side: "left", i: 0 }, { side: "left", i: 1 }, { side: "left", i: 1, join: true }, { side: "left", i: 2 }, { side: "hidden", i: 0 }].map((spot) => saysOf(together, "direct", spot, titleOf)))
    .toEqual(["above A in the left sidebar", "above Favorites and Channels in the left sidebar", "together with Favorites and 1 more", "at the end of the left sidebar", "hidden"]);
});

test("two screens of a person show the same, nobody else sees it, and two changes at once both stay", async () => {
  const guri = createGateway();
  const [one, two, ana] = [client(guri), client(guri), client(guri)];
  await one.login("emilia");
  await two.login("emilia");
  await ana.login("ana");
  await Promise.all([one, two, ana].map((each) => each.listen()));
  const mine = (screen, name) => screen.of("agent").findLast(({ id }) => id === name)?.sidebars;
  await Promise.all([one.ask("PATCH /sidebars", { part: "direct", side: "right", before: "agents" }), two.ask("PATCH /sidebars", { part: "channels", folded: true })]);
  await until(() => [one, two].every((each) => mine(each, "emilia").places?.folded.channels && mine(each, "emilia").places.right[0][0] === "direct"));
  expect(ana.of("agent").every(({ id, sidebars }) => id === "ana" ? !sidebars.places : !sidebars)).toBe(true);

  const was = mine(one, "emilia").places;
  await one.ask("PUT /sidebars", {});
  await until(() => !mine(two, "emilia").places);
  await one.ask("PUT /sidebars", { places: was });
  await until(() => Boolean(mine(two, "emilia").places));
  expect(mine(two, "emilia").places).toEqual(was);
  for (const wrong of [{ part: "gone", side: "left" }, { part: "direct", side: "top" }, { part: "direct", with: "direct" }, { part: "direct", rows: 1 }, { part: "direct", folded: "yes" }, { favorite: 9999 }]) await expect(one.ask("PATCH /sidebars", wrong)).rejects.toThrow();
  await close(guri);
});

test("the part of a plugin that is off keeps its place", async () => {
  const guri = createGuri();
  const saved = { left: [["GET /gone", "channels"], ["direct"]], right: [["GET /away"]] };
  await ask(guri, "PUT /sidebars", { places: saved });
  await ask(guri, "PATCH /sidebars", { part: "direct", folded: true });
  const { places } = guri.config.sidebars.emilia;
  expect([places.left[0], places.left.find((ids) => ids.includes("channels")), places.right[0], places.folded]).toEqual([["GET /gone"], ["channels"], ["GET /away"], { direct: true }]); // and a view is never a tab
  await ask(guri, "PATCH /sidebars", { part: "GET /gone", with: "channels" });
  expect(guri.config.sidebars.emilia.places).toEqual(places); // and it is refused
  await close(guri);
});

test("any channel can be a favorite, in the order of the person, and one that they cannot see is not told", async () => {
  const guri = createGateway();
  for (const path of ["trip", "trip/hotels"]) guri.create(path, "emilia");
  const ids = ["trip", "trip/hotels", "ana/emilia"].map((path) => guri.channelId(path));
  for (const channel of ids) await ask(guri, "PATCH /channels/:channel", { channel: String(channel), favorite: true });
  const screen = await client(guri).login("emilia");
  const favorites = async () => (await screen.ask("GET /agents")).find(({ id }) => id === "emilia").sidebars.favorites;
  expect(await favorites()).toEqual(ids);
  await ask(guri, "PATCH /channels/:channel", { channel: String(ids[0]), favorite: true });
  await screen.ask("PATCH /sidebars", { favorite: ids[2], before: ids[0] });
  expect(await favorites()).toEqual([ids[2], ids[0], ids[1]]);
  await ask(guri, "PATCH /channels/:channel", { channel: String(ids[0]), favorite: false });
  await screen.ask("PATCH /sidebars", { favorite: ids[0], before: ids[1] });
  expect(await favorites()).toEqual([ids[2], ids[0], ids[1]]);
  await ask(guri, "PATCH /channels/:channel", { channel: String(ids[0]), favorite: false });
  await screen.ask("PATCH /sidebars", { favorite: "@guri", before: null }); // with nothing written to it yet
  expect((await favorites()).at(-1)).toBe(guri.channelId("guri/emilia"));
  await ask(guri, "PATCH /channels/:channel", { channel: "@guri", favorite: false });
  guri.config.sidebars.emilia.favorites.push(9999);
  expect(await favorites()).toEqual([ids[2], ids[1]]);
  await close(guri);
});

test("a change starts from what somebody wrote by hand in the file since it was read", async () => {
  const guri = createGuri();
  const path = join(guri.dir, "config.json");
  const ids = ["one", "two"].map((name) => guri.create(name, "emilia"));
  const write = (mine) => writeFileSync(path, JSON.stringify({ ...JSON.parse(readFileSync(path, "utf8")), sidebars: { emilia: mine } }));
  write({ favorites: [ids[0]], places: { hidden: [["direct"]] } });
  await ask(guri, "PATCH /channels/:channel", { channel: String(ids[1]), favorite: true });
  expect(guri.config.sidebars.emilia.favorites).toEqual(ids);
  write({ places: { hidden: [["direct"]] } });
  await ask(guri, "PATCH /sidebars", { part: "channels", folded: true });
  expect(guri.config.sidebars.emilia.places).toMatchObject({ hidden: [["direct"]], folded: { channels: true } });
  await close(guri);
});

test("favorites that are not a list do not stop guri from opening", async () => {
  const dir = createData();
  writeFileSync(join(dir, "config.json"), JSON.stringify({ defaults: {}, sidebars: { ana: { favorites: 5 } } }));
  const guri = createGuri(dir);
  expect(sidebarsOf(guri.config, "ana").favorites).toEqual([]);
  await close(guri);
});

test("the links are the parts among the views, over the lists", () => {
  const some = [..."abc"].map((id) => ({ id, list: false })).concat([..."FCD"].map((id) => ({ id, list: true })));
  const count = (order) => linksOf([...order].map((id) => [id]), some);
  expect(["abcFCD", "aFbcCD", "abCcFD", "aCbcFD", "aFbCcD", "FabcCD", "FCD", "abc"].map(count)).toEqual([3, 4, 2, 4, 3, 4, 0, 3]);
  expect(linksOf([["a"], ["b", "c"], ["C"]], some)).toBe(1);
});
