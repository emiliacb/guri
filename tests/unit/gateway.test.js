import { afterAll, expect, test } from "bun:test";
import { statSync } from "node:fs";
import { join } from "node:path";
import { connect } from "../../src/ui.js";
import { PASSWORD, addPlugin, createData, createGateway, lastRead, provider, until } from "../setup.js";

const dir = createData();
addPlugin(dir, "probe", `
  export const who = (input, { person, bot, tool }) => JSON.stringify({ person, tool: tool ? bot : undefined, input });
  export const key = () => "THE KEY";
  export const inner = (_, { call }) => call("probe/key");
  export const show = (_, { person }) => ({ rows: [{ id: 1, title: "of " + person }] });
  export const touch = (_, { call }) => { call("view/refresh", { path: "probe/show" }); return ["a", "list"]; };`, {
  "probe/who": { function: "who", by: "person bot", as: "who", params: ["person?"], help: "says who asks" },
  "probe/people": { function: "key", by: "person", as: "people", help: "is for people" },
  "probe/key": { function: "key", help: "gives a key" },
  "probe/inner": { function: "inner", by: "person", help: "runs another" },
  "probe/show": { function: "show", by: "person", help: "shows something", view: "Probe" },
  "probe/touch": { function: "touch", by: "person", help: "changes it" },
});
const guri = createGateway(dir);
const url = `ws+unix://${join(guri.dir, "guri.sock")}`;
const open = [];
afterAll(() => open.forEach(({ close }) => close()));

/** A screen, with the events it got. */
async function enter(name, channel = "terminal") {
  const events = [];
  const screen = await connect(url, (event, data) => events.push({ event, data }));
  open.push(screen);
  await screen.call("session/open", { name, password: PASSWORD });
  await screen.call("view/open", { channel });
  return { ...screen, events, of: (event) => events.filter((one) => one.event === event).map(({ data }) => data) };
}

test("only the user of the computer can open the socket", () => expect(statSync(join(guri.dir, "guri.sock")).mode & 0o777).toBe(0o600));

test("nothing answers without the password", async () => {
  const screen = await connect(url);
  expect(screen.call("view/open", { channel: "terminal" })).rejects.toThrow();
  const other = await connect(url);
  for (let i = 0; i < 3; i++) await expect(other.call("session/open", { name: "emilia", password: "no" })).rejects.toThrow("Wrong");
  await expect(other.call("session/open", { name: "emilia", password: PASSWORD })).rejects.toThrow();
});

test("each path of the core says who can reach it", () => {
  const core = [...guri.paths.values()].filter(({ plugin }) => !plugin).map(({ path, by = "code", as = "" }) => `${path} ${by} ${as}`.trim());
  expect(core).toEqual([
    "path/list guest person bot help", "session/open guest", "view/open person", "view/refresh code", "path/call bot call", "message/send person bot", "message/take person", "turn/stop person", "image/attach person", "account/connect person", "channel/enter person", "bridge/link person link", "bridge/unlink person unlink",
    "agent/create person bot agent", "agent/profile person bot profile", "agent/forget person bot clear", "agent/compact person bot compact", "agent/model person bot model", "agent/color person bot color", "config/show person bot config",
    "channel/join person bot join", "channel/create person bot create", "channel/list bot", "channel/edit person bot channel", "channel/rename person bot rename", "status/edit person bot status", "routine/edit person bot routine", "session/quit person bot quit",
    "message/recall bot recall", "message/read bot read", "bash/run bot bash", "program/run code", "agent/wake code", "agent/place code", "model/ask code",
  ]);
});

test("a screen reaches only the paths for people, and before logging in only the ones for guests", async () => {
  const guest = await connect(url);
  const before = await guest.call("path/list");
  expect(before.paths.map(({ path }) => path)).toEqual(["path/list", "session/open"]);
  expect(before.text).not.toContain("/agent");
  expect((await guest.call("path/list", { under: "tui" })).paths.map(({ path }) => path)).toContain("tui/ui/open");
  await expect(guest.call("probe/who")).rejects.toThrow();

  const emilia = await enter("emilia");
  const { paths } = await emilia.call("path/list", { under: "probe" });
  expect(paths.map(({ path, by = "code" }) => `${path} ${by}`)).toEqual(["probe/who person bot", "probe/people person", "probe/key code", "probe/inner person", "probe/show person", "probe/touch person"]);
  const input = { text: "token-x", command: "echo hi", model: "sonnet", messages: [] };
  for (const path of ["probe/key", "model/ask", "provider/claude/ask", "provider/mine/account", "bash/run", "message/recall", "tui/ui/open", "no/path"]) await expect(emilia.call(path, input)).rejects.toThrow(`there is no ${path}`);
  await expect(emilia.call("agent/forget")).rejects.toThrow("as a /command");
  expect(provider.requests).toHaveLength(0);
  expect(await emilia.call("probe/inner")).toBe("THE KEY"); // the code of a plugin can
  expect(JSON.stringify([emilia.events, await emilia.call("path/list")])).not.toContain(guri.agent("emilia").password);
});

