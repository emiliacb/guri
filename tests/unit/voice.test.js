/** What the plugin that writes by voice does in the gateway, with a model that is not real and without a network. */
import { afterAll, afterEach, beforeAll, expect, spyOn, test } from "bun:test";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { FILES } from "../../plugins/voice/files.js";
import { addPlugin, client, close, createData, createGateway, createGuri, until } from "../setup.js";

let asked = []; // what the model got
let answer;
const said = (text, stop = "end_turn") => ({ content: [{ type: "text", text }], stop });
globalThis.voiceForTests = async (request) => {
  asked.push(JSON.parse(request.messages[0].content));
  return answer(request);
};
const data = createData();
addPlugin(data, "claude", "export const answer = () => ({ content: [], stop: 'end_turn' }); export const small = (request) => globalThis.voiceForTests(request);", {
  "provider/claude/ask": { function: "answer", help: "for the tests", models: ["sonnet"] },
  "provider/small/ask": { function: "small", help: "for the tests", models: ["haiku"] },
});
const guri = createGateway(data);
let [emilia, ana] = [];
beforeAll(async () => {
  [emilia, ana] = [await client(guri).login("emilia"), await client(guri).login("ana")];
  for (const name of ["sales", "quiet"]) {
    guri.channelId(name);
    for (const person of ["emilia", "ana"]) guri.join(name, person);
  }
  guri.attention.setLevel("guri", guri.channelId("quiet"), "nothing");
});
afterAll(() => guri.close());
afterEach(async () => {
  asked = [];
  for (const who of [emilia, ana]) for (const { heard } of await wordsOf(who)) await who.ask("DELETE /voice/words", { heard });
});

const correct = async (text, channel = "@guri", who = emilia) => (await who.ask("POST /voice/corrections", { channel, text })).text;
const learn = (corrections, channel = "@guri", who = emilia) => who.ask("POST /voice/words", { channel, corrections: corrections.map(([heard, written]) => ({ heard, written })) });
async function wordsOf(who) {
  const { options } = await guri.call("GET /voice/settings", {}, { person: who === ana ? "ana" : "emilia" });
  return options.find(({ name }) => name === "words").items.map(({ name: heard, title: written }) => ({ heard, written }));
}

