/** Who reaches a shared file: whoever can read the conversation where it was shared, and the folders of each person. The bytes have their own tests in files-here.test.js. */
import { afterEach, expect, setDefaultTimeout, test } from "bun:test";
import { serve } from "../../src/server.js";
import { at, openBoat, turnOn } from "../boat.js";
import { PASSWORD, client, close, newPort } from "../setup.js";

setDefaultTimeout(60_000); // each one starts computers and programs
let boat;
let guri;
afterEach(() => {
  guri.close();
  close(guri);
  boat.close();
});

async function start() {
  boat = openBoat();
  guri = turnOn(boat);
  guri.saveConfig(guri.config = { ...guri.config, server: { listen: `127.0.0.1:${newPort()}` } });
  guri.close = serve(guri);
  const screens = { emilia: await client(guri).login("emilia"), ana: await client(guri).login("ana") };
  return { ...screens, share: async (person, channel = guri.pathOf("@guri", person)) => {
    const who = { ...at(guri, "guri", channel, person), host: "boat" };
    await guri.call("bash/run", { command: "echo one > secret-plan.txt" }, who);
    return guri.call("file/share", { path: "secret-plan.txt" }, who);
  } };
}
const rows = async (screen) => (await screen.ask("GET /files/tree")).rows;
const message = () => guri.find("m.content ->> '$.attaches' = 1")[0];
const download = async (screen, { id }) => (await screen.raw(`GET /files/${id}/file`)).status;
const titles = (row) => row.actions.map(({ title }) => title);
const folderId = ({ id }) => Number(id.split(" ")[1]);

test("a file of a channel is of who can read it, when they ask for it, and only who asked stops sharing it", async () => {
  const { emilia, ana, share } = await start();
  await emilia.ask("POST /channels", { channel: "plans" });
  await emilia.ask("PATCH /channels/:channel".replace(":channel", guri.channelId("plans")), { private: true });
  await share("emilia", "plans");
  const [row] = await rows(emilia);
  const { id: channel } = { id: guri.channelId("plans") };
  expect(await rows(ana)).toEqual([]);
  expect(await download(ana, row)).toBe(404);
  await expect(ana.ask(`DELETE /files/${row.id}`)).rejects.toThrow("nothing like that");
  await expect(ana.ask(`POST /files/${row.id}/move`, { folder: "mine" })).rejects.toThrow("no file");

  await emilia.ask(`PUT /channels/${channel}/members/ana`);
  const [seen] = await rows(ana);
  expect([seen.id, seen.title, await download(ana, row)]).toEqual([row.id, "secret-plan.txt", 200]);
  expect((await ana.ask("GET /files")).rows[0].facts).toEqual(["guri for emilia", "#plans", "4 B"]);
  expect((await ana.ask(`GET /messages?channel=${channel}`)).find(({ id }) => id === row.id).content.attached).toEqual({ about: "4 B", does: "save", path: "GET /files/:id/file" });
  expect(titles(row)).toContain("stop sharing it");
  expect(titles(seen)).not.toContain("stop sharing it");
  await expect(ana.ask(`DELETE /files/${row.id}`)).rejects.toThrow("only who asked");

  await emilia.ask(`DELETE /channels/${channel}/members/ana`);
  expect([await rows(ana), await download(ana, row)]).toEqual([[], 404]);
});

