/** The messages encrypted in a whole guri: how the owner turns it on, and that everything goes on after, also when the gateway opens again. */
import { afterAll, expect, setSystemTime, test } from "bun:test";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { keyByCode, keyNameOf } from "../../src/gateway.js";
import { PASSWORD, ask, attendRoutines, client, close, createData, createGateway, lastRead, say, settle } from "../setup.js";

const dir = createData();
const copy = join(dir, "chat.before.db");
let guri = createGateway(dir);
let key;
const keep = (to) => Object.assign(to, { keepKey: async (given) => Boolean(key = given) });
keep(guri);
const guest = client(guri);
const [emilia, ana] = [await client(guri).login("emilia"), await client(guri).login("ana")];
afterAll(() => guri.close());

/** Every byte of the database as somebody finds it in the folder. */
const outside = () => ["chat.db", "chat.db-wal"].filter((name) => existsSync(join(dir, name))).map((name) => readFileSync(join(dir, name)).toString("latin1")).join("");
const options = async (who, section = "encryption") => (await who.ask(`GET /settings?section=${section}`)).sections.flatMap(({ groups }) => groups.flatMap((group) => group.options));
const textsOf = (rows) => rows.map(({ content }) => content.text);
const talk = () => guri.find("c.path = 'ana/emilia'");
/** The gateway closes, and opens again with the key that the keychain had. */
function reopen() {
  guri.close();
  close(guri);
  guri = keep(createGateway(dir, undefined, key));
}
/** An invitation, and the password that who gets it chooses. */
async function invite(name, password) {
  const { code } = await emilia.ask("POST /invites", { name });
  await guest.ask(`PUT /agents/${name}/password`, { password, code });
  return client(guri).login(name, password);
}

test("nothing is encrypted until the owner reads what it does, gets the code and writes it again", async () => {
  await say(guri, "@guri where is the compass");
  guri.send("the anchor is only ours", { channel: "@ana", author: "emilia" });
  expect(await options(ana)).toEqual([]);
  await expect(ana.ask("POST /encryption", { password: PASSWORD })).rejects.toMatchObject({ status: 403 });
  const before = await options(emilia);
  expect(before.map(({ name, value }) => [name, value])).toEqual([["encryption.state", "Off"], ["encryption.protects", undefined], ["encryption.not", undefined], ["encryption.code", undefined]]);
  for (const says of ["the names, which can have the first words of a goal", "only with the password or the recovery code", "what waits in the bridges", "this computer opens by itself every channel where an agent reads"]) expect(before[2].help).toContain(says);
  expect(before.at(-1).help).toContain("Without this code and without your password, nobody can ever read again");
  await expect(emilia.ask("PUT /encryption", { code: "0000" })).rejects.toMatchObject({ status: 400 });

  const { text, copy: code } = await emilia.ask("POST /encryption", { password: PASSWORD });
  expect(text).toContain(code);
  expect((await options(emilia)).at(-1)).toMatchObject({ name: "encryption.start", confirm: expect.stringContaining("nobody can ever read again"), help: expect.stringContaining(`${copy}, in clear`) });
  await expect(emilia.ask("PUT /encryption", { code: code.replace(/.$/, (last) => last === "0" ? "1" : "0") })).rejects.toMatchObject({ status: 400 });
  expect([guri.sealed, existsSync(copy), outside().includes("compass")]).toEqual([false, false, true]);

  const mine = guri.unlocked.get("emilia");
  const [{ key: kept }] = guri.sql("SELECT key FROM sessions WHERE agent = 'emilia'");
  guri.sql("UPDATE sessions SET key = '' WHERE agent = 'emilia'"); // a session that began without the password
  guri.unlocked.delete("emilia");
  await expect(emilia.ask("PUT /encryption", { code })).rejects.toThrow("password");
  expect([guri.sealed, existsSync(copy)]).toEqual([false, false]);
  guri.unlocked.set("emilia", mine);
  guri.sql("UPDATE sessions SET key = ? WHERE agent = 'emilia'", kept);
  const done = await emilia.ask("PUT /encryption", { code: code.toUpperCase() });
  expect(done.text).toContain(`The copy from before is in clear, in ${copy}`);
  expect(done.text).toContain("Their key is in the keychain of this computer");
  expect([guri.sealed, key.length, outside().includes(key.toString("base64"))]).toEqual([true, 32, false]);
  for (const word of ["compass", "anchor"]) expect([outside().includes(word), readFileSync(copy).toString("latin1").includes(word)]).toEqual([false, true]);
  expect(await options(emilia)).toMatchObject([{ name: "encryption.state", value: "On", note: expect.stringContaining(copy) }, { name: "encryption.stop", danger: true, confirm: expect.stringContaining("reads all of the messages again") }]);
  await expect(emilia.ask("POST /encryption", { password: PASSWORD })).rejects.toMatchObject({ status: 409 });
  expect(keyByCode(dir, code)).toBe(key.toString("base64"));
  expect(keyByCode(dir, "0000")).toBeUndefined();
});

