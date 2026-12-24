import { expect, test } from "bun:test";
import { readPlace, startOfPlace, writePlace } from "../../src/places.js";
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
  expect(guri.channelPath(guri.create("@guri/my trip", "emilia"))).toBe("guri/emilia/my trip");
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

test("the routes and the bots use a name with spaces as it is", async () => {
  const guri = createGateway();
  const emilia = await client(guri).login("emilia");
  const { join } = await emilia.ask("POST /channels", { channel: "#new trip" });
  expect(await emilia.ask(`GET /channels/${encodeURIComponent("#new trip")}`)).toEqual({ join });
  await emilia.ask(`PATCH /channels/${encodeURIComponent("new trip")}`, { goal: "rest" });
  provider.answers = [[
    ["call", { path: "PATCH /channels/:channel", input: '{"channel":"new trip","description":"by the sea"}' }],
    ["call", { path: "POST /channels", input: '{"channel":"new trip/the hotel"}' }],
    ["read", { channel: "new trip" }],
  ], "done"];
  await say(guri, "@guri plan it", "new trip");
  await settle(guri);
  expect(guri.channelRows().find(({ id }) => id === join)).toMatchObject({ goal: "rest", description: "by the sea" });
  expect(lastRead()).toContain("Created new trip/the hotel.");
  expect(lastRead()).toContain("[emilia in new trip, ");
  guri.close();
});