for (const isSealed of [false, true]) test(`who asked and left stops sharing it, without reading it, and nobody else does${isSealed ? ", also encrypted" : ""}`, async () => {
  const { emilia, ana, share } = await start();
  if (isSealed) {
    const { copy: code } = await emilia.ask("POST /encryption", { password: PASSWORD });
    await emilia.ask("PUT /encryption", { code });
    ana.token = (await client(guri).login("ana")).token;
  }
  await emilia.ask("POST /channels", { channel: "plans" });
  const channel = guri.channelId("plans");
  await emilia.ask(`PATCH /channels/${channel}`, { private: true });
  await emilia.ask(`PUT /channels/${channel}/members/ana`);
  await share("ana", "plans");
  const [row] = await rows(emilia);
  await expect(emilia.ask(`DELETE /files/${row.id}`)).rejects.toThrow("only who asked");
  await emilia.ask(`DELETE /channels/${channel}/members/ana`);
  expect([await rows(ana), await download(ana, row), await download(emilia, row)]).toEqual([[], 404, 200]);
  const view = async (screen) => (await screen.ask("GET /files")).rows;
  const [left] = await view(ana);
  expect([left.id, left.title, left.status, left.facts, titles(left)]).toEqual([row.id, "secret-plan.txt", "Where you are not anymore", ["", "", "4 B"], ["stop sharing it"]]);
  expect((await view(emilia)).map(({ status }) => status)).toEqual([undefined]); // not of who did not ask for it
  await expect(ana.ask(`POST /files/${row.id}/move`, { folder: "mine" })).rejects.toThrow("no file");
  await ana.ask(left.actions[0].path.replace(":id", left.actions[0].input.id));
  expect([await rows(emilia), await download(emilia, row), message()]).toEqual([[], 404, undefined]);
  expect((await view(ana)).map(({ id }) => id)).toEqual(["none"]);
});

test("a file of a direct message is only of the two", async () => {
  const { emilia, ana, share } = await start();
  await share("ana");
  const [row] = await rows(ana);
  expect([await rows(emilia), await download(emilia, row)]).toEqual([[], 404]);
  await ana.ask(`PATCH /messages/${row.id}`, { text: "another name" });
  expect((await rows(ana)).map(({ title }) => title)).toEqual(["secret-plan.txt"]);
});

test("what is shared in a chat that no person reads is attached where the person asked", async () => {
  const { ana, share } = await start();
  const { placesOf } = guri.chats;
  guri.chats.placesOf = () => ["of/agents", "terminal"];
  await share("ana");
  guri.chats.placesOf = placesOf;
  expect([message().channel, (await rows(ana)).length]).toEqual([guri.channelId("terminal"), 1]);
});

test("each person has their own folders, and deleting one leaves its files", async () => {
  const { emilia, ana, share } = await start();
  await share("ana", "terminal");
  const [file] = await rows(ana);
  await ana.ask(`POST /files/${file.id}/move`, { folder: "Trips/lisbon" });
  expect((await rows(ana)).map(({ title, inside }) => [title, inside[0].title, inside[0].inside[0].title])).toEqual([["Trips", "lisbon", "secret-plan.txt"]]);
  expect((await rows(emilia)).map(({ title }) => title)).toEqual(["secret-plan.txt"]);
  expect((await ana.ask("GET /files")).rows.map(({ title, facts }) => [title, facts])).toEqual([["Trips", ["", "", "1 file"]]]);

  const [trips] = await rows(ana);
  const id = folderId(trips);
  const change = (name) => ana.ask(`PATCH /files/folders/${id}`, { name });
  await ana.ask("POST /files/folders", { name: "other" });
  await expect(change("other")).rejects.toThrow("already a folder");
  await expect(change("a/b")).rejects.toThrow("cannot have /");
  await expect(emilia.ask(`PATCH /files/folders/${id}`, { name: "mine" })).rejects.toThrow("no folder");
  await expect(emilia.ask(`DELETE /files/folders/${id}`)).rejects.toThrow("no folder");
  await expect(emilia.ask("POST /files/folders", { name: "mine", inside: id })).rejects.toThrow("no folder");
  await change("Travel");
  expect((await rows(ana)).map(({ title }) => title)).toEqual(["other", "Travel", ...[]]);

  const travel = (await rows(ana))[1];
  expect(travel.actions.at(-1).confirm).toContain("Its 1 file stay");
  await ana.ask(`DELETE /files/folders/${id}`);
  expect((await rows(ana)).map(({ title }) => title)).toEqual(["other", "secret-plan.txt"]);
  expect(await download(emilia, file)).toBe(200);
  await expect(ana.ask(`POST /files/${file.id}/move`, { folder: `deleted-${id}` })).rejects.toThrow("was deleted");
  await ana.ask(`POST /files/${file.id}/move`, { folder: "travel" });
  await ana.ask(`POST /files/${file.id}/move`, { folder: "" });
  expect((await rows(ana)).map(({ title }) => title)).toEqual(["other", "travel", "secret-plan.txt"]);
});

