/** What changed in a message, line by line in the window, with its program where somebody built it. */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { SPEAKS, findProgram } from "../../plugins/desktop/window.js";
import { createDesktop } from "../desktop.js";
import { createGateway, until } from "../setup.js";

const guri = createGateway();
const isBuilt = Boolean(findProgram());
const desktop = createDesktop(guri, undefined, isBuilt ? ["1000", "760"] : undefined);
const { ask, hear, key, nodes, press, sees } = desktop;
const same = Array.from({ length: 12 }, (_, i) => `Line ${i} says the same.`).join("\n");
const page = (boats, owner, end) => `# The boats\n\nWe have ${boats} boats in the port.\n\n${same}\n\n| Boat | Owner |\n| --- | --- |\n| Ana | ${owner} |\n| Rio | Lucy |\n\n${end}`;
const compared = () => nodes().find(({ t }) => t === "changes");
const isAt = (is) => until(() => compared().parts[compared().chosen]?.is === is, `${is} is chosen`);
let id;

beforeAll(async () => {
  guri.create("sales", "emilia");
  ({ id } = guri.dispatch({ channel: guri.channelId("sales"), author: "emilia", content: { text: page("ten big", "Tom", "This goes away.") } }));
  await guri.call("PATCH /messages/:id", { id, text: page("twelve small", "Tomas", "This came."), from: 1 }, { person: "emilia" });
  await desktop.open();
  await desktop.login();
  await press("#sales");
  await press(`versions ${id}`);
  await sees("emilia changed the text");
}, 60_000);
afterAll(() => desktop.stop());

test("the keys go to each change, and open what is folded", async () => {
  await key("down");
  await key("enter");
  await until(compared, "the changes");
  await key("down");
  await isAt("removed");
  await key("enter");
  await isAt("folded");
  await key("enter");
  await isAt("removed");
  expect(compared().opened).toHaveLength(1);
  await key("escape");
  await until(() => !compared(), "the conversation");
});

test("the mouse opens what is folded", async () => {
  await press(`versions ${id}`);
  await press("changed 0");
  await until(compared, "the changes");
  const part = compared().parts.findIndex(({ is }) => is === "folded");
  if (isBuilt) await ask({ do: "click", key: `compared 0/part ${part}` });
  else await hear({ act: [...compared().opens, part] });
  await until(() => compared().opened.includes(part), "its lines");
  expect(compared().chosen).toBeUndefined();
});

test.skipIf(!isBuilt)("changes that cannot be shown say why", async () => {
  const tree = desktop.parts.root;
  desktop.window().send({ part: "root", tree: { t: "changes", key: "compared 9", before: "one", after: "one", parts: [], opened: [] } });
  expect(JSON.stringify((await ask({ tree: true })).tree)).toContain("What changed cannot be shown: the parts of the changes are not the lines of their texts");
  desktop.window().send({ part: "root", tree });
});

test("a window without Rubric draws them as they are written", async () => {
  await hear({ ready: true, speaks: SPEAKS, rubric: false });
  await until(() => !compared(), "its own lines");
  expect(nodes().filter(({ runs }) => runs?.some(({ fill }) => fill)).map(({ runs }) => runs.map(({ s, fill }) => fill ? `{${s}}` : s).join(""))).toEqual([
    "We have {ten big} boats in the port.", "We have {twelve small} boats in the port.", "| Ana | {Tom} |", "| Ana | {Tomas} |",
  ]);
});
