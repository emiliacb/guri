/** Who reaches the messages of the shared files: only their person. The bytes have their own tests in files-here.test.js. */
import { afterEach, expect, setDefaultTimeout, test } from "bun:test";
import { serve } from "../../src/server.js";
import { at, openBoat, turnOn } from "../boat.js";
import { PASSWORD, client, close, newPort } from "../setup.js";

const { folderOf } = await import("../../plugins/files/folder.js"); // only after guri, which says where its own package is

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
  return { ...screens, share: async (person) => {
    const who = { ...at(guri, "guri", "terminal", person), host: "boat" };
    await guri.call("bash/run", { command: "echo one > secret-plan.txt" }, who);
    await guri.call("file/share", { path: "secret-plan.txt" }, who);
  } };
}
const rows = async (screen) => (await screen.ask("GET /files/tree")).rows;
const message = () => guri.find("m.content -> '$.data' IS NOT NULL OR m.content ->> '$.sealed' IS NOT NULL").find(({ content }) => content.data?.id);

test("nobody else reads, joins, moves or deletes a shared file, nor a bot or a guest", async () => {
  const { emilia, ana, share } = await start();
  await share("ana");
  const [row] = await rows(ana);
  const { channel, path } = message();
  await ana.ask(`POST /files/${row.id}/move`, { folder: "trips/lisbon" });
  await emilia.ask("POST /files/folders", { name: "trips" });
  expect((await rows(ana)).map(({ title, inside }) => [title, inside[0].title, inside[0].inside[0].title])).toEqual([["trips", "lisbon", "secret-plan.txt"]]);
  expect((await rows(emilia)).map(({ title, inside }) => [title, inside])).toEqual([["trips", []]]);

  expect((await ana.ask("GET /files")).rows.map(({ title, facts }) => [title, facts])).toEqual([["trips", ["", "1 file"]]]);
  const { channel: folder } = message();
  for (const id of [channel, folder]) {
    await expect(emilia.ask("GET /channels/:channel".replace(":channel", id))).rejects.toThrow();
    await expect(emilia.ask(`GET /messages?channel=${id}`)).rejects.toThrow();
    for (const one of [emilia, ana]) await expect(one.ask(`PUT /channels/${id}/members/emilia`)).rejects.toThrow();
    await expect(emilia.ask("POST /files/folders", { name: "mine", inside: id })).rejects.toThrow("no folder");
  }
  await expect(emilia.ask(`POST /files/${row.id}/move`, { folder: "" })).rejects.toThrow("no file");
  await expect(emilia.ask(`DELETE /files/${row.id}`)).rejects.toThrow("no file");
  expect(message().content.text).toBe("secret-plan.txt");
  expect(JSON.stringify([await emilia.ask("GET /messages?q=secret-plan"), await emilia.ask("GET /channels")])).not.toMatch(/secret-plan|lisbon/);
  expect((await client(guri).raw("GET /files")).status).toBe(401);
  for (const place of ["terminal", "ana/guri"].filter((one) => guri.exists(one))) expect(guri.visible("guri", place).filter((one) => one.startsWith(path))).toEqual([]);
});

test("who gets the name of a person that was removed reads none of their messages, and a new password changes nothing", async () => {
  const { emilia, ana, share } = await start();
  await share("ana");
  await rows(ana);
  const { channel } = message();
  await ana.ask("PUT /agents/ana/password", { password: "a new one", old: PASSWORD });
  expect(await rows(await client(guri).login("ana", "a new one"))).toHaveLength(1);
  await emilia.ask("DELETE /agents/ana/password");
  const { code } = await emilia.ask("POST /invites", { name: "ana" });
  await client(guri).ask("PUT /agents/ana/password", { password: "another one", code });
  const next = await client(guri).login("ana", "another one");
  expect(await rows(next)).toEqual([]);
  await expect(next.ask(`GET /messages?channel=${channel}`)).rejects.toThrow();
});

