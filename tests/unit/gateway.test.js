import { afterAll, expect, test } from "bun:test";
import { statSync } from "node:fs";
import { join } from "node:path";
import { connect } from "../../src/ui.js";
import { PASSWORD, createGateway, model, until } from "../setup.js";

const guri = createGateway();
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

test("a private conversation does not get to anybody else", async () => {
  const [emilia, ana] = [await enter("emilia", "guri/emilia"), await enter("ana")];
  model.answers = ["PRIVATE ANSWER"];
  await emilia.call("message/send", { channel: "guri/emilia", text: "PRIVATE QUESTION" });
  await until(() => JSON.stringify(emilia.of("view/changed").at(-1)).includes("PRIVATE ANSWER"));
  await expect(ana.call("message/send", { channel: "guri/emilia", text: "hello" })).rejects.toThrow("private");
  await expect(ana.call("channel/edit", { target: "guri/emilia", goal: "x" })).rejects.toThrow("private");
  await ana.call("view/open", { channel: "guri/emilia" });
  expect(ana.of("channel/move").at(-1)).toEqual({ channel: null });
  expect(JSON.stringify(ana.events)).not.toMatch(/PRIVATE|password/);
});

test("a bot moves only the screen of who asked", async () => {
  const [here, there] = [await enter("emilia"), await enter("emilia", "guri/emilia")];
  model.answers = [[["call", { path: "channel/create", input: '{"target":"terminal/trip","move":true}' }]], "done"];
  await here.call("message/send", { channel: "terminal", text: "@guri open one for the trip" });
  await until(() => here.of("channel/move").length);
  expect(here.of("channel/move")).toEqual([{ channel: guri.channelId("terminal/trip") }]);
  expect(there.of("channel/move")).toEqual([]);
});

test("what one screen changes, the others see it", async () => {
  const [emilia, ana] = [await enter("emilia"), await enter("ana")];
  await emilia.call("status/edit", { name: "doing", key: "d" });
  await emilia.call("channel/edit", { target: "terminal", status: "doing" });
  await until(() => ana.of("view/changed").at(-1).places.find(({ path }) => path === "terminal").status === "doing");
  expect(ana.of("view/changed").at(-1).statuses[0]).toMatchObject({ name: "doing", key: "d" });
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