test("what guri did before, it does with the messages encrypted", async () => {
  expect(await say(guri, "@guri and the sextant")).toBe("ok");
  await say(guri, "remember the barometer", "@guri");
  const [found] = await emilia.ask("GET /messages?q=SEXTANT");
  expect(found.content.text).toBe("@guri and the sextant");
  await emilia.ask(`PATCH /messages/${found.id}`, { text: "@guri and the octant" });
  expect((await emilia.ask(`GET /messages/${found.id}/log`)).map(({ was }) => was)).toEqual([{ text: "@guri and the sextant" }]);

  const channel = guri.channelId("terminal");
  guri.dispatch({ channel, author: "guri", content: { text: "made the plugin Quadrant", draft: "quadrant", system: true, quiet: true, sent: true } });
  await emilia.ask("DELETE /drafts/quadrant");
  expect(guri.about("guri", channel, "emilia")).toContain("quadrant");
  expect(outside()).not.toContain("quadrant");

  const { id } = guri.send("@guri forget the astrolabe", { channel: "terminal", author: "emilia" });
  expect(guri.take(id, "emilia")).toBe("@guri forget the astrolabe");
  expect(guri.find("m.id = ?", id)[0].content).toEqual({ deleted: true, host: "near" });
  await settle(guri);

  const page = (await emilia.ask("POST /wiki/pages", { name: "boats", text: "The sloop has one mast, see [[harbour]]" })).join;
  const { from } = (await emilia.ask(`GET /wiki?channel=${page}`)).page.body;
  await emilia.ask("PATCH /wiki/pages", { channel: page, text: "The ketch has two masts, see [[harbour]]", from });
  expect((await emilia.ask(`GET /wiki?channel=${page}`)).page.body.text).toBe("The ketch has two masts, see [[harbour]]");
  expect(await emilia.ask("GET /wiki/search?q=ketch")).toHaveLength(1);
  const dinghy = (await emilia.ask("POST /wiki/pages", { name: "dinghy", text: "It has oars" })).join;
  guri.saveConfig({ ...guri.config, channels: { ...guri.config.channels, "wiki/dinghy": { private: true } } });
  const oars = (await emilia.ask("POST /wiki/pages", { name: "oars", text: "They are of ash", inside: dinghy })).join;
  await emilia.ask("DELETE /wiki/pages", { channel: dinghy });
  expect((await emilia.ask(`GET /wiki?channel=${oars}`)).page.body.text).toBe("They are of ash");
  expect(guri.locks.rootOf("wiki/oars")).toBe(oars);

  const plans = (await emilia.ask("POST /channels", { channel: "terminal/plans" })).join;
  guri.send("the regatta is in May", { channel: plans, author: "emilia" });
  guri.saveConfig({ ...guri.config, channels: { ...guri.config.channels, "terminal/plans": { private: true } } });
  guri.send("and nobody else knows", { channel: plans, author: "emilia" });
  expect(guri.locks.rootOf("terminal/plans")).toBe(plans);
  expect(textsOf(guri.find("c.id = ?", plans))).toEqual(["the regatta is in May", "and nobody else knows"]);
  for (const word of ["sextant", "octant", "barometer", "astrolabe", "sloop", "ketch", "regatta"]) expect(outside()).not.toContain(word);
});

