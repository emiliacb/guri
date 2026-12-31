/** The copies of a computer that loses its disk each time that it sleeps, with the service of tests/render.js and the S3 of tests/bucket.js. */
import { afterAll, afterEach, expect, test } from "bun:test";
import { openBucket } from "../bucket.js";
import { openRender, runs, turnOn } from "../render.js";
import { close, until } from "../setup.js";

const { place, run, waiting } = await import("../../plugins/files/files.js"); // only after guri, which says where its own package is

const LONG_MS = 20_000;
const usual = { ...waiting };
waiting.after = 100;
afterAll(() => Object.assign(waiting, usual));
let render;
let bucket;
let guri;
let told;
afterEach(() => {
  close(guri);
  bucket.close();
  return render.close();
});

function start(hasBucket = true) {
  render = openRender();
  bucket = openBucket();
  guri = turnOn(render);
  if (hasBucket) {
    guri.config.plugins.files = { endpoint: bucket.url, bucket: bucket.name, access_key_id: bucket.id, pause: false };
    guri.saveConfig(guri.config);
    guri.keys["files-secret-key"] = bucket.secret;
    guri.readPaths();
  }
  const mine = told = []; // a copy of the test before can fail when its bucket closes
  guri.onNotice = (_, text) => mine.push(text);
}

const command = (text, channel = "terminal") => runs(guri, text, "guri", channel, "emilia", { host: "render" });
const copies = (count) => until(() => [...bucket.objects.keys()].filter((name) => name.includes("/records/")).length === count, `${count} copies`, LONG_MS);
const placeOf = async (more) => (await guri.call("agent/place", {}, { bot: "guri", person: "emilia", channel: guri.channelId("terminal"), host: "render", ...more })).text;
const COPIED = "Your home is copied to a bucket a minute after a command, if it has less than 5120 MB";

test("two agents that wake at once in an empty service get their own files", async () => {
  start();
  guri.create("terminal/trip", "emilia");
  await command("echo one > note");
  await command("echo two > note", "terminal/trip");
  await copies(2);
  render.sleepNow(render.services[0]);
  expect(await Promise.all([command("cat note"), command("cat note", "terminal/trip")])).toEqual(["one", "two"]);
  expect(told).toEqual([]);
});

test("after a restart in the middle of a command the files of the last copy are back, and nobody is told that they were not copied", async () => {
  start();
  await command("echo one > note");
  await copies(1);
  const [service] = render.services;
  const cut = command("touch late; sleep 20").then(() => "ended", ({ message }) => message);
  await until(async () => (await command("ls")).includes("late"), "it runs", LONG_MS);
  service.http.closeAllConnections();
  render.sleepNow(service);
  expect(await cut).toContain("Render cut the connection");
  const ran = service.seen.length;
  await until(() => service.seen.length > ran + 1, "it is copied", LONG_MS);
  await Bun.sleep(1_000);
  expect(await command("cat note")).toBe("one");
  expect(told).toEqual([]);
});

test("a copy that fails is made with no other command", async () => {
  start();
  bucket.fail = { method: "PUT", match: "/packs/", kind: "500" };
  await command("echo one > note");
  await until(() => render.services[0].seen.filter((one) => one === "POST run").length > 4, "it is tried again", LONG_MS); // two for the command, and two for each try
  bucket.fail = undefined;
  await copies(1);
  expect(told).toEqual([]);
});

test("one that always fails is said in one line after three times, and until one is made the agent is not told that its home is copied", async () => {
  start();
  expect(await placeOf()).toContain(COPIED);
  bucket.fail = { method: "PUT", match: "/packs/", kind: "500" };
  await command("echo one > note");
  await until(() => told.length, "it is said", LONG_MS);
  expect(told).toEqual(["Files: the files of the computer of guri were not copied: the bucket said 500"]);
  const ran = render.services[0].seen.length;
  await Bun.sleep(1_000);
  expect(render.services[0].seen).toHaveLength(ran);
  expect(await placeOf()).not.toContain("copied to a bucket");
  bucket.fail = undefined;
  await command("true");
  await copies(1);
  await until(async () => (await placeOf()).includes(COPIED), "the agent knows it", LONG_MS);
  expect(told).toHaveLength(1);
});

test("one that is slow to fail is said at once, and is not tried again", async () => {
  start();
  waiting.quick = 200;
  const asked = [];
  const notices = [];
  const who = { dir: guri.dir, bot: "guri", channel: 1, person: "emilia", host: "there", settings: { ...guri.config.plugins.files }, key: bucket.secret, async call(path, input) {
    asked.push(path);
    if (path === "plugin/notice") notices.push(input.text);
    if (path === "agent/place") return { text: "Here.", commands: "here" };
    if (path !== "program/run") return path === "GET /agents" ? [] : { text: "pass" };
    if (!input.input) return { code: 0, output: "" };
    await Bun.sleep(400);
    return { output: "", stopped: 590 };
  } };
  try {
    await run({ command: ["true"] }, who);
    await until(() => notices.length, "it is said", LONG_MS);
    const { length } = asked;
    await Bun.sleep(1_000);
    expect(asked).toHaveLength(length);
    expect(notices).toEqual([expect.stringContaining("were not copied: it took more than 10 minutes")]);
    expect((await place({}, who)).text).toBe("Here.");
  } finally { waiting.quick = usual.quick; }
});

test("without a bucket it wakes empty, the agent knows it and the settings say what to do", async () => {
  start(false);
  await command("echo one > note");
  render.sleepNow(render.services[0]);
  expect(await command("ls; echo awake")).toBe("awake");
  expect(await placeOf()).toContain("its disk is emptied");
  expect(await placeOf()).not.toContain("copied to a bucket");
  const { options } = await guri.call("GET /files/settings", {}, { person: "emilia" });
  expect(options.find(({ name }) => name === "copies")).toMatchObject({ value: "None", help: expect.stringContaining("With a bucket it gets them back: write above") });
});

test("who cannot run anything is told nothing of copies", async () => {
  start();
  guri.config.plugins.render.enabled = false;
  guri.readPaths();
  expect(await placeOf()).not.toContain("copied to a bucket");
});
