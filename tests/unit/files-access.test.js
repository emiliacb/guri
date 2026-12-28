/** Who reaches the messages of the shared files: only their person. The bytes have their own tests in files-here.test.js. */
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
  return { ...screens, share: async (person) => {
    const who = { ...at(guri, "guri", "terminal", person), host: "boat" };
    await guri.call("bash/run", { command: "echo one > secret-plan.txt" }, who);
    await guri.call("file/share", { path: "secret-plan.txt" }, who);
  } };
}
const rows = async (screen) => (await screen.ask("GET /files")).rows.filter(({ id }) => !["none", "new", "who"].includes(id));
const message = () => guri.find("m.content -> '$.data' IS NOT NULL OR m.content ->> '$.sealed' IS NOT NULL").find(({ content }) => content.data);

test("nobody else reads, joins, moves or deletes a shared file, nor a bot or a guest", async () => {
  const { emilia, ana, share } = await start();
  await share("ana");
  const [row] = await rows(ana);
  const { channel, path } = message();
  await ana.ask(`POST /files/${row.id}/move`, { folder: "trips/lisbon" });
  await emilia.ask("POST /files/folders", { name: "trips" });
  expect((await rows(ana)).map(({ title, inside }) => [title, inside[0].title, inside[0].inside[0].title])).toEqual([["trips", "lisbon", "secret-plan.txt"]]);
  expect((await rows(emilia)).map(({ title, inside }) => [title, inside])).toEqual([["trips", []]]);

  expect((await ana.ask("GET /files/tree")).rows.map(({ id, title }) => [id.split(" ")[0], title])).toEqual([["folder", "trips"]]);
  const { channel: folder } = message();
  for (const id of [channel, folder]) {
    await expect(emilia.ask("GET /channels/:channel".replace(":channel", id))).rejects.toThrow();
    await expect(emilia.ask(`GET /messages?channel=${id}`)).rejects.toThrow();
    await expect(emilia.ask(`PUT /channels/${id}/members/emilia`)).rejects.toThrow();
    await expect(emilia.ask("POST /files/folders", { name: "mine", inside: id })).rejects.toThrow("no folder");
  }
  await expect(emilia.ask(`POST /files/${row.id}/move`, { folder: "" })).rejects.toThrow("no file");
  await emilia.ask(`DELETE /files/${row.id}`);
  expect(message().content.text).toBe("secret-plan.txt");
  expect(JSON.stringify([await emilia.ask("GET /messages?q=secret-plan"), await emilia.ask("GET /channels")])).not.toMatch(/secret-plan|lisbon/);
  expect((await client(guri).raw("GET /files")).status).toBe(401);
  for (const place of ["terminal", "ana/guri"].filter((one) => guri.exists(one))) expect(guri.visible("guri", place).filter((one) => one.startsWith(path))).toEqual([]);
});

test("who gets the name of a person that was removed reads none of their messages, and a new password changes nothing", async () => {
  const { emilia, ana, share } = await start();
  await share("ana");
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
  const { emilia, ana, share } = await start();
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