test("another person does not get what is in a channel that they are not in", async () => {
  const bruno = await invite("bruno", "the password of bruno");
  await bruno.listen();
  const [plans, between] = [guri.channelId("terminal/plans"), guri.channelId("ana/emilia")];
  guri.send("a second anchor", { channel: between, author: "ana" });
  const { id } = guri.send("the regatta moved to June", { channel: plans, author: "emilia" });
  for (const words of ["anchor", "regatta", "nobody"]) expect(await bruno.ask(`GET /messages?q=${words}`)).toEqual([]);
  expect(textsOf(await emilia.ask("GET /messages?q=ANCHOR"))).toEqual(["the anchor is only ours", "a second anchor"]);
  for (const route of [`GET /messages?channel=${plans}`, `GET /messages?channel=${between}`, `GET /messages/${id}/log`, `GET /channels/${plans}/log`]) await expect(bruno.ask(route)).rejects.toMatchObject({ status: expect.any(Number) });
  await expect(bruno.ask(`PATCH /messages/${id}`, { text: "mine now" })).rejects.toThrow();
  expect((await bruno.ask("GET /channels")).map(({ id: channel }) => channel).filter((channel) => [plans, between].includes(channel))).toEqual([]);
  expect(await bruno.ask("GET /messages")).toEqual([]);
  expect(bruno.events.filter(({ event, data }) => event === "message" || [plans, between].includes(data.id))).toEqual([]);
  bruno.stop();
});

test("after the gateway opens again the bots go on alone, and a channel with no bot waits for one of its people", async () => {
  const hour = 3_600_000;
  await ask(guri, "POST /routines", { first: new Date(Date.now() + hour).toISOString().slice(0, 16), every: "1d", text: "check the tide" });
  reopen();
  expect(guri.locks.people.size).toBe(0);
  expect(textsOf(guri.find("c.path = 'terminal' AND m.author = 'emilia'"))).toContain("@guri where is the compass");
  setSystemTime(new Date(Date.now() + 2 * hour));
  await attendRoutines(guri);
  await settle(guri);
  setSystemTime();
  expect(lastRead()).toContain("check the tide");
  await say(guri, "what did I ask you to remember", "@guri");
  expect(lastRead()).toContain("remember the barometer");
  guri.send("@guri from another service", { channel: "terminal", author: "emilia", via: { bridge: "pigeon", from: "her", to: "here", id: "7" } });
  expect([guri.bridges.isSaved("pigeon", "7"), guri.bridges.isSaved("pigeon", "8")]).toEqual([true, false]);
  await settle(guri);

  expect(talk().map(({ content }) => content)).toMatchObject([{ text: "", closed: true }, { text: "", closed: true }]);
  expect(() => guri.send("are you there", { channel: "@emilia", author: "ana" })).toThrow("closed until one of its people logs in with their password");
  expect(textsOf(await ana.ask(`GET /messages?channel=${guri.channelId("ana/emilia")}`))).toEqual(["the anchor is only ours", "a second anchor"]); // her session brings what her password gave
  expect(textsOf(guri.find("c.path = 'terminal/plans'")).at(-1)).toBe("the regatta moved to June");
});

test("a chat between two people is there again when one of them comes back", async () => {
  const { join } = await ana.ask("POST /channels", { channel: "@emilia/sails", goal: "the sails are dry" });
  await emilia.ask(`POST /channels/${join}/progress`, { is: "started" });
  reopen();
  expect(guri.chats.has(join)).toBe(false);
  expect((await ana.ask("GET /channels")).find(({ id }) => id === join).progress).toMatchObject({ agent: "emilia", state: "working" });
});