test("in an encrypted guri the file has no name in the database, and is listed and moved", async () => {
  const { emilia, share } = await start();
  const { copy: code } = await emilia.ask("POST /encryption", { password: PASSWORD });
  await emilia.ask("PUT /encryption", { code });
  const mine = await client(guri).login("ana");
  await share("ana");
  const [row] = await rows(mine);
  await mine.ask(`POST /files/${row.id}/move`, { folder: "trips" });
  expect((await rows(mine))[0].inside[0].title).toBe("secret-plan.txt");
  expect(JSON.stringify(guri.sql("SELECT json(content) AS content FROM messages WHERE channel = ?", message().channel))).not.toMatch(/secret-plan|"size"|"bot"/);
  expect(await rows(await client(guri).login("emilia"))).toEqual([]);
});

test("a folder is renamed, and deleted with its files only if the person knew how many", async () => {
  const { emilia, ana, share } = await start();
  await share("ana");
  const [file] = await rows(ana);
  await ana.ask(`POST /files/${file.id}/move`, { folder: "Trips/lisbon" });
  const [trips] = await rows(ana);
  const id = Number(trips.id.split(" ")[1]);
  const change = (name) => ana.ask(`PATCH /files/folders/${id}`, { name });
  await ana.ask("POST /files/folders", { name: "other" });
  await expect(change("other")).rejects.toThrow("already a folder");
  await expect(change("a/b")).rejects.toThrow("can only have");
  await expect(emilia.ask(`PATCH /files/folders/${id}`, { name: "mine" })).rejects.toThrow("no folder");
  await expect(emilia.ask(`DELETE /files/folders/${id}`, { files: 1 })).rejects.toThrow("no folder");
  await change("Travel");
  expect((await rows(ana)).map(({ title }) => title)).toEqual(["other", "travel"]);

  const deletes = trips.actions.at(-1);
  expect(deletes.confirm).toContain("1 file in it will be deleted too, and cannot be brought back");
  await expect(ana.ask(`DELETE /files/folders/${id}`, { files: 0 })).rejects.toThrow("1 file now");
  expect((await ana.raw(`GET /files/${file.id}/file`)).status).toBe(200);
  await ana.ask(`DELETE /files/folders/${id}`, { files: 1 });
  expect((await rows(ana)).map(({ title }) => title)).toEqual(["other"]);
  expect((await ana.raw(`GET /files/${file.id}/file`)).status).toBe(404);
  expect(message()).toBeUndefined();
  await ana.ask("POST /files/folders", { name: "travel" });
  expect((await rows(ana)).map(({ title, inside }) => [title, inside])).toEqual([["other", []], ["travel", []]]);
});

test("the message after one that was deleted has another id, or the screens would not get it", async () => {
  const { ana, share } = await start();
  await share("ana");
  const [{ id }] = await rows(ana);
  const last = guri.lastId();
  await ana.ask(`DELETE /files/${id}`);
  expect(message()).toBeUndefined();
  expect(guri.lastId()).toBe(last);
});

test("what was shared before there were messages is listed once, and does not come back", async () => {
  const { emilia, ana } = await start();
  const bytes = async function* () { yield Buffer.from("old"); };
  await folderOf({ dir: guri.dir, person: "ana" }).add({ name: "old.txt", bot: "guri" }, bytes());
  expect(await rows(emilia)).toEqual([]);
  const [row, ...others] = await rows(ana);
  expect([row.title, others]).toEqual(["old.txt", []]);
  await ana.ask(`DELETE /files/${row.id}`);
  expect(await rows(ana)).toEqual([]);
});

