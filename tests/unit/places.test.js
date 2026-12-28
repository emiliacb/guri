import { expect, test } from "bun:test";
import { isPath, readPlace, startOfPlace, writePlace } from "../../src/places.js";
import { createSeeker } from "../../src/seek.js";
import { wordsFor } from "../../src/words.js";
import { client, close, createGateway, createGuri, lastRead, provider, say, settle } from "../setup.js";

test("a text that is only a place is read without its quotes", () => {
  const places = {
    "#terminal": "#terminal", "@guri": "@guri", "#terminal/new_trip": "#terminal/new_trip",
    "#terminal/'new trip'": "#terminal/new trip", '#terminal/"new trip"': "#terminal/new trip", '#"new trip"/x': "#new trip/x", "@guri/'my trip'/\"a b\"": "@guri/my trip/a b",
    "@guri's": "@guri's", // the gateway says what is wrong with it
  };
  for (const [text, place] of Object.entries(places)) expect([text, readPlace(text)]).toEqual([text, place]);
});

test("a text with something else is a message", () => {
  for (const text of ["hello", "#", "@", "", "#terminal hello", "@guri do it", "@guri's idea", "#terminal/'new trip' hello", "#terminal/'new trip'x y", "#terminal don't", "a #terminal", "#terminal\nx", "#a/ b"]) expect([text, readPlace(text)]).toEqual([text, undefined]);
});

test("a quote that is not closed is an error", () => {
  for (const text of ["#terminal/'new trip", '#terminal/"new trip', "#'new", "@guri/'", "#terminal/\"it's", "#'a b'/'c"]) expect(() => readPlace(text), text).toThrow("a quote is not closed");
});

test("a name is written with quotes only where it has spaces, and read again as it was", () => {
  const written = { "#terminal/trip": "#terminal/trip", "#new trip/x/a b c": "#'new trip'/x/'a b c'", "@guri/my trip": "@guri/'my trip'" };
  for (const [name, text] of Object.entries(written)) expect([writePlace(name), readPlace(text)]).toEqual([text, name]);
});

test("the start of a place is known also in the middle of a quote", () => {
  expect(startOfPlace("#")).toEqual({ name: "#", open: false });
  expect(startOfPlace("#terminal/")).toEqual({ name: "#terminal/", open: false });
  expect(startOfPlace("#terminal/'new t")).toEqual({ name: "#terminal/new t", open: true });
  expect(startOfPlace("#'new trip'/")).toEqual({ name: "#new trip/", open: false });
  for (const text of ["", "hello", "#a b", "hi @gu"]) expect(startOfPlace(text)).toBeUndefined();
});

test("a channel can have single spaces inside its name, and an agent cannot", () => {
  const guri = createGuri();
  const id = guri.create("terminal/new trip", "emilia");
  expect(guri.channelPath(guri.channelId("guri/emilia/my trip"))).toBe("guri/emilia/my trip");
  expect(guri.enter("#terminal/new trip", "emilia")).toBe(id);
  for (const name of [" a", "a ", "a  b", "a\tb", "a\nb", "'a b'", 'a"b', "A b"]) {
    expect(() => guri.create(`terminal/${name}`, "emilia"), name).toThrow("is not a valid channel. A name can only have lowercase");
    expect(() => guri.rename(id, name), name).toThrow("a name can only have lowercase");
  }
  guri.config.channels["terminal/new trip"] = { effort: "high" };
  guri.saveConfig(guri.config);
  guri.rename(id, "old trip");
  expect([guri.channelPath(id), guri.setting("effort", "terminal/old trip/x")]).toEqual(["terminal/old trip", "high"]);
  expect(() => guri.saveAgent({ name: "new agent", model: null, password: null })).toThrow("the name of an agent");
  close(guri);
});

const APART = "an\u{303}o"; // an ñ of two characters, as a Mac writes the names of its files
const ONE = "a\u{f1}o";

test("a name can have accents and ñ, always written in the same way", () => {
  const guri = createGuri();
  const id = guri.create(`terminal/${APART}`, "emilia");
  expect(guri.channelPath(id)).toBe(`terminal/${ONE}`);
  for (const target of [`#terminal/${ONE}`, `terminal/${APART}`]) expect(guri.enter(target, "emilia")).toBe(id);
  expect(() => guri.create(`terminal/${ONE}`, "emilia")).toThrow("already exists");
  expect(guri.create("terminal/ano", "emilia")).not.toBe(id);
  guri.rename(id, "reunio\u{301}n");
  expect(guri.channelPath(id)).toBe("terminal/reunión");
  expect(readPlace(`#terminal/${APART}`)).toBe(`#terminal/${ONE}`);
  for (const name of ["Ñandú", "año\u{301}\u{301}", "аno", "日本", "😀", "a×b", "ª", "admın", "ȷose", "ĸiosk", "ſales", "ẛales"]) expect(isPath(name), name).toBe(false);
  for (const name of ["çedilla", "straße", "łódź", "über alles", "ế"]) expect(isPath(name), name).toBe(true);
  expect(() => guri.saveAgent({ name: "josé", model: null, password: null })).toThrow("the name of an agent");
  close(guri);
});