test("what waits for a chat of two people goes on waiting while that one is closed", async () => {
  const from = guri.channelId("terminal");
  const id = guri.chats.start("ana/emilia/ropes", "emilia", "the ropes are new", { text: "buy ropes", from, to: "ana", offered: "guri" });
  const after = guri.chats.start("guri/emilia/knots", "guri", "the knots are drawn", { text: "draw them", from, waits: [id], sent: true });
  reopen();
  guri.pump();
  expect([guri.chats.has(id), guri.chats.rowOf(after)]).toMatchObject([false, { state: "todo", waits: [id] }]);
  expect(Object.values(guri.chats.waitedBy(after))).toEqual(["not done yet"]);
  await ana.ask(`POST /channels/${id}/progress`, { is: "done" });
  await settle(guri);
  expect(guri.chats.rowOf(after).waits).toEqual([]);
});

test("a routine that asks a person waits while their conversation is closed, and then opens one chat", async () => {
  const start = Date.now();
  await emilia.ask("POST /routines", { first: new Date(start + 3_600_000).toISOString().slice(0, 16), every: "1d", text: "send the hours", who: "ana" });
  const opened = () => guri.channels().filter((path) => path.startsWith("ana/emilia/send the hours"));
  reopen();
  try {
    for (const day of [0, 1]) {
      setSystemTime(new Date(start + 7_200_000 + day * 86_400_000));
      if (day) reopen();
      const next = await attendRoutines(guri);
      expect([next, opened().length]).toEqual([Date.now() + 60_000, day]);
      await ana.ask("GET /channels");
      await attendRoutines(guri);
      expect(opened()).toHaveLength(1);
    }
  } finally { setSystemTime(); }
  expect(textsOf(guri.find("c.path = ?", opened()[0]))).toEqual(["send the hours", expect.stringContaining("this one is not done")]);
});

test("a time that came while the chat of two people was closed is told once one of them logs in", async () => {
  const id = guri.chats.start("ana/emilia/lamp", "emilia", "the lamp is lit", { text: "light it", from: guri.channelId("terminal"), to: "ana" });
  guri.chats.move(id, "ana", { is: "waits", until: Date.now() + 200 });
  const moved = guri.lastId();
  reopen();
  await Bun.sleep(210);
  guri.pump();
  expect(guri.lastId()).toBe(moved);
  await emilia.ask("GET /channels");
  expect(guri.attention.reasonFor("ana", guri.find("m.id = ? AND m.id > ?", guri.lastId(), moved)[0])).toBe("time");
});

test("the key of a channel changes when a person leaves it, and nobody leaves one that only they can read", async () => {
  const trips = (await emilia.ask("POST /channels", { channel: "trips" })).join;
  guri.saveConfig({ ...guri.config, channels: { ...guri.config.channels, trips: { bots: [] } } });
  const leaving = (one, name) => one.ask(`DELETE /channels/${trips}/members/${name}`);
  await expect(leaving(emilia, "emilia")).rejects.toThrow("the last one in #trips");
  await emilia.ask(`PUT /channels/${trips}/members/ana`);
  const had = Buffer.from(guri.locks.open.get(trips));
  expect(guri.locks.rowOf("ana").keys[trips]).toBeDefined();
  const { dispatch } = guri;
  guri.dispatch = () => { throw new Error("the disk is full"); };
  expect(() => guri.members.remove(trips, "ana", { person: "ana", by: "ana" })).toThrow("the disk is full");
  guri.dispatch = dispatch;
  expect([guri.isIn("ana", "trips"), Buffer.from(guri.locks.open.get(trips)), guri.locks.rowOf("ana").keys[trips] !== undefined]).toEqual([true, had, true]);
  await leaving(ana, "ana");
  expect(guri.locks.rowOf("ana").keys[trips]).toBeUndefined();
  expect(guri.locks.open.get(trips)).not.toEqual(had);
  expect(guri.find("c.path = 'trips'").at(-1).content.text).toBe("ana left.");
});