test("who asks is who logged in or who wrote, whatever the input says, and a bot only has its tools", async () => {
  const ana = await enter("ana");
  expect(JSON.parse(await ana.call("probe/who", { person: "emilia" }))).toEqual({ person: "ana", input: { person: "emilia" } });
  provider.answers = [[["who", { person: "emilia" }], ["people", {}], ["key", {}]], "done"];
  await ana.call("message/send", { channel: "terminal", text: "@guri who am I?" });
  await until(() => ana.of("view/changed").at(-1).messages.at(-1).content.text === "done");
  const results = JSON.parse(lastRead()).at(-1).content.map(({ content }) => content);
  expect(results).toEqual([JSON.stringify({ person: "ana", tool: "guri", input: { person: "emilia" } }), 'Error: "people" does not exist', 'Error: "key" does not exist']);
  expect(guri.usable("bot").map(({ as }) => as).join()).toBe("help,call,agent,profile,clear,compact,model,color,config,quit,recall,read,bash,who");
});

test("a screen knows the views that there are, and when one changes, and what a path takes or gives does not move it", async () => {
  const [emilia, ana] = [await enter("emilia"), await enter("ana")];
  expect(ana.of("view/changed").at(-1).views).toEqual([{ path: "probe/show", title: "Probe" }]);
  expect(await ana.call("probe/show")).toEqual({ rows: [{ id: 1, title: "of ana" }] });
  expect(await emilia.call("probe/touch", { channel: "of another app" })).toEqual(["a", "list"]);
  await until(() => ana.of("view/refresh").length);
  expect(ana.of("view/refresh")).toEqual([{ path: "probe/show" }]);
  await expect(ana.call("view/refresh", { path: "probe/show" })).rejects.toThrow("there is no view/refresh");
  expect(["channel/move", "notice/show"].flatMap(emilia.of)).toEqual([]);
  addPlugin(guri.dir, "closed", "", { "closed/show": { function: "show", help: "shows it", view: "Closed" } });
  expect(() => guri.readPaths()).toThrow('is a view, so it needs "by": "person"');
  addPlugin(guri.dir, "closed", "", {});
  guri.readPaths();
});

test("a private conversation does not get to anybody else", async () => {
  const [emilia, ana] = [await enter("emilia", "guri/emilia"), await enter("ana")];
  provider.answers = ["PRIVATE ANSWER"];
  await emilia.call("message/send", { channel: "guri/emilia", text: "PRIVATE QUESTION" });
  await until(() => JSON.stringify(emilia.of("view/changed").at(-1)).includes("PRIVATE ANSWER"));
  await expect(ana.call("message/send", { channel: "guri/emilia", text: "hello" })).rejects.toThrow("private");
  await expect(ana.call("channel/edit", { channel: "guri/emilia", goal: "x" })).rejects.toThrow("private");
  await ana.call("view/open", { channel: "guri/emilia" });
  expect(ana.of("channel/move").at(-1)).toEqual({ channel: null });
  expect(JSON.stringify(ana.events)).not.toMatch(/PRIVATE|password/);
});

test("a bot moves only the screen of who asked", async () => {
  const [here, there] = [await enter("emilia"), await enter("emilia", "guri/emilia")];
  provider.answers = [[["call", { path: "channel/create", input: '{"channel":"terminal/trip","move":true}' }]], "done"];
  await here.call("message/send", { channel: "terminal", text: "@guri open one for the trip" });
  await until(() => here.of("channel/move").length);
  expect(here.of("channel/move")).toEqual([{ channel: guri.channelId("terminal/trip") }]);
  expect(there.of("channel/move")).toEqual([]);
});

test("what one screen changes, the others see it", async () => {
  const [emilia, ana] = [await enter("emilia"), await enter("ana")];
  await emilia.call("status/edit", { name: "doing", key: "d" });
  await emilia.call("channel/edit", { channel: "terminal", status: "doing" });
  await until(() => ana.of("view/changed").at(-1).places.find(({ path }) => path === "terminal").status === "doing");
  expect(ana.of("view/changed").at(-1).statuses[1]).toMatchObject({ name: "doing", key: "d" });
});

test("a channel that changes its name does not leave anybody out", async () => {
  const id = guri.create("@guri/hello", "emilia");
  const [inside, above] = [await enter("emilia", id), await enter("emilia", "guri/emilia")];
  await inside.call("message/send", { channel: id, text: "/rename testing" });
  await until(() => inside.of("view/changed").at(-1).name === "@guri/testing");
  await inside.call("message/send", { channel: id, text: "still here" });
  await until(() => inside.of("view/changed").at(-1).messages.at(-1).content.text === "ok");
  expect(above.of("view/changed").at(-1).messages.findLast(({ content }) => content.child).content.child).toMatchObject({ id, name: "@guri/testing" });
  expect(inside.of("view/changed").at(-1).places.map(({ name }) => name)).not.toContain("@guri/hello");
  expect([inside, above].flatMap((screen) => screen.of("channel/move"))).toEqual([]);
});
