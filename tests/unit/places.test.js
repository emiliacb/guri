import { expect, test } from "bun:test";
import { operatorOf, parseQuery, textOf } from "../../src/operators.js";
import { isPath, readPlace, startOfPlace, wrongName, writePlace } from "../../src/places.js";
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
  const written = { "#terminal/trip": "#terminal/trip", "#new trip/x/a b c": "#'new trip'/x/'a b c'", "@guri/my trip": "@guri/'my trip'", "#Q&A/v1.2/Tom's": "#Q&A/v1.2/Tom's", "#Tom's trip": "#\"Tom's trip\"", "#'tis": "#\"'tis\"", '#the "big" one': "#'the \"big\" one'" };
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
  for (const name of [" a", "a ", "a  b", "a\tb", "a\nb"]) {
    expect(() => guri.create(`terminal/${name}`, "emilia"), name).toThrow("is not a valid channel: a name cannot");
    expect(() => guri.rename(id, name), name).toThrow("a name cannot");
  }
  guri.config.channels["terminal/new trip"] = { effort: "high" };
  guri.saveConfig(guri.config);
  guri.rename(id, "old trip");
  expect([guri.channelPath(id), guri.setting("effort", "terminal/old trip/x")]).toEqual(["terminal/old trip", "high"]);
  expect(() => guri.saveAgent({ name: "new agent", model: null, password: null })).toThrow("a user name");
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
  for (const name of ["Ñandú", "año\u{301}\u{301}", "çedilla", "straße", "łódź", "über alles", "ế", "日本", "поход", "ταξίδι", "می\u{200C}خواهم", "😀 fun", "👩\u{200D}💻", "❤\u{FE0F}", "a×b", "ª", "Q&A", "v1.2", "Tom's", 'the "big" one', "C#", "¿Qué?", ".env"]) expect([name, wrongName(name)]).toEqual([name, undefined]);
  const wrong = { "": "empty", "a/b": "/", "аdmin": "mix", "αdmin": "mix", "аα": "mix", "a\u{200B}b": "not seen", "a\u{200D}b": "not seen", "a\u{A0}b": "not seen", "\u{202E}ab": "not seen", "\u{3164}": "not seen", ".": "address", "..": "address", ".12": "deleted", "a]": "who wrote" };
  for (const [name, why] of Object.entries(wrong)) expect(wrongName(name), name).toContain(why);
  expect([isPath("#x"), isPath("@x"), isPath("a/#x"), wrongName("C#", "page"), wrongName("[x]", "status")]).toEqual([false, false, true, expect.stringContaining("links"), undefined]);
  expect(() => guri.saveAgent({ name: "josé", model: null, password: null })).toThrow("a user name");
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
  const app = { state: {}, goesTo() {}, me: () => ({ name: "emilia" }), can: () => true, places: () => places, agents: () => [{ name: "guri", model: "one" }], commands: () => [], views: () => [], work: () => undefined, titleOf: () => "", placeName: () => "", call: async () => [] };
  const seeker = createSeeker({ app, go() {}, redraw() {} });
  seeker.open("");
  const found = (text) => { seeker.type(text); return seeker.drawer().items.filter(({ header }) => !header).map(({ title }) => title); };
  expect([found("reunion"), found("REUNIÓN"), found(APART)]).toEqual([["#reunión", "Create #reunion"], ["#reunión"], ["#ano", `Create #${ONE}`]]);
  expect([found("日本"), found("@guri/Trip"), found("@guri/поход")]).toEqual([["Create #日本"], ["Create @Guri/Trip"], ["Create @Guri/поход"]]);
  expect([found("Terminal"), found("#TERMINAL"), found("tom's"), found("#a/'b c"), found("@guri/admіn")]).toEqual([["#terminal"], ["#terminal"], ["Create #tom's"], ["Create #a/b c"], []]);
  expect(wordsFor(app, { text: () => "#reunio", before: () => "#reunio" }).items.map(({ word }) => word)).toEqual(["#reunión"]);
});