test("a guest who leaves a channel keeps the keys of their private conversations, which they read when they are a member again", async () => {
  const root = guri.channelId("ana/emilia");
  await emilia.ask(`PUT /channels/${guri.channelId("trips")}/members/ana`);
  await emilia.ask("PUT /agents/ana/role", { role: "guest" });
  expect([guri.isIn("ana", "trips"), guri.locks.rowOf("ana").keys[guri.channelId("trips")]]).toEqual([false, undefined]);
  await emilia.ask(`PUT /channels/${guri.channelId("trips")}/members/ana`);
  await emilia.ask(`DELETE /channels/${guri.channelId("trips")}/members/ana`);
  expect([guri.isIn("ana", "ana/emilia"), guri.locks.rowOf("ana").keys[root] !== undefined, guri.locks.rowOf("ana").keys[guri.channelId("trips")]]).toEqual([false, true, undefined]);
  await emilia.ask("PUT /agents/ana/role", { role: "member" });
  expect(guri.isIn("ana", "ana/emilia")).toBe(true);
});

test("who becomes a guest while a conversation of theirs is closed does, and nothing is heard there while they are one", async () => {
  await invite("bea", "the password of bea");
  const channel = guri.enter("@bea", "ana");
  const { id: heard } = guri.send("the ropes", { channel, author: "ana" });
  const hear = () => guri.offers.before({ channel, plugin: "task-finder", person: "ana", heard });
  guri.save({ ...guri.find("c.id = ?", channel).at(-1), content: { text: "the ropes", offer: { to: "ana", goal: "g", plugin: "task-finder" } } });
  reopen();
  await emilia.ask("GET /channels");
  expect(guri.find("c.id = ?", channel).at(-1).content.closed).toBeTruthy();
  await emilia.ask("PUT /agents/bea/role", { role: "guest" });
  expect(guri.people.isGuest("bea")).toBe(true);
  expect(hear).toThrow("only a plugin that hears");
  await emilia.ask("PUT /agents/bea/role", { role: "member" });
  expect(hear).not.toThrow();
  await ana.ask("GET /channels");
  expect(guri.find("c.id = ?", channel).at(-1).content.offer).toMatchObject({ to: "ana" });
});

test("who loses their access holds nothing, and who comes back with another password is named in the channel", async () => {
  const root = guri.channelId("ana/emilia");
  const had = Buffer.from(guri.locks.open.get(root));
  const hers = (await options(emilia, "@ana")).filter(({ name }) => /\.(invite|remove)$/.test(name));
  expect(hers.map(({ confirm }) => confirm)).toEqual([expect.stringContaining("without one it is lost"), expect.stringContaining("without one it is lost")]);
  await emilia.ask("DELETE /agents/ana/password");
  expect(guri.locks.rowOf("ana").keys).toEqual({});
  expect(guri.locks.open.get(root)).not.toEqual(had);
  await invite("ana", "another password");
  expect(textsOf(talk())).toEqual(["the anchor is only ours", "a second anchor", "opened a chat", "opened a chat", "has a new key to read this: an invitation gave them another password"]);
  await invite("ana", "a third password");
  expect(talk().at(-1)).toMatchObject({ author: "ana", content: { text: "has a new key to read this: an invitation gave them another password", system: true } });
});

test("each folder has its own key in the keychain", () => {
  expect(keyNameOf(dir)).toEqual({ service: "guri", name: `messages of ${dir}` });
  expect(keyNameOf(join(dir, "other"))).not.toEqual(keyNameOf(dir));
});