test("nobody else reads, joins, moves or deletes the folders of a person, nor a bot", async () => {
  const { emilia, ana, share } = await start();
  await share("ana");
  const [row] = await rows(ana);
  await ana.ask(`POST /files/${row.id}/move`, { folder: "trips" });
  const [{ channel, path }] = guri.find("m.content -> '$.data.file' IS NOT NULL");
  await expect(emilia.ask("GET /channels/:channel".replace(":channel", channel))).rejects.toThrow();
  await expect(emilia.ask(`GET /messages?channel=${channel}`)).rejects.toThrow();
  for (const one of [emilia, ana]) await expect(one.ask(`PUT /channels/${channel}/members/emilia`)).rejects.toThrow();
  await expect(emilia.ask(`POST /files/${row.id}/move`, { folder: "" })).rejects.toThrow("no file");
  await expect(emilia.ask(`DELETE /files/${row.id}`)).rejects.toThrow("nothing like that");
  expect(JSON.stringify([await emilia.ask("GET /messages?q=secret-plan"), await emilia.ask("GET /channels")])).not.toMatch(/secret-plan|trips/);
  expect((await client(guri).raw("GET /files")).status).toBe(401);
  for (const place of ["terminal", "guri/ana"].filter((one) => guri.exists(one))) expect(guri.visible("guri", place).filter((one) => one.startsWith(path))).toEqual([]);
});

test("who gets the name of a person that was removed reads none of their messages, and a new password changes nothing", async () => {
  const { emilia, ana, share } = await start();
  await share("ana");
  const [row] = await rows(ana);
  await ana.ask("PUT /agents/ana/password", { password: "a new one", old: PASSWORD });
  expect(await rows(await client(guri).login("ana", "a new one"))).toHaveLength(1);
  await emilia.ask("DELETE /agents/ana/password");
  const { code } = await emilia.ask("POST /invites", { name: "ana" });
  await client(guri).ask("PUT /agents/ana/password", { password: "another one", code });
  const next = await client(guri).login("ana", "another one");
  expect([await rows(next), await download(next, row)]).toEqual([[], 404]);
});

test("a removed line says so, and the next message has another id", async () => {
  const { ana, share } = await start();
  await share("ana");
  const [{ id }] = await rows(ana);
  const last = guri.lastId();
  await ana.ask(`DELETE /files/${id}`);
  expect([message(), guri.lastId()]).toEqual([undefined, last]);
  expect(guri.find("m.id = ?", id)[0].content.text).toBe("secret-plan.txt is not shared anymore");
});

for (const isSealed of [false, true]) test(`a guest takes a file of a channel that they are in, without the Files tab${isSealed ? ", also encrypted" : ""}`, async () => {
  const { emilia, ana, share } = await start();
  if (isSealed) {
    const { copy: code } = await emilia.ask("POST /encryption", { password: PASSWORD });
    await emilia.ask("PUT /encryption", { code });
    ana.token = (await client(guri).login("ana")).token;
  }
  await emilia.ask("POST /channels", { channel: "plans" });
  await share("emilia", "plans");
  const [row] = await rows(emilia);
  if (isSealed) expect(JSON.stringify(guri.sql("SELECT json(content) AS content FROM messages WHERE id = ?", row.id))).not.toMatch(/secret-plan|"bot"/);
  await emilia.ask("PUT /agents/ana/role", { role: "guest" });
  expect(await download(ana, row)).toBe(404);
  await emilia.ask(`PUT /channels/${guri.channelId("plans")}/members/ana`);
  expect([(await ana.raw("GET /files")).status, await download(ana, row)]).toEqual([403, 200]);
});

test("where channels start private, each person has their own files", async () => {
  const { emilia, ana, share } = await start();
  guri.saveConfig(guri.config = { ...guri.config, defaults: { ...guri.config.defaults, private: true } });
  for (const [person, screen] of [["emilia", emilia], ["ana", ana]]) {
    await share(person);
    const [{ id }] = await rows(screen);
    await screen.ask(`POST /files/${id}/move`, { folder: "trips/lisbon" });
    expect((await rows(screen))[0].inside[0].inside[0].id).toBe(id);
  }
});