test("an agent goes before what is inside it, also while its name is half written and when a chat inside needs the person", () => {
  const places = ["#guri-notes/x", "@guri/a", "@guri/b/c", "@guri", "#guri-notes"].map((name, id) => ({ id, name, ...(name === "@guri/a" && { progress: { state: "needs" } }) }));
  const app = { state: {}, goesTo() {}, me: () => ({ name: "emilia" }), can: () => true, places: () => places, agents: () => [{ name: "guri", model: "one" }], commands: () => [], views: () => [], work: () => undefined, titleOf: () => "", placeName: () => "" };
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
  const app = { state: {}, goesTo() {}, me: () => ({ name: "emilia" }), can: () => true, places: () => places, agents: () => [], commands: () => [], views: () => [{ path: "GET /wiki", title: "Wiki", kind: "pages", channel: "sales/notes" }], work: () => undefined, titleOf: () => "", placeName: (id) => places[id].name };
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

test("a name is kept as it was written, and with other capitals it is the same place", () => {
  const guri = createGuri();
  const id = guri.create("Sales & Co.", "emilia");
  const inside = guri.create("sales & co./Tom's plan", "emilia");
  expect(guri.channelPath(inside)).toBe("Sales & Co./Tom's plan");
  for (const target of ["#SALES & CO./tom’s PLAN", "sales & co./Tom's plan"]) expect(guri.enter(target, "emilia")).toBe(inside);
  expect(() => guri.create("sales & co.", "emilia")).toThrow("already exists");
  guri.saveConfig(guri.config = { ...guri.config, channels: { "Sales & Co.": { effort: "high", private: true } } });
  guri.rename(id, "SALES & Co.");
  expect(guri.channels()).toEqual(expect.arrayContaining(["SALES & Co.", "SALES & Co./Tom's plan"]));
  expect(guri.config.channels).toEqual({ "SALES & Co.": { effort: "high", private: true } });
  guri.create("shop", "emilia");
  expect(() => guri.rename(id, "Shop")).toThrow("already something called");
  for (const name of ["Guri", "EMILIA"]) expect(() => guri.create(name, "emilia")).toThrow("the name of an agent");
  guri.create("Bruno", "emilia");
  expect(() => guri.saveAgent({ name: "bruno", model: null, password: null })).toThrow("already a channel");
  close(guri);
});

test("what config.json says is of the channel with other capitals too, and nothing makes a private one open", () => {
  const guri = createGuri();
  guri.saveConfig({ ...guri.config, channels: { PLANS: { private: true, effort: "low" } } });
  const id = guri.create("Plans", "emilia");
  expect([guri.isPrivate("Plans"), guri.config.channels]).toEqual([true, { Plans: { private: true } }]);
  guri.saveConfig({ ...guri.config, channels: { plans: { private: true, effort: "low" }, Plans: { effort: "high" } } });
  guri.readConfig();
  expect(guri.config.channels).toEqual({ Plans: { private: true, effort: "high" } });
  expect(() => guri.join("plans", "ana")).toThrow("is private");
  expect(guri.enter("PLANS", "emilia")).toBe(id);
  close(guri);
});

test("two that already differ only in capitals stay two, and nothing of them is lost", async () => {
  const guri = createGuri();
  const [upper, lower] = ["Sales", "sales"].map((path) => guri.channelId(path));
  for (const path of ["Sales", "sales"]) guri.addMember(path, "emilia");
  guri.send("in the first", { channel: "Sales", author: "emilia" });
  guri.send("in the second", { channel: "sales", author: "emilia" });
  expect(["Sales", "sales", "SALES"].map((path) => guri.enter(path, "emilia"))).toEqual([upper, lower, upper]);
  expect(guri.find("c.path = 'sales'").map(({ content }) => content.text)).toEqual(["in the second"]);
  expect(() => guri.rename(lower, "Sales")).toThrow("already something called");
  for (const name of ["Doing", "doing"]) guri.sql("INSERT INTO statuses (name, position) VALUES (?, 5)", name);
  guri.editChannel(lower, { status: "doing" }, "emilia");
  guri.editChannel(upper, { status: "DOING" }, "emilia");
  expect(guri.channelRows().filter(({ status }) => status).map(({ path, status }) => [path, status])).toEqual([["Sales", "Doing"], ["sales", "doing"]]);
  close(guri);
});

test("a name that looks the same as another one is the same place, and is shown as it was written", () => {
  const guri = createGuri();
  const id = guri.create("Files office", "emilia");
  for (const name of ["ﬁles office", "Ｆｉｌｅｓ office", "fıles ofﬁce", "fileſ office"]) {
    expect(guri.enter(`#${name}`, "emilia"), name).toBe(id);
    expect(() => guri.create(name, "emilia"), name).toThrow("already exists");
  }
  expect(guri.channelPath(guri.create("Ｗide ½", "emilia"))).toBe("Ｗide ½");
  const wide = guri.create("a／b", "emilia"); // in one level
  expect([guri.exists("a"), guri.channelPath(guri.create("a", "emilia")), guri.channelPath(guri.create("a/b", "emilia")), guri.channelPath(wide)]).toEqual([false, "a", "a/b", "a／b"]);
  close(guri);
});

test("a channel with a name that JavaScript uses stays private when config.json is read and saved", () => {
  const guri = createGuri();
  for (const name of ["__proto__", "constructor"]) {
    guri.create(name, "emilia");
    guri.saveConfig({ ...guri.config, channels: JSON.parse(`{"${name}":{"private":true}}`) });
    guri.readConfig();
    guri.saveConfig(guri.config);
    guri.readConfig();
    expect(guri.isPrivate(name), name).toBe(true);
    expect(() => guri.join(name, "ana")).toThrow("is private");
  }
  close(guri);
});

test("a status that differs in capitals from a column is that status, and puts a chat in the column", async () => {
  const guri = createGuri();
  guri.sql("INSERT INTO statuses (name, position) VALUES ('Done', 5), ('Archived', 6)");
  const names = () => guri.statuses().map(({ name }) => name);
  guri.editStatus("done", {});
  expect(names()).toEqual(["working", "Done", "Archived"]);
  const channel = guri.create("sales", "emilia");
  guri.editChannel(channel, { status: "done" }, "emilia");
  guri.create("@guri/trip", "emilia", "emilia", "the trip is booked");
  const chat = guri.channelId("guri/emilia/trip");
  await settle(guri);
  guri.editChannel(chat, { status: "done" }, "emilia");
  const statusOf = (id) => guri.channelRows().find((one) => one.id === id).status;
  expect([statusOf(channel), statusOf(chat), guri.chats.rowOf(chat).column, names()]).toEqual(["Done", "Done", "done", ["working", "Done", "Archived"]]);
  guri.editChannel(channel, { status: "archived" }, "emilia");
  expect(statusOf(channel)).toBe("archived");
  close(guri);
});

test("a status is kept as it was written, and with other capitals it is the same one", () => {
  const guri = createGuri();
  const id = guri.create("sales", "emilia");
  const names = () => guri.statuses().map(({ name }) => name);
  for (const name of ["In review & QA", "in REVIEW & qa", "#1", "Listo"]) guri.editStatus(name, {});
  expect(names()).toEqual(["working", "In review & QA", "#1", "Listo"]);
  guri.editChannel(id, { status: "in review & qa" }, "emilia");
  guri.editStatus("LISTO", { rename: "listo" });
  guri.editStatus("in review & qa", { rename: "IN REVIEW & QA" });
  expect([guri.channelRows().find((one) => one.id === id).status, names()]).toEqual(["IN REVIEW & QA", ["working", "IN REVIEW & QA", "#1", "listo"]]);
  expect(() => guri.editStatus("listo", { rename: "In Review & QA" })).toThrow("already a status");
  expect(() => guri.editChannel(id, { status: "Working" }, "emilia")).toThrow("only while");
  for (const name of ["a/b", "x".repeat(31), " a"]) expect(() => guri.editStatus(name, {}), name).toThrow();
  guri.editStatus("Listo", { remove: true });
  expect(names()).not.toContain("listo");
  close(guri);
});

test("a search keeps the apostrophes and the capitals of a place", () => {
  for (const value of ["#Tom's trip", "#C#/Q&A", '#the "big" one', "#terminal/new trip"]) {
    const written = textOf({ name: "in", value });
    expect(operatorOf(written)).toEqual({ name: "in", value });
    expect(parseQuery(`${written} boat`)).toMatchObject({ pieces: [{ name: "in", value }], words: "boat" });
  }
});