test("a channel opens by itself after a bot is subscribed to it or to one inside, and not after it is taken out", async () => {
  const hers = await client(guri).login("ana", "a third password");
  const notes = (await hers.ask("POST /channels", { channel: "notes" })).join;
  guri.saveConfig({ ...guri.config, channels: { ...guri.config.channels, notes: { private: true, bots: [] } } });
  const inside = (await hers.ask("POST /channels", { channel: "notes/trip" })).join;
  guri.send("the lighthouse is closed", { channel: inside, author: "ana" });
  const isKept = () => guri.sql("SELECT key FROM channels WHERE id = ?", notes)[0].key.includes(".");
  expect(isKept()).toBe(false);
  for (const channel of [notes, inside]) {
    guri.attention.setLevel("guri", channel, "all");
    expect(isKept()).toBe(true);
    guri.attention.setLevel("guri", channel, "");
    expect(isKept()).toBe(false);
  }
  expect(textsOf(guri.find("c.id = ?", inside))).toEqual(["the lighthouse is closed"]);
});

test("the recovery code brings back what only one person held", async () => {
  const hers = await client(guri).login("ana", "a third password");
  const diary = (await hers.ask("POST /channels", { channel: "diary" })).join;
  guri.saveConfig({ ...guri.config, channels: { ...guri.config.channels, diary: { private: true, bots: [] } } });
  guri.send("dear diary, the tide was low", { channel: diary, author: "ana" });
  expect(guri.sql("SELECT key FROM channels WHERE id = ?", diary)[0].key).not.toContain(".");
  const { copy: code } = await hers.ask("POST /code", { password: "a third password" });
  expect((await options(hers, "profile")).map(({ name }) => name)).toEqual(expect.arrayContaining(["security.code", "security.recover"]));

  const back = await invite("ana", "a fourth password");
  reopen();
  expect(await back.ask(`GET /messages?channel=${diary}`)).toMatchObject([{ content: { text: "Closed until one of its people logs in with their password", system: true } }]);
  await expect(back.ask("PUT /code", { code: "0000" })).rejects.toMatchObject({ status: 403 });
  expect((await options(back, "profile")).find(({ name }) => name === "security.lost")).toMatchObject({ danger: true, change: { path: "POST /code", input: { giveUp: true } } });
  await expect(back.ask("POST /code", { password: "a fourth password" })).rejects.toMatchObject({ status: 409 });
  for (const input of [{}, { giveUp: true }]) await expect(back.ask("POST /code", input)).rejects.toMatchObject({ status: 400 });
  await expect(back.ask("POST /code", { password: "a third password", giveUp: true })).rejects.toMatchObject({ status: 401 });
  await Bun.sleep(1_050);
  await back.ask("PUT /code", { code });
  expect((await options(back, "profile")).some(({ name }) => name === "security.lost")).toBe(false);
  expect(textsOf(await back.ask(`GET /messages?channel=${diary}`))).toEqual(["dear diary, the tide was low"]);
  const { copy: another } = await back.ask("POST /code", { password: "a fourth password", renew: true });
  expect(another).not.toBe(code);
  await expect(back.ask("PUT /code", { code })).rejects.toMatchObject({ status: 403 });
  expect(textsOf(await back.ask(`GET /messages?channel=${diary}`))).toEqual(["dear diary, the tide was low"]);
  expect(outside()).not.toContain("diary, the tide");
});

