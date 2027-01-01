import { afterAll, beforeAll, expect, test } from "bun:test";
import { createDesktop } from "../desktop.js";
import { createGateway, provider, until } from "../setup.js";

const guri = createGateway();
const desktop = createDesktop(guri);
const { hear, key, press, sees, shown, text, write } = desktop;
let id;

beforeAll(async () => {
  const channel = guri.create("sales", "emilia");
  guri.join("sales", "ana");
  id = guri.dispatch({ channel, author: "emilia", content: { text: "the first price" } }).id;
  await desktop.open();
  await desktop.login();
  await sees("sales");
  await press("#sales");
  await sees("the first price");
});
afterAll(() => desktop.stop());

test("a message is changed in its place, and the one from before is kept", async () => {
  await press(`change ${id}`);
  expect([desktop.focus(), text()]).toEqual(["edit", "the first price"]);
  expect(desktop.nodes().some(({ key }) => key === `exchange around message ${id}`)).toBe(true); // else it is mounted again, and can jump
  await write(" is ten");
  await key("main+enter");
  await sees("edited by emilia, ");
  expect(shown()).toContain("the first price is ten");
  expect(desktop.focus()).toBe("draft");
  await press(`versions ${id}`);
  await sees("Changes of what emilia wrote");
  await sees("emilia changed the text, ");
  await key("down"); // the first one is chosen
  await key("enter");
  await until(() => shown().split("\n").includes("the first price"));
  await key("escape");
});

test("a change that somebody made meanwhile is said, and can be put over it", async () => {
  await hear({ act: ["edit", "start"] });
  await write(" or nine");
  await guri.call("PATCH /messages/:id", { id, text: "eleven", from: 2 }, { person: "ana" });
  await press("save the change");
  await sees("ana changed it while you were writing");
  await press("save the change");
  await sees("edited by emilia, ");
  await sees("the first price is ten or nine");
});

test("what is half written is still there after its changes were read", async () => {
  await press(`change ${id}`);
  await write(" or eight");
  await hear({ act: ["center", "log", id] });
  await sees("Changes of what emilia wrote");
  await press("go back");
  await until(() => desktop.focus() === "edit");
  expect(text()).toBe("the first price is ten or nine or eight");
  await key("escape");
});

test("the key to change the last message does nothing where no message is seen, and does not begin again the one that is being changed", async () => {
  const start = () => hear({ act: ["edit", "start"] });
  for (const place of ["Board", "Routines"]) {
    await press(place);
    await start();
    expect(desktop.focus()).toBe("draft");
    await key("escape");
  }
  await hear({ act: ["settings"] });
  await start();
  expect(desktop.focus()).not.toBe("edit");
  await key("escape");
  await start();
  await write(" or seven");
  await start();
  expect([desktop.focus(), text()]).toEqual(["edit", "the first price is ten or nine or seven"]);
  await key("escape");
});

test("a change that cannot be saved after its conversation was left says so, and is not lost", async () => {
  const { app } = desktop;
  const { call } = app;
  let fail;
  app.call = (path, input) => path === "PATCH /messages/:id" ? new Promise((_, no) => { fail = no; }) : call(path, input);
  await press(`change ${id}`);
  await write(" or six");
  await key("main+enter");
  await press(`row ${guri.channelId("guri/emilia")}`);
  await until(() => desktop.said("title") === "guri");
  fail(new Error("the gateway is closed"));
  await sees("What you changed in #sales was not saved");
  app.call = call;
  await press("#sales");
  await press(`change ${id}`);
  expect(text()).toBe("the first price is ten or nine or six");
  await sees("the gateway is closed");
  await key("escape");
});

test("what waits for its image is not sent when a message begins to be changed meanwhile, or is left", async () => {
  const { app } = desktop;
  const { window } = desktop.state;
  const { call } = app;
  const before = guri.find("true").length;
  for (const [first, then] of [[() => {}, () => press(`change ${id}`)], [() => press(`change ${id}`), () => press("cancel the change")]]) {
    let upload;
    app.call = (path, input) => path === "POST /images" ? new Promise((done) => { upload = () => done({ text: "[image b.jpg]" }); }) : call(path, input);
    window.write("draft", "not a change ");
    await first();
    await hear({ act: ["attach"], files: ["/a/photo.png"] });
    await hear({ act: ["send"] });
    await then();
    upload();
    await until(() => text("draft").includes("[image b.jpg]"));
    await Bun.sleep(50);
    expect(text("draft")).toContain("not a change");
    await key("escape");
  }
  expect(guri.find("true")).toHaveLength(before);
  app.call = call;
  window.write("draft", "");
});

test("what is half written is there again after another message or another conversation, until it is cancelled or saved", async () => {
  const other = guri.dispatch({ channel: guri.channelId("sales"), author: "emilia", content: { text: "the second price" } }).id;
  await press(`change ${id}`);
  await write(" or five");
  await press(`change ${other}`);
  expect(text()).toBe("the second price");
  await press(`change ${id}`);
  expect(text()).toBe("the first price is ten or nine or five");
  await hear({ act: ["told", guri.channelId("terminal")] });
  await until(() => desktop.said("title") === "#terminal");
  await press("#sales");
  await press(`change ${id}`);
  expect(text()).toBe("the first price is ten or nine or five");
  await press("cancel the change");
  await press(`change ${id}`);
  expect(text()).toBe("the first price is ten or nine");
  await key("escape");
  await press(`change ${other}`);
  await write(" is two");
  await key("main+enter");
  await hear({ act: ["told", guri.channelId("terminal")] });
  await until(() => desktop.said("title") === "#terminal");
  await until(() => guri.find("m.content ->> '$.text' = 'the second price is two'").length);
  await press("#sales");
  await sees("the second price is two");
  await press(`change ${other}`);
  expect(text()).toBe("the second price is two");
  await key("escape");
});

