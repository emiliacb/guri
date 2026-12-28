/** What each person is notified of. */
import { expect, test } from "bun:test";
import { createAlerts } from "../../src/alerts.js";
import { createGuri, provider, say } from "../setup.js";

const ALERTS = "PUT /channels/:channel/subscription";
const levelOf = (guri, path, person = "emilia") => guri.attention.levelOf(person, path);
/** A bot asks for the level of a channel when a person tells it to. @returns {Promise<string[]>} what it got */
async function asks(guri, inputs, channel = "guri/emilia", person = "emilia") {
  provider.answers = [inputs.map((input) => ["call", { path: ALERTS, input: JSON.stringify(input) }]), "done"];
  await say(guri, "@guri please", channel, person);
  return provider.requests.at(-1).messages.at(-1).content.map(({ content }) => content);
}

test("a private conversation starts with everything and a channel with what is for the person, and what is inside does the same", () => {
  const guri = createGuri();
  for (const path of ["terminal/trip", "terminal/trip/hotel"]) guri.create(path, "emilia");
  guri.channelId("guri/emilia/plan");
  const set = (channel, level) => guri.call(ALERTS, { channel, level }, { person: "emilia" });
  expect(["terminal", "terminal/trip/hotel", "guri/emilia", "guri/emilia/plan"].map((path) => levelOf(guri, path))).toEqual(["mentions", "mentions", "all", "all"]);

  set("terminal", "all");
  set("@guri", "nothing");
  expect(["terminal/trip/hotel", "guri/emilia/plan"].map((path) => levelOf(guri, path))).toEqual(["all", "nothing"]);
  set("terminal/trip", "mentions");
  expect(levelOf(guri, "terminal/trip/hotel")).toBe("mentions");
  guri.rename(guri.channelId("terminal/trip"), "journey");
  expect(guri.attention.levels("emilia", "terminal/journey")).toEqual({ alerts: "mentions", usual: "all" });
  set("terminal/journey", "");
  expect(guri.attention.levels("emilia", "terminal/journey")).toEqual({ alerts: undefined, usual: "all" });
  expect(() => set("terminal", "loud")).toThrow("it can be all, mentions, nothing");
  expect(levelOf(guri, "terminal", "ana")).toBe("mentions");
});

test("a bot changes it for the person who asks, and only for them", async () => {
  const guri = createGuri();
  expect(await asks(guri, [{ level: "nothing" }, { channel: "terminal", level: "all" }])).toEqual(["guri/emilia: nothing", "terminal: all"]);
  await asks(guri, [{ channel: "terminal", level: "nothing", name: "ana", person: "ana" }]);
  expect([levelOf(guri, "terminal"), levelOf(guri, "terminal", "ana")]).toEqual(["nothing", "mentions"]);
  provider.answers = [[["call", { path: "GET /channels" }]], "done"];
  await say(guri, "@guri what have I", "guri/emilia");
  expect(JSON.stringify(provider.requests.at(-1).messages.at(-1))).toContain('notifies\\\\":\\\\"nothing'.replaceAll("\\\\", "\\"));
});

test("nobody chooses for a channel where they are not, and a bot has nobody to notify", async () => {
  const guri = createGuri();
  guri.create("secret", "emilia");
  guri.saveConfig(guri.config = { ...guri.config, channels: { ...guri.config.channels, secret: { private: true } } });
  expect(() => guri.call(ALERTS, { channel: "secret", level: "all" }, { person: "ana" })).toThrow("#secret is private");
  expect(() => guri.call(ALERTS, { channel: "@guri", level: "all" }, { person: "guri" })).toThrow("only a person");
  expect(await asks(guri, [{ channel: "secret", level: "all" }], "guri/ana", "ana")).toEqual([expect.stringContaining("Error")]);
  expect(guri.sql("SELECT * FROM seen WHERE level IS NOT NULL")).toEqual([]);
});

/** The text of the notification of a message. */
async function notified(content) {
  const shown = Promise.withResolvers();
  createAlerts({ call: async () => {}, called: (name) => name, drawn: (text) => text, placeName: () => "#trip", notify: shown.resolve }).add({ channel: 1, author: "ana", content, notify: "new" });
  return (await shown.promise).text;
}

test("a notification says the name of each image, and the words without their marks", async () => {
  const texts = {
    "![the pot](https://a.example/p.gif) and ![](https://a.example/q.png)": "the pot and Image",
    "![a **red** one](images/r.png) ![](r.png) [image 0123456789abcdef.jpg]": "a red one Image Image",
    "## Plan\n\n- [x] *buy* ~~two~~ `soil`\n> [the shop](https://a.example/s) https://a.example/t": "Plan buy two soil the shop https://a.example/t",
    "| a | b |\n|---|---|\n| 1 | 2 |\n\n```js\nrun(a_b)\n```": "a b 1 2 run(a_b)",
    "see [[Trip#Hotel|the hotel]], ![[Packing]] and some_file.js": "see the hotel, Packing and some_file.js",
    "1984. A good year": "1984. A good year",
    "3. [x] dig\n4. water": "3. ☑ dig 4. water",
    "run `[[ -f x ]]` and `![a](b)`, then [[Trip]]": "run [[ -f x ]] and ![a](b), then Trip",
    "```sh\nif [[ -f x ]]; then echo '![a](b) [image 0123456789abcdef.jpg]'; fi\n```": "if [[ -f x ]]; then echo '![a](b) [image 0123456789abcdef.jpg]'; fi",
  };
  for (const [text, said] of Object.entries(texts)) expect(await notified({ text })).toBe(said);
  expect(await notified({ text: ":_wave_:", sticker: "a.jpg" })).toBe("Sticker :_wave_:");
});
