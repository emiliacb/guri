/** Search with its operators, in the window. */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { createDesktop } from "../desktop.js";
import { createGateway, until } from "../setup.js";

const guri = createGateway();
const desktop = createDesktop(guri);
const { key, press, sees, shown, text, write } = desktop;
const pieces = () => desktop.nodes().filter((node) => node.key?.startsWith("piece ")).map((node) => node.label);

beforeAll(async () => {
  guri.create("sales", "emilia");
  guri.dispatch({ channel: guri.channelId("sales"), author: "emilia", content: { text: "the museums of Lisbon" } });
  await desktop.open();
  await desktop.login();
  await sees("sales");
});
afterAll(() => desktop.stop());

test("an operator becomes a piece, the words are marked, and Backspace takes it away", async () => {
  await key("cmd+k");
  await until(() => desktop.focus() === "find");
  await write("@from:@emilia museums");
  await sees("of Lisbon");
  expect([pieces(), text("find")]).toEqual([["Remove from:@Emilia"], "museums"]);
  const anchor = () => desktop.nodes().find((node) => node.key === "finder").over;
  expect(anchor().key).toBe("search"); // it does not move when a piece is made
  const marked = desktop.nodes().flatMap((node) => node.runs ?? []).filter((run) => run.fill).map((run) => run.s);
  expect(marked).toContain("museums");
  await press("Remove from:@Emilia");
  expect([pieces(), text("find")]).toEqual([[], "museums"]);
  await desktop.hear({ typed: "find", text: "from:ana ", before: 9, n: 50 });
  await until(() => pieces().length === 1 && text("find") === "");
  await key("backspace");
  await until(() => !pieces().length);
  expect(shown()).toContain("sales");
  await key("escape");
});

test("the button and the field say Search, and what is not found says so and can be created", async () => {
  const button = () => desktop.nodes().find((node) => node.key === "search");
  expect(button().label).toBe("Search…");
  await key("cmd+k");
  await until(() => desktop.focus() === "find");
  await write("zzz");
  await sees("No results");
  await sees("Create #zzz");
  await key("escape");
});

test("with the wiki open, Search has only its pages until in:wiki is taken away", async () => {
  await guri.call("POST /wiki/pages", { name: "museums", text: "where to go when it rains" }, { person: "emilia" });
  await press("Wiki");
  await sees("Museums");
  await press(desktop.nodes().findLast(({ label, do: does }) => label === "Wiki" && does).key); // the page, below the title of its part
  await sees("Edited lately");
  await key("cmd+k");
  await sees("where to go when it rains");
  expect(pieces()).toEqual(["Remove in:wiki"]);
  await press("Remove in:wiki");
  await sees("from:");
  await write("fr");
  await key("tab");
  await until(() => text("find") === "from:");
  await key("escape");
});