test("Escape leaves it as it was", async () => {
  await press(`change ${id}`);
  await write(" and more");
  await key("escape");
  await until(() => !shown().includes("Cancel"));
  expect(desktop.focus()).toBe("draft");
  expect(shown()).not.toContain("and more");
});

/** What the options of the channel on the screen say, once it is known what was changed in it. */
async function optionsOf() {
  await press("channel options");
  await Bun.sleep(100);
  return shown();
}

test("what changed in a channel or an agent is in its options, only when something did", async () => {
  expect(await optionsOf()).not.toContain("Changes");
  await guri.call("PATCH /channels/:channel", { channel: "sales", goal: "sell ten", deadline: "2027-01-31" }, { person: "ana" });
  await guri.call("PATCH /channels/:channel", { channel: "sales", goal: "sell more" }, { person: "ana" });
  expect(await optionsOf()).toContain("Changes");
  await press("Changes");
  await sees("Changes of #sales");
  await sees("ana set the goal and set the deadline");
  await key("down");
  await key("enter");
  await sees("sell ten");
  await press("go back");
  await sees("the first price is ten");

  guri.join("@guri", "emilia");
  await guri.call("PATCH /agents/:name", { name: "guri", profile: "short answers" }, { person: "emilia" });
  await press(`row ${guri.channelId("guri/emilia")}`);
  await until(() => desktop.said("title") === "guri");
  expect(await optionsOf()).toContain("Changes");
  await press("Changes");
  await sees("Changes of guri");
  await sees("emilia set the profile");
  await key("escape");
  await until(() => !shown().includes("Changes of"));
});

test("the options open too while the gateway does not answer", async () => {
  const { call } = desktop.app;
  desktop.app.call = (path, input) => path.endsWith("/log") ? new Promise(() => {}) : call(path, input);
  expect(await optionsOf()).toContain("Notify");
  await key("escape");
  desktop.app.call = call;
});

test("when the changes cannot be read, it says so", async () => {
  const { call } = desktop.app;
  desktop.app.call = (path, input) => path.endsWith("/log") ? Promise.reject(new Error("the gateway is closed")) : call(path, input);
  await press("#sales");
  await press(`versions ${id}`);
  await sees("the gateway is closed");
  desktop.app.call = call;
  await press("go back");
  await press(`versions ${id}`);
  await sees("changed the text");
});

test("what an agent or another person wrote is changed too, and not what the gateway refuses", async () => {
  const channel = guri.channelId("sales");
  const put = (author, content) => guri.dispatch({ channel, author, content }).id;
  const ofAgent = put("guri", { text: "/prices is the page" });
  const ofAna = put("ana", { text: "ten is a lot" });
  const ofRoutine = put("emilia", { text: "look at the prices", routine: 1 });
  const refused = [put("emilia", { text: "/status" }), put("guri", { text: "it is off", system: true }), put("ana", { text: "later", first: "2027-01-31T09:00:00.000Z" })];
  await press("#sales");
  await sees("look at the prices");
  const has = (one) => desktop.nodes().some((node) => node.key === `change ${one}`);
  expect([ofAgent, ofAna, ofRoutine].map(has)).toEqual([true, true, true]);
  for (const one of refused) {
    expect(has(one)).toBe(false);
    expect(() => guri.call("PATCH /messages/:id", { id: one, text: "x" }, { person: "emilia" })).toThrow("cannot be changed");
  }
  for (const one of [ofAgent, ofAna, ofRoutine]) {
    await press(`change ${one}`);
    await write(", maybe");
    await key("main+enter");
    await until(() => desktop.nodes().some((node) => node.key === `versions ${one}`));
  }
  for (const text of ["/prices is the page, maybe", "ten is a lot, maybe", "look at the prices, maybe"]) expect(shown()).toContain(text);
  await press(`versions ${ofAgent}`);
  await sees("Changes of what guri wrote");
  await sees("emilia changed the text");
  await key("escape");
});

test("one of somebody else that waits for the agent is changed too", async () => {
  provider.at = { sales: [new Promise(() => {})] };
  await guri.call("POST /messages", { channel: "sales", text: "@guri begin" }, { person: "ana" });
  await sees("Thinking");
  await guri.call("POST /messages", { channel: "sales", text: "@guri and then this" }, { person: "ana" });
  await sees("and then this");
  await press(desktop.nodes().findLast(({ label }) => label === "Change what ana wrote").key);
  await write(" too");
  await key("main+enter");
  await sees("@Guri and then this too");
});

test("what waits is below what the agent does, and is taken back or removed from there", async () => {
  await guri.call("POST /messages", { channel: "sales", text: "@guri and last" }, { person: "emilia" });
  await sees("and last");
  expect(shown().indexOf("and last")).toBeGreaterThan(shown().indexOf("Thinking"));
  expect(desktop.nodes().some(({ label }) => label === "Waits, emilia: @Guri and last")).toBe(true);
  await press("Edit");
  await until(() => desktop.state.window.field("draft").text === "@guri and last", "it is in the field");
  await key("enter");
  await sees("Thinking");
  await press("Remove");
  await until(() => !shown().includes("and last"), "it is gone");
});