test("the model gets what was heard, the last three messages and the corrections, as data and without tools", async () => {
  const channel = guri.enter("sales", "emilia");
  for (const text of ["one", "two", "three", "x".repeat(600)]) await ana.ask("POST /messages", { channel: "sales", text });
  await learn([["pul", "pull"]], "#sales");
  answer = (request) => {
    expect(request).toMatchObject({ model: "haiku", tools: [], effort: "low" });
    return said("Abrí el pull request.");
  };
  expect(await correct("Abrí el pul request.", channel)).toBe("Abrí el pull request.");
  expect(asked).toEqual([{ text: "Abrí el pul request.", before: [{ from: "ana", text: "two" }, { from: "ana", text: "three" }, { from: "ana", text: expect.stringMatching(/^x{500}\n\[cut/) }], mistakes: [["pul", "pull"]] }]);
});

test("without an answer that is right it is what was heard, and no log has it", async () => {
  const log = spyOn(console, "error").mockImplementation(() => {});
  const heard = "The secret of the ploy.";
  for (const bad of [() => { throw new Error(heard); }, () => said("The secret of", "max_tokens"), () => said(""), () => said("The"), () => said(`${heard} ${heard} ${heard}`)]) {
    answer = bad;
    expect(await correct(heard)).toBe(heard);
  }
  expect(JSON.stringify(log.mock.calls)).not.toContain("secret of");
  log.mockRestore();
  const long = "x".repeat(4_001);
  asked = [];
  expect([await correct(long), await correct(" "), asked]).toEqual([long, " ", []]);
});

test("without a key nothing is asked", async () => {
  const other = createGateway();
  const person = await client(other).login("emilia");
  other.readPaths();
  const models = await other.call("model/offered", {}, { person: "emilia" });
  if (models.find(({ name }) => name === "haiku")?.ready) throw new Error("these tests have no key");
  expect(await correct("The ploy.", "@guri", person)).toBe("The ploy.");
  other.close();
});

test.each([
  ["a name", "Deploy it @ana now."], ["a link", "Deploy it http://evil.example now."], ["a link with words", "Deploy [it](evil) now."], ["a page", "Deploy [[it]] now."],
  ["a line", "Deploy it\nnow please."], ["a command", "/deploy it now."], ["a letter that is not seen", "Deploy it\u202e now."],
])("what the model adds is not written: %s", async (_, text) => {
  answer = () => said(text);
  expect(await correct("The ploy it now.")).toBe("The ploy it now.");
});

test("a name, a link or a command that the person had written for those words is, and not for others", async () => {
  await learn([["arroba guri", "@guri"], ["barra estado", "/status"], ["mi sitio", "https://guri.example"]]);
  for (const [heard, text] of [["Decile a Arroba Guri, que mire.", "Decile a @guri, que mire."], ["Barra estado ya.", "/status ya."], ["Mirá mi sitio hoy.", "Mirá https://guri.example hoy."]]) {
    answer = () => said(text);
    expect(await correct(heard)).toBe(text);
    expect(await correct("Decile que mire ya eso.")).toBe("Decile que mire ya eso.");
  }
});

test("nothing is asked or kept between two people, where every agent gets nothing, or in a conversation that is not theirs", async () => {
  await emilia.ask("POST /messages", { channel: "@ana", text: "hello" });
  guri.create("secret", "ana", "ana");
  answer = () => said("Deploy.");
  asked = [];
  for (const channel of ["@ana", "#quiet", guri.channelId("quiet"), "#secret", "#nothing", guri.channelId("secret")]) {
    expect(await correct("The ploy.", channel), String(channel)).toBe("The ploy.");
    await learn([["the ploy", "deploy"]], channel);
  }
  expect([asked, await wordsOf(emilia)]).toEqual([[], []]);
  expect(await correct("The ploy.", "#sales")).toBe("Deploy."); // there it gets the ones that name it
});

test("a guest dictates too, only where they are, and with only their own words and language", async () => {
  guri.create("plans", "emilia", "emilia");
  await learn([["the ploy", "deploy"]]);
  await emilia.ask("PUT /voice/language", { language: "pt" });
  guri.people.give("ana", "guest", "emilia");
  guri.join("sales", "ana"); // who becomes a guest is in no channel until somebody adds them
  try {
    answer = () => said("Deploy.");
    expect(await correct("The ploy.", "#plans", ana)).toBe("The ploy.");
    await learn([["pul", "pull"]], "#plans", ana);
    expect([asked, await wordsOf(ana), await ana.ask("GET /voice/language")]).toEqual([[], [], {}]);
    expect(await correct("The ploy.", "#sales", ana)).toBe("Deploy.");
    expect(asked.map(({ mistakes }) => mistakes)).toEqual([[]]);
    await learn([["pul", "pull"]], "#sales", ana);
    await ana.ask("DELETE /voice/words", { heard: "the ploy" });
    expect([await wordsOf(ana), await wordsOf(emilia)]).toEqual([[{ heard: "pul", written: "pull" }], [{ heard: "the ploy", written: "deploy" }]]);
  } finally {
    guri.people.give("ana", "member", "emilia");
    guri.join("quiet", "ana");
    await emilia.ask("PUT /voice/language", { language: "" });
  }
});

test("the new one takes the place of the old one, what is too long is not kept, and each person has their own", async () => {
  for (const words of [["pul", "pool"], ["Pul", "pull"], ["get hub", "GitHub"]]) await learn([words]);
  await learn([["a b c d e", "x"], ["x", "a b c d e"], ["y".repeat(61), "y"], ["", "z"], ["z", " "], [7, "z"]]);
  expect(await wordsOf(emilia)).toEqual([{ heard: "get hub", written: "GitHub" }, { heard: "Pul", written: "pull" }]);
  expect(await wordsOf(ana)).toEqual([]);
  await expect(emilia.ask("PUT /voice/words", { heard: "one two three four five", written: "x" })).rejects.toMatchObject({ message: "each side can have up to 4 words and 60 characters", status: 400 });
  await emilia.ask("PUT /voice/words", { heard: "doctor", written: "Docker" });
  await emilia.ask("DELETE /voice/words", { heard: "get hub" });
  expect(await wordsOf(emilia)).toEqual([{ heard: "doctor", written: "Docker" }, { heard: "Pul", written: "pull" }]);
  for (const file of readdirSync(guri.dir).filter((name) => name.includes(".db"))) expect(readFileSync(join(guri.dir, file)).includes("Docker"), file).toBe(false);
});

test("words that are learnt at once are all kept", async () => {
  await Promise.all([learn([["pul", "pull"]]), learn([["doctor", "Docker"]]), learn([["get hub", "GitHub"]])]);
  expect((await wordsOf(emilia)).map(({ written }) => written).toSorted()).toEqual(["Docker", "GitHub", "pull"]);
});

test("the last five hundred are kept, and the model gets a hundred: first the ones of what was heard", async () => {
  await learn(Array.from({ length: 501 }, (_, i) => [`heard${i}`, `written${i}`]));
  const words = await wordsOf(emilia);
  expect([words.length, words[0].heard, words.at(-1).heard]).toEqual([500, "heard500", "heard1"]);
  answer = () => said("Written3 is here.");
  expect(await correct("heard3 is here.")).toBe("Written3 is here.");
  const [{ mistakes }] = asked;
  expect([mistakes.length, mistakes[0], mistakes[1]]).toEqual([100, ["heard3", "written3"], ["heard500", "written500"]]);
  await guri.call("secret/save", { name: "voice/dictionary", secret: "[]" }, { person: "emilia" });
});

test("a person who has not logged in again with their password is told that nothing is kept, and is corrected without their words", async () => {
  const who = { person: "ana" };
  guri.keepAccount("ana", "voice/dictionary", null); // with one that is locked the gateway waits 15 seconds for them
  const key = guri.unlocked.get("ana");
  const locked = (does) => {
    guri.unlocked.delete("ana");
    return does().finally(() => guri.unlocked.set("ana", key));
  };
  await expect(locked(() => guri.call("PUT /voice/words", { heard: "pul", written: "pull" }, who))).rejects.toMatchObject({ status: 401 });
  await learn([["doctor", "Docker"]], "@guri", ana);
  answer = () => said("Run it in Docker.");
  const [{ options }, corrected] = await locked(() => Promise.all([guri.call("GET /voice/settings", {}, who), guri.call("POST /voice/corrections", { channel: "@guri", text: "Run it in doctor." }, who)]));
  expect(options).toContainEqual(expect.objectContaining({ name: "words", value: "Locked" }));
  expect(corrected).toEqual({ text: "Run it in Docker." });
  await correct("Run it in doctor.", "@guri", ana);
  expect(asked.map(({ mistakes }) => mistakes)).toEqual([[], [["doctor", "Docker"]]]);
});

test("the language is of each person, and only one that it knows", async () => {
  expect(await emilia.ask("GET /voice/language")).toEqual({});
  await emilia.ask("PUT /voice/language", { language: "pt" });
  expect([await emilia.ask("GET /voice/language"), await ana.ask("GET /voice/language")]).toEqual([{ language: "pt" }, {}]);
  await expect(emilia.ask("PUT /voice/language", { language: "fr" })).rejects.toThrow("en, es, it, pt");
  await ana.ask("PUT /voice/language", { language: "it" });
  await guri.call("voice/reset", { owner: guri.holderOf("emilia"), agents: [] });
  expect([await emilia.ask("GET /voice/language"), await ana.ask("GET /voice/language")]).toEqual([{ language: "pt" }, {}]);
  await emilia.ask("PUT /voice/language", { language: "" });
  expect(await emilia.ask("GET /voice/language")).toEqual({});
});

test("only a plugin that comes with guri listens in the page of everybody", async () => {
  expect(guri.voiceOf("emilia")).toEqual({ path: "POST /voice/corrections", file: "/plugins/voice/page.js", paths: { language: "GET /voice/language", save: "POST /voice/words" } });
  const dir = createData();
  addPlugin(dir, "voice", "export const hear = () => {};", { "POST /voice/corrections": { function: "hear", by: "guest", help: "hears", voice: "page.js", paths: {} } });
  const other = createGuri(dir);
  expect(other.voiceOf("emilia")).toBe(undefined);
  close(other);
});

/** Gives what the plugin downloads, in place of the network. */
function serveFiles(give) {
  const { fetch } = globalThis;
  const wanted = [];
  globalThis.fetch = async (url, options) => {
    if (!String(url).startsWith("https://")) return fetch(url, options);
    wanted.push(String(url));
    return give(url);
  };
  return { wanted, stop: () => { globalThis.fetch = fetch; } };
}

test("a file is downloaded once, also for two people at once, and only the right one is kept", async () => {
  const [one] = FILES;
  const before = { ...one };
  const bytes = new TextEncoder().encode("it hears");
  Object.assign(one, { name: new Bun.CryptoHasher("sha256").update(bytes).digest("hex"), size: bytes.length });
  let wait = Promise.withResolvers();
  const net = serveFiles(() => wait.promise);
  const get = (who = emilia) => who.raw(`GET /voice/files/${one.name}`);
  try {
    expect((await emilia.raw(`GET /voice/files/${"0".repeat(64)}`)).status).toBe(404);
    expect((await emilia.raw("GET /voice/files/..%2Fconfig.json")).status).toBe(404);
    for (const [wrong, says] of [[new Response("it heard"), "came cut"], [new Response("it"), "came cut"], [new Response("it hears more"), "came cut"], [new Response("", { status: 503 }), "answered 503"]]) {
      expect((await get()).status).toBe(202);
      wait.resolve(wrong);
      let last;
      await until(async () => (last = await get()).status !== 202);
      expect([last.status, (await last.json()).error]).toEqual([502, expect.stringContaining(says)]);
      expect(readdirSync(join(guri.dir, "voice"))).toEqual([]);
      wait = Promise.withResolvers();
    }
    net.wanted.length = 0;
    expect([(await get()).status, (await get(ana)).status]).toEqual([202, 202]);
    wait.resolve(new Response("it hears"));
    let last;
    await until(async () => (last = await get()).status === 200);
    expect([await last.text(), await (await get(ana)).text()]).toEqual(["it hears", "it hears"]);
    expect([net.wanted, readdirSync(join(guri.dir, "voice"))]).toEqual([[one.from], [one.name]]);
  } finally {
    net.stop();
    Object.assign(one, before);
  }
});

/** A program with the functions of the recognizer: it opens with a model that begins with M, voices with V and the language en, and hears "Hola." in a sound that is 0.5 after half a second. */
const PROGRAM = "AGFzbQEAAAABKAZgAX8Bf2ACf38AYAZ/f39/f38Bf2AFf39/f38Bf2ADf39/AGABfwADCQgAAQIDBAUABQUDAQABBgwCfwFBgAgLfwFBAAsHoAEJBm1lbW9yeQIADXRpbnlhc3JfYWxsb2MAAA90aW55YXNyX2RlYWxsb2MAAQx0aW55YXNyX2xvYWQAAhB0aW55YXNyX2ZpbGVfbmV3AAMRdGlueWFzcl9maWxlX3B1c2gABBN0aW55YXNyX2ZpbGVfZmluaXNoAAURdGlueWFzcl9maWxlX25leHQABhF0aW55YXNyX2ZpbGVfZnJlZQAHCnAIJQEBfyMAIQEjACAAakEHakF4cSQAIwBBEHZBAWo/AGtAABogAQsCAAsVACAALQAAQc0ARiACLQAAQdYARnELCwAgAS0AAEHlAEYLEQAgASoCgPoBQwAAAD9bJAELAgALCwAjAUEQbEEAJAELAgALCy8BAEEQCylbeyJ0ZXh0IjoiSG9sYS4iLCJzdGFydCI6MC41LCJlbmQiOjAuOH1dAA==";

test("what hears gets its files from the gateway while they come, keeps them in the browser, and hears what was said meanwhile", async () => {
  const before = FILES.map((one) => ({ ...one }));
  const contents = [Buffer.from(PROGRAM, "base64"), Bun.gzipSync("Model"), Bun.gzipSync("Voices")];
  FILES.forEach((one, i) => Object.assign(one, { name: new Bun.CryptoHasher("sha256").update(contents[i]).digest("hex"), size: contents[i].length }));
  const wait = Promise.withResolvers();
  const net = serveFiles(async (url) => { await wait.promise; return new Response(contents[FILES.findIndex(({ from }) => from === url)]); });
  const inNet = globalThis.fetch;
  const statuses = [];
  const told = [];
  const kept = new Map([["/voice/files/old", "old"]]);
  const browser = {
    async fetch(path, options) {
      if (!path.startsWith?.("/")) return inNet(path, options);
      const response = await inNet(`${guri.url}${path}`, options);
      statuses.push(response.status);
      if (response.status === 202) wait.resolve();
      return response;
    },
    postMessage: (one) => told.push(one),
    caches: { open: async () => ({
      keys: async () => [...kept.keys()].map((path) => ({ url: `https://guri.example${path}` })),
      match: async (path) => kept.has(path) ? new Response(kept.get(path)) : undefined,
      put: async (path, response) => { kept.set(path, await response.arrayBuffer()); },
      delete: async (url) => kept.delete(new URL(url).pathname),
    }) },
    onmessage: undefined,
  };
  const own = Object.fromEntries(Object.keys(browser).map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
  for (const [name, one] of Object.entries(browser)) Object.defineProperty(globalThis, name, { value: one, writable: true, configurable: true });
  try {
    await import("../../plugins/voice/ear.js");
    const hear = globalThis.onmessage;
    const piece = (loud) => ({ data: { sound: new Float32Array(1_600).fill(loud), loud, is: loud > 0 } });
    const speaks = () => Promise.all([0.5, 0.5, 0.5, 0, 0, 0, 0, 0, 0].map((loud) => hear(piece(loud))));
    const opens = hear({ data: { language: "en", token: emilia.token } });
    await speaks();
    expect(told.filter((one) => "words" in one)).toEqual([]);
    await opens;
    await hear({ data: null });
    expect(told).toEqual([{ loads: expect.stringContaining("MB come") }, { loads: "" }, { words: "Hola." }, { ended: true }]);
    expect([statuses.includes(202), [...kept.keys()].toSorted()]).toEqual([true, FILES.map(({ name }) => `/voice/files/${name}`).toSorted()]);
    statuses.length = told.length = 0;
    await hear({ data: { language: "en", token: emilia.token } });
    await speaks();
    expect([told, statuses]).toEqual([[{ loads: "" }, { words: "Hola." }], []]);
  } finally {
    for (const [name, one] of Object.entries(own)) if (one) Object.defineProperty(globalThis, name, one); else delete globalThis[name];
    net.stop(); // after them, or the false fetch would stay
    FILES.forEach((one, i) => Object.assign(one, before[i]));
  }
});