test("a channel is private also if config.json has its name with other characters", () => {
  const guri = createGuri();
  const id = guri.create(ONE, "emilia");
  guri.saveConfig({ ...guri.config, channels: { ...guri.config.channels, [APART]: { private: true } } });
  guri.readConfig();
  expect(guri.isPrivate(ONE)).toBe(true);
  expect(() => guri.join(ONE, "ana")).toThrow("is private");
  guri.rename(id, "plan");
  expect(guri.isPrivate("plan")).toBe(true);
  close(guri);
});

test("a name is found with its accents and without them", () => {
  const places = ["#ano", "#reunión", "#terminal"].map((name, id) => ({ id, name }));
  const app = { state: {}, me: () => ({ name: "emilia" }), can: () => true, places: () => places, agents: () => [{ name: "guri", model: "one" }], commands: () => [], views: () => [], work: () => undefined, titleOf: () => "", placeName: () => "", call: async () => [] };
  const seeker = createSeeker({ app, go() {}, redraw() {} });
  seeker.open("");
  const found = (text) => { seeker.type(text); return seeker.drawer().items.filter(({ header }) => !header).map(({ title }) => title); };
  expect([found("reunion"), found("REUNIÓN"), found(APART)]).toEqual([["#reunión", "Create #reunion"], ["#reunión"], ["#ano", `Create #${ONE}`]]);
  expect([found("日本"), found("@guri/Trip"), found("@guri/поход")]).toEqual([[], ["Create @Guri/trip"], []]);
  expect(wordsFor(app, { text: () => "#reunio", before: () => "#reunio" }).items.map(({ word }) => word)).toEqual(["#reunión"]);
});

test("an agent goes before what is inside it, also while its name is half written and when a chat inside needs the person", () => {
  const places = ["#guri-notes/x", "@guri/a", "@guri/b/c", "@guri", "#guri-notes"].map((name, id) => ({ id, name, ...(name === "@guri/a" && { progress: { state: "needs" } }) }));
  const app = { state: {}, me: () => ({ name: "emilia" }), can: () => true, places: () => places, agents: () => [{ name: "guri", model: "one" }], commands: () => [], views: () => [], work: () => undefined, titleOf: () => "", placeName: () => "" };
  const seeker = createSeeker({ app, go() {}, redraw() {} });
  seeker.open("");
  for (const text of ["@gu", "@guri", "@GURI"]) {
    seeker.type(text);
    expect(seeker.drawer().items.map(({ title }) => title).filter((title) => title[0] === "@")).toEqual(["@Guri", "@Guri/a", "@Guri/b/c"]);
    expect(wordsFor(app, { text: () => text, before: () => text }).items.map(({ word }) => word)).toEqual(["@Guri", "@Guri/a", "@Guri/b/c"]);
  }
});

test("what is inside a channel is found with what is archived, and without the pages", () => {
  const places = ["#sales", "#sales/may", "#sales/old", "#sales/notes", "#sales/notes/old page", "#zoo/old"].map((name, id) => ({ id, name, ...(name === "#sales/old" && { progress: { state: "archived" } }), ...(name.endsWith("page") && { status: "archived" }) }));
  const app = { state: {}, me: () => ({ name: "emilia" }), can: () => true, places: () => places, agents: () => [], commands: () => [], views: () => [{ path: "GET /wiki", title: "Wiki", kind: "pages", channel: "sales/notes" }], work: () => undefined, titleOf: () => "", placeName: (id) => places[id].name };
  const seeker = createSeeker({ app, go() {}, redraw() {} });
  seeker.openInside(0);
  expect(seeker.drawer().items.map(({ title }) => title)).toEqual(["may", "old"]);
  seeker.type("OLD");
  expect(seeker.drawer().items.map(({ title }) => title)).toEqual(["old"]);
});

test("the routes and the bots use a name with spaces as it is", async () => {
  const guri = createGateway();
  const emilia = await client(guri).login("emilia");
  const { join } = await emilia.ask("POST /channels", { channel: "#new trip" });
  expect(await emilia.ask(`GET /channels/${encodeURIComponent("#new trip")}`)).toEqual({ join });
  await emilia.ask(`PATCH /channels/${encodeURIComponent("new trip")}`, { goal: "rest" });
  provider.answers = [[
    ["call", { path: "PATCH /channels/:channel", input: '{"channel":"new trip","description":"by the sea"}' }],
    ["call", { path: "POST /channels", input: '{"channel":"new trip/the hotel","goal":"it is booked"}' }],
    ["read", { channel: "new trip" }],
  ], "done"];
  await say(guri, "@guri plan it", "new trip");
  await settle(guri);
  expect(guri.channelRows().find(({ id }) => id === join)).toMatchObject({ goal: "rest", description: "by the sea" });
  expect(lastRead()).toContain("Created new trip/the hotel.");
  expect(lastRead()).toContain("[emilia in new trip, ");
  guri.close();
});
