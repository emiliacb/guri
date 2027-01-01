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
  await key("main+k");
  await until(() => desktop.focus() === "searched");
  await write("@from:@emilia museums");
  await sees("of Lisbon");
  expect([pieces(), text("searched")]).toEqual([["Remove from:@Emilia"], "museums"]);
  const marked = desktop.nodes().flatMap((node) => node.runs ?? []).filter((run) => run.fill).map((run) => run.s);
  expect(marked).toContain("museums");
  await press("Remove from:@Emilia");
  expect([pieces(), text("searched")]).toEqual([[], "museums"]);
  await desktop.hear({ typed: "searched", text: "from:ana ", before: 9, n: 50 });
  await until(() => pieces().length === 1 && text("searched") === "");
  await key("backspace");
  await until(() => !pieces().length);
  expect(shown()).toContain("sales");
  await key("escape");
});

test("a click outside closes the words that fit until something is typed, and the field keeps the keys", async () => {
  const has = (key) => desktop.nodes().some((node) => node.key === key);
  await write("#sa");
  await until(() => has("words"));
  await desktop.hear({ act: desktop.nodes().find((node) => node.key === "away").rest });
  await until(() => !has("words"));
  expect([has("away"), desktop.focus()]).toEqual([false, "draft"]);
  await write("l");
  await until(() => has("words"));
  await desktop.hear({ typed: "draft", text: "", before: 0, n: 90 });
  await until(() => !has("words"));
});

test("the button and the field say Search, and what is not found says so and can be created", async () => {
  const button = () => desktop.nodes().find((node) => node.key === "search");
  expect(button().label).toBe("Search…");
  await key("main+k");
  await until(() => desktop.focus() === "searched");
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
  await key("main+k");
  await sees("where to go when it rains");
  expect(pieces()).toEqual(["Remove in:wiki"]);
  await press("Remove in:wiki");
  await sees("from:");
  await write("fr");
  await key("tab");
  await until(() => text("searched") === "from:");
  await key("escape");
});
