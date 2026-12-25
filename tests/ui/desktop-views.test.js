import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createDesktop } from "../desktop.js";
import { client, createGateway, until } from "../setup.js";

const BOARD = `export const board = () => ({ kind: "board", title: "Jobs", columns: [
  { title: "To do", cards: [{ id: 1, title: "one", text: "the first", agent: "guri", actions: [{ title: "drop", path: "POST /drop", input: { id: 1 }, confirm: "It goes away" }] }] },
  { title: "Doing", cards: [] }, { title: "Done", cards: [{ id: 2, title: "two", actions: [{ title: "drop", path: "POST /drop", input: { id: 2 }, confirm: "It goes away" }] }] }] });
export const drop = ({ id }, { guri }) => { guri.dropped = id; return {}; };`;
const PATHS = {
  "GET /jobs": { function: "board", by: "person", help: "jobs", view: "Jobs", kind: "board", icon: "board", place: "center", order: 0 },
  "POST /drop": { function: "drop", by: "person", params: ["id"], help: "drops one" },
};

const guri = createGateway();
const desktop = createDesktop(guri);
const { focus, key, press, sees, shown, write } = desktop;

beforeAll(async () => {
  const folder = join(guri.dir, "plugins", "jobs");
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, "plugin.json"), JSON.stringify(PATHS));
  writeFileSync(join(folder, "jobs.js"), BOARD);
  guri.create("sales", "emilia");
  const emilia = await client(guri).login("emilia");
  await emilia.ask("POST /routines", { first: "09:00", every: "1d", text: "@guri check the mail" });
  await desktop.open();
  await desktop.login();
  await sees("sales");
});
afterAll(() => desktop.stop());

test("the links over the search open a view, and Escape goes back", async () => {
  await press("Routines");
  await sees("@guri check the mail");
  expect(shown()).not.toContain("No channel is open");
  await key("escape");
  await sees("No channel is open");
});

test("the arrows choose a row, and an action that cannot be undone asks first", async () => {
  await press("Routines");
  await key("down");
  await press("Stop");
  await sees("It will not be written again.");
  await key("enter");
  await until(() => !shown().includes("check the mail"));
});

test("a board has its columns, and the arrows go through them", async () => {
  await press("Jobs");
  for (const title of ["To do", "Doing", "Nothing", "two"]) await sees(title);
  await key("right");
  await key("left");
  await key("enter");
  await sees("It goes away.");
  await key("enter");
  await until(() => guri.dropped === 1);
});
