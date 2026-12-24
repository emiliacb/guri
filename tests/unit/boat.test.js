/** The plugin boat, against the one of tests/boat.js. It never reaches boat.dev. */
import { afterEach, expect, test } from "bun:test";
import { tryOut } from "../../src/gateway.js";
import { openBoat } from "../boat.js";
import { close, createData, createGuri, provider, say, until } from "../setup.js";

let boat;
afterEach(() => boat.close());

/** With the plugin on, and a second bot, helper. */
function createOn(options = {}, dir = createData()) {
  const guri = createGuri(dir);
  if (!guri.agent("helper")) guri.saveAgent({ name: "helper", model: "sonnet", password: null });
  Object.assign(guri.config, { boat: { url: boat.url, ...options } });
  guri.config.channels["/"].bots = ["guri", "helper"];
  guri.saveConfig(guri.config);
  guri.keys["boat-api-key"] = "boat_test";
  guri.readPaths();
  return guri;
}

const wake = (guri, bot = "guri") => guri.call("agent/wake", {}, { bot });
const agents = () => boat.boxes.map(({ labels }) => labels.agent).sort();
/** The machines that started, when they can be used. */
const ready = (count) => until(() => boat.boxes.length === count && new Set(boat.requests.filter(({ method }) => method === "PATCH").map(({ path }) => path)).size === count, () => `${count} machines`);

test("without its setting the plugin does nothing", () => {
  boat = openBoat();
  const guri = createGuri();
  expect([...guri.paths.values()].filter(({ plugin, key }) => plugin === "boat" || key?.name === "boat-api-key")).toEqual([]);
  close(guri);
});

test("each agent that is asked something gets a machine, and only those", async () => {
  boat = openBoat();
  const guri = createOn();
  guri.saveAgent({ name: "nobody", model: "sonnet", password: null });
  await say(guri, "/help");
  await say(guri, "/model", "guri/emilia");
  await say(guri, "nobody is named");
  await Bun.sleep(50);
  expect(boat.requests).toEqual([]);

  await say(guri, "hello", "guri/emilia");
  await say(guri, "@helper hello");
  await ready(2);
  expect(agents()).toEqual(["guri", "helper"]);
  expect(new Set(boat.boxes.map(({ labels }) => labels.guri)).size).toBe(1);
  expect(boat.requests.find(({ method }) => method === "POST").body).toMatchObject({ type: "small", noEnv: true, monitoring: false });
  close(guri);
});

test("a task that another bot sends starts the machine of who gets it", async () => {
  boat = openBoat();
  const guri = createOn();
  provider.answers = ["@helper look for a hotel", "found"];
  await say(guri, "@guri plan it");
  await ready(2);
  expect(agents()).toEqual(["guri", "helper"]);
  close(guri);
});

test("the model does not wait for the machine, and many messages at once make only one", async () => {
  boat = openBoat({ startMs: 1_000 });
  const guri = createOn();
  const before = Date.now();
  expect(await say(guri, "@guri hello")).toBe("ok");
  expect(Date.now() - before).toBeLessThan(900);
  await Promise.all([say(guri, "one", "guri/emilia"), say(guri, "@guri two", "terminal", "ana"), wake(guri), wake(guri)]);
  expect(boat.boxes).toHaveLength(1);
  close(guri);
});

test("the machine is the same for the next message, also after the gateway opens again", async () => {
  boat = openBoat();
  const guri = createOn();
  await say(guri, "@guri hello");
  await ready(1);
  await say(guri, "@guri hello");
  close(guri);
  await guri.plugins.forget(); // so nothing is left in memory
  const other = createOn({}, guri.dir);
  await wake(other);
  expect(boat.boxes).toHaveLength(1);
  close(other);

  const stranger = createOn();
  await wake(stranger);
  expect(boat.boxes).toHaveLength(2);
  close(stranger);
});

test("a lost answer does not make two machines, and one whose disk is gone is replaced", async () => {
  boat = openBoat();
  const guri = createOn();
  let left = 1;
  boat.fail = ({ method, path }) => method === "POST" && path === "/sandboxes" && left-- > 0 ? "lost" : undefined;
  await wake(guri);
  expect(boat.boxes).toHaveLength(1);

  Object.assign(boat.boxes[0], { stopsAt: 0, expired: true });
  await wake(guri);
  expect(boat.boxes).toHaveLength(2);
  close(guri);
});

test("too many starts wait for their turn, or say when it can be tried again", async () => {
  boat = openBoat();
  const guri = createOn();
  let left = 1;
  boat.fail = ({ method }) => method === "POST" && left-- > 0 ? { status: 429, code: "rate_limited", message: "too many starts", after: 1 } : undefined;
  await wake(guri);
  expect(boat.boxes).toHaveLength(1);
  boat.fail = ({ method }) => method === "POST" ? { status: 429, code: "rate_limited", message: "too many starts", after: 3_600 } : undefined;
  await expect(wake(guri, "helper")).rejects.toThrow("the machine of helper did not start: boat: too many starts (rate_limited). It can be tried again in 3600 s");
  close(guri);
});

test("when boat fails the bot answers all the same, and the person is told", async () => {
  boat = openBoat();
  const guri = createOn();
  const notices = [];
  guri.onNotice = (_, text) => notices.push(text);
  boat.fail = () => ({ status: 402, code: "payment_required", message: "there is no money left" });
  expect(await say(guri, "@guri hello")).toBe("ok");
  await until(() => notices.includes("guri: boat: there is no money left (payment_required)"));
  boat.fail = () => undefined;
  guri.keys["boat-api-key"] = "";
  await expect(wake(guri)).rejects.toThrow("API key is missing");
  guri.keys["boat-api-key"] = "boat_other";
  await expect(wake(guri)).rejects.toThrow("rejected the API key");
  close(guri);
});

test("checking the code with the plugin on asks nothing to boat", async () => {
  boat = openBoat();
  const guri = createOn();
  await tryOut(guri.dir);
  expect(boat.requests).toEqual([]);
  close(guri);
});