test("what stops in the middle of a listing goes on the next time, with each file once", async () => {
  const { ana } = await start();
  const folder = folderOf({ dir: guri.dir, person: "ana" });
  const bytes = async function* () { yield Buffer.from("old"); };
  for (const name of ["one.txt", "two.txt", "three.txt"]) await folder.add({ name, bot: "guri" }, bytes());
  const { dispatch } = guri;
  let left = 1;
  guri.dispatch = (message) => {
    if (message.content.data && !left--) throw new Error("it stopped");
    return dispatch.call(guri, message);
  };
  await expect(rows(ana)).rejects.toThrow();
  guri.dispatch = dispatch;
  expect((await rows(ana)).map(({ title }) => title).sort()).toEqual(["one.txt", "three.txt", "two.txt"]);
});

test("a file that is moved while its folder is deleted is not lost", async () => {
  const { ana, share } = await start();
  await share("ana");
  const [{ id }] = await rows(ana);
  const move = (folder) => ana.ask(`POST /files/${id}/move`, { folder });
  const trips = async () => (await rows(ana)).find(({ title }) => title === "trips");
  const isWhole = async () => {
    expect(JSON.stringify(await rows(ana))).toContain("secret-plan.txt");
    expect((await ana.raw(`GET /files/${id}/file`)).status).toBe(200);
  };
  await ana.ask("POST /files/folders", { name: "trips" });
  const erase = async (files) => ana.ask(`DELETE /files/folders/${(await trips()).id.split(" ")[1]}`, { files });
  await Promise.allSettled([move("trips"), erase(0)]);
  await isWhole();
  await move("trips");
  await Promise.allSettled([move(""), erase(1)]);
  if ((await rows(ana)).length) await isWhole(); // or it was deleted first, with its message
  else expect((await ana.raw(`GET /files/${id}/file`)).status).toBe(404);
});

test("what a bot shares is of its person, so nothing waits to be read where nobody can", async () => {
  const { ana, share } = await start();
  await share("ana");
  await rows(ana);
  expect([message().author, message().content.data.bot]).toEqual(["ana", "guri"]);
  expect((await ana.ask("GET /channels")).filter(({ unseen }) => unseen)).toEqual([]);
});

for (const isSealed of [false, true]) test(`who becomes a guest reaches no file, and has them again as a member${isSealed ? ", also encrypted" : ""}`, async () => {
  const { emilia, ana, share } = await start();
  await share("ana");
  const [{ id }] = await rows(ana);
  await ana.ask(`POST /files/${id}/move`, { folder: "trips" });
  if (isSealed) {
    const { copy: code } = await emilia.ask("POST /encryption", { password: PASSWORD });
    await emilia.ask("PUT /encryption", { code });
    ana.token = (await client(guri).login("ana")).token;
  }
  await emilia.ask("PUT /agents/ana/role", { role: "guest" });
  expect([(await ana.raw("GET /files")).status, (await ana.raw(`GET /files/${id}/file`)).status]).toEqual([403, 403]);
  await emilia.ask("PUT /agents/ana/role", { role: "member" });
  expect(JSON.stringify(await rows(await client(guri).login("ana")))).toContain("secret-plan.txt");
});

test("what is shared twice by an agent is listed once each time", async () => {
  const { ana, share } = await start();
  for (const count of [1, 2]) {
    await share("ana");
    await share("ana");
    for (const _ of [1, 2]) expect(await rows(ana)).toHaveLength(2 * count);
  }
  expect(guri.find("m.content -> '$.data' IS NOT NULL")).toHaveLength(4);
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

test("no folder gets the name of one that was deleted, or what is inside would not be seen", async () => {
  const { ana, share } = await start();
  await share("ana");
  const [{ id }] = await rows(ana);
  await ana.ask("POST /files/folders", { name: "trips" });
  const [folder] = await rows(ana);
  const number = folder.id.split(" ")[1];
  await ana.ask(`DELETE /files/folders/${number}`, { files: 0 });
  await expect(ana.ask(`POST /files/${id}/move`, { folder: `deleted-${number}` })).rejects.toThrow("was deleted");
  expect((await rows(ana)).map((row) => row.id)).toEqual([id]);
});