test("the code that opens the key of the gateway is the one of who was the owner until the new one has theirs", async () => {
  const current = await client(guri).login("ana", "a fourth password");
  const opens = (code) => keyByCode(dir, code) === key.toString("base64");
  await emilia.ask("PUT /owner", { name: "ana", password: PASSWORD });
  expect(guri.find("c.path = 'guri/ana'").at(-1).content.text).toContain("Get a recovery code in your profile");
  for (const input of [{}, { renew: true }]) expect(opens((await emilia.ask("POST /code", { password: PASSWORD, ...input })).copy)).toBe(true);
  const { copy: last } = await emilia.ask("POST /code", { password: PASSWORD });
  const { copy: hers } = await current.ask("POST /code", { password: "a fourth password" });
  expect([opens(last), opens(hers)]).toEqual([false, true]);
  expect(opens((await emilia.ask("POST /code", { password: PASSWORD })).copy)).toBe(false);
  expect(opens(hers)).toBe(true);
  await current.ask("PUT /owner", { name: "emilia", password: "a fourth password" });
  expect(guri.find("c.path = 'guri/emilia'").at(-1).content.text).toContain("the one of an owner before you");
  expect(opens((await emilia.ask("POST /code", { password: PASSWORD })).copy)).toBe(true);
  guri.people.handOver("ana");
  guri.people.handOver("emilia"); // whose code still opens it
  expect(guri.find("c.path = 'guri/emilia'").at(-1).content.text).not.toContain("recovery code");
});

test("the owner turns it off without losing anything, and the gateway opens with the key still there", async () => {
  await expect(ana.ask("DELETE /encryption", { password: PASSWORD })).rejects.toThrow();
  await expect(emilia.ask("DELETE /encryption", { password: "wrong" })).rejects.toMatchObject({ status: 401 });
  await Bun.sleep(2_050);
  const before = guri.find("TRUE");
  expect(before.some(({ content }) => content.closed)).toBe(false);
  const { text } = await emilia.ask("DELETE /encryption", { password: PASSWORD });
  expect(text).toContain("in clear again");
  expect(text).toContain(`is still in ${copy}: take it away before`);
  expect([guri.sealed, guri.find("TRUE")]).toEqual([false, before]);
  reopen();
  expect(guri.find("TRUE")).toEqual(before);
  expect(await options(emilia)).toContainEqual(expect.objectContaining({ name: "encryption.state", value: "Off" }));
  guri.send("one more thing", { channel: "@ana", author: "emilia" });
  expect(outside()).toContain("one more thing");
});

test("decrypted and encrypted again without opening in between, the keychain has the key that opens", async () => {
  rmSync(copy);
  key = undefined; // somebody took it out by hand
  const { copy: code } = await emilia.ask("POST /encryption", { password: PASSWORD });
  const both = await Promise.allSettled([1, 2].map(() => emilia.ask("PUT /encryption", { code })));
  expect(both.map(({ status }) => status).sort()).toEqual(["fulfilled", "rejected"]);
  reopen();
  expect([guri.sealed, guri.find("TRUE").some(({ content }) => content.text)]).toEqual([true, true]);
});

test("nothing is encrypted with a key that the next gateway does not have", async () => {
  await emilia.ask("DELETE /encryption", { password: PASSWORD });
  rmSync(copy);
  const { copy: code } = await emilia.ask("POST /encryption", { password: PASSWORD });
  const stays = async () => {
    await expect(emilia.ask("PUT /encryption", { code })).rejects.toMatchObject({ status: 409, message: expect.stringContaining(`GURI_KEY, in the environment of the server, and come back to encrypt: ${key.toString("base64")}`) });
    expect([guri.sealed, existsSync(copy)]).toEqual([false, false]);
  };
  guri.keepKey = async () => false;
  await stays();
  Object.assign(guri, { given: false, keepKey: async () => true }); // GURI_KEY has another one, and goes before the keychain
  await stays();
  Object.assign(guri, { given: undefined, hasKeychain: false });
  expect((await options(emilia)).find(({ name }) => name === "encryption.code")).toMatchObject({ label: "Get the key", help: expect.stringContaining("GURI_KEY") });
  expect((await emilia.ask("POST /encryption", { password: PASSWORD })).copy).toBe(key.toString("base64"));
  Object.assign(guri, { given: true, keepKey: async () => false });
  expect((await emilia.ask("PUT /encryption", { code })).text).toContain("Their key is in GURI_KEY");
  reopen();
  expect(guri.sealed).toBe(true);
});
