/** The switch of the settings that opens a program of guri in the computer of the window, for each workspace. What `guri join` does is in tests/unit/computers.test.js. */
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { createDesktop } from "../desktop.js";
import { PASSWORD, addPlugin, client, createData, createGateway, until } from "../setup.js";

function open() {
  const dir = createData();
  addPlugin(dir, "places", 'export const options = () => ({ title: "", options: [{ name: "add", type: "action", title: "Add a place", label: "Get a code", here: "work", change: { path: "POST /places" } }] });\nexport const code = () => ({ code: "abc" });', {
    "GET /places": { function: "options", help: "the places", by: "member", settings: "machines" }, "POST /places": { function: "code", help: "a code", by: "member" },
  });
  return createGateway(dir);
}
const [one, two, three] = [open(), open(), open()];
const desktop = createDesktop(one);
const { nodes, press, sees, shown } = desktop;
/** What the window opened, with what each one was given. */
let opened = [];
let wrong;
let stopping; // what the end of one waits for
desktop.programs = {
  find: (name) => name === "work" ? { title: "Work here", help: "While this is open" } : undefined,
  async open(name, how) {
    if (wrong) throw new Error(wrong);
    const { code } = how.isNew ? await how.call("POST /places") : {};
    const program = { name, code, ...how, stops: [] };
    opened.push(program);
    return async (given = {}) => { program.stops.push(given); await stopping; };
  },
};
const toggle = () => nodes().find(({ role, label }) => role === "switch" && label.endsWith("Work here"));
const isOn = () => toggle()?.checked;
const at = ({ url }) => opened.findLast((program) => program.url === url);
const go = async (address) => {
  await desktop.hear({ act: ["workspace", address] });
  await desktop.isHome();
};
const settings = async () => {
  await desktop.hear({ act: ["settings"] });
  await press("section machines");
  await sees("Add a place");
};
async function add({ url }, door = "Log in to", ...who) {
  await desktop.hear({ act: ["me"] });
  await press("Add a workspace");
  await desktop.hear({ typed: "form 0", text: url, before: url.length, n: 1 });
  await desktop.hear({ act: ["form", "save"] });
  await sees(door);
  await desktop.login(...who);
  await desktop.isHome();
}

setDefaultTimeout(20_000);
beforeAll(async () => {
  await desktop.open();
  await desktop.login(PASSWORD);
  await desktop.isHome();
});
afterAll(() => {
  desktop.stop();
  for (const guri of [one, two, three]) guri.close();
});

test("the gateway of this computer has no switch", async () => {
  await settings();
  expect(toggle()).toBeUndefined();
});

test("it opens the program in the name of the person, and says what it says", async () => {
  await add(two);
  await settings();
  expect(isOn()).toBe(false);
  await sees("While this is open");
  await desktop.hear({ act: toggle().do });
  await until(() => isOn() && at(two), "it is on");
  expect(at(two)).toMatchObject({ name: "work", code: "abc", isNew: true });
  await until(() => desktop.saved.here?.length);
  at(two).print("Connected");
  await sees("Connected");
});

test("what is wrong is said, and it stays off", async () => {
  await add(three);
  await settings();
  wrong = "this computer cannot be used";
  await desktop.hear({ act: toggle().do });
  await sees(wrong);
  wrong = undefined;
  expect(isOn()).toBe(false);
  expect(desktop.saved.here.map(({ address }) => address)).toEqual([two.url]);
});

test("two workspaces have it at once, and one is turned off alone", async () => {
  await desktop.hear({ act: toggle().do });
  await until(() => desktop.saved.here.length === 2);
  expect(shown()).not.toContain("this computer cannot be used");
  const ended = Promise.withResolvers();
  stopping = ended.promise;
  await desktop.hear({ act: toggle().do });
  await sees("Turning it off…");
  expect(isOn()).toBe(false);
  ended.resolve();
  await sees("While this is open");
  expect(at(three).stops).toEqual([{ off: true }]);
  expect(at(two).stops).toEqual([]);
});

test("it opens again with the window, also behind, and with no new code", async () => {
  desktop.stop();
  await until(() => at(two).stops.length, "it stops");
  expect(at(two).stops).toEqual([{}]);
  opened = [];
  desktop.state = {};
  await desktop.open();
  await until(() => at(two), "it opens again");
  expect(at(two)).toMatchObject({ isNew: undefined, code: undefined });
  expect(at(three)).toBeUndefined();
});

test("one that ends by itself is off, and the person reads why", async () => {
  await go(two.url);
  at(two).print("It was disconnected");
  at(two).ended();
  await sees("It was disconnected");
  await settings();
  expect(isOn()).toBe(false);
  expect(desktop.saved.here).toEqual([]);
});

test("who logs out or leaves the workspace turns it off", async () => {
  for (const end of [() => desktop.app.quit(), () => desktop.hear({ act: ["leave workspace"] })]) {
    await desktop.hear({ act: toggle().do });
    await until(() => desktop.saved.here.length);
    const program = at(two);
    void end();
    await until(() => program.stops.length, "it stops");
    expect(program.stops).toEqual([{ off: true }]);
    expect(desktop.saved.here).toEqual([]);
    if (end.toString().includes("leave")) continue;
    await sees("Log in to");
    await desktop.login();
    await desktop.isHome();
    await settings();
  }
});

test("who comes in with an invitation does not leave the agents of the one before working here", async () => {
  if (desktop.state.address !== three.url) await desktop.hear({ act: ["workspace", three.url] });
  await until(() => desktop.app?.state.person === "emilia" && desktop.nodes().some(({ key }) => key === "draft"), "emilia is in");
  await settings();
  await desktop.hear({ act: toggle().do });
  await until(() => desktop.saved.here.length);
  const program = at(three);
  const { link } = await (await client(three).login("emilia")).ask("POST /invites", { name: "bea" });
  await desktop.hear({ act: ["workspace", desktop.state.open.keys().find((one) => one !== three.url)] });
  await until(() => desktop.state.address !== three.url && desktop.nodes().some(({ key }) => key === "draft"), "the other one");
  await add({ url: link }, "Welcome to", "a new password", "bea");
  expect(desktop.app.state.person).toBe("bea");
  await until(() => program.stops.length, "it stops");
  expect(program.stops).toEqual([{ off: true }]);
  expect(desktop.saved.here).toEqual([]);
});
