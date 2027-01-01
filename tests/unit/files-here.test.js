/** The bytes of the files that an agent shares: the ones that the gateway keeps, and who reaches them after a person is gone. With the computers of tests/boat.js. */
import { afterEach, expect, setDefaultTimeout, test } from "bun:test";
import { existsSync, readdirSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { serve } from "../../src/server.js";
import { at, openBoat, turnOn } from "../boat.js";
import { openBucket } from "../bucket.js";
import { client, close, newPort, openGuri, until } from "../setup.js";

const { folderOf } = await import("../../plugins/files/folder.js"); // only after guri, which says where its own package is

setDefaultTimeout(20_000); // each one starts computers and programs
let boat;
let bucket;
let guri;
afterEach(() => {
  guri.close();
  close(guri);
  boat.close();
  bucket?.close();
  bucket = undefined;
});

const useBucket = () => {
  bucket = openBucket();
  guri.config.plugins = { ...guri.config.plugins, files: { endpoint: bucket.url, bucket: bucket.name, access_key_id: bucket.id, pause: false } };
  guri.saveConfig(guri.config);
  guri.keys["files-secret-key"] = bucket.secret;
  guri.readPaths();
};

async function start() {
  boat = openBoat();
  guri = turnOn(boat);
  guri.saveConfig(guri.config = { ...guri.config, server: { listen: `127.0.0.1:${newPort()}` } });
  guri.close = serve(guri);
  return { emilia: await client(guri).login("emilia"), ana: await client(guri).login("ana") };
}
const whoOf = (person) => ({ ...at(guri, "guri", guri.pathOf("@guri", person), person), host: "boat" });
const runs = (command, person = "emilia") => guri.call("bash/run", { command }, whoOf(person));
const share = (path, person = "emilia") => guri.call("file/share", { path }, whoOf(person));
const rows = async (screen) => (await screen.ask("GET /files/tree")).rows;
const fileOf = (screen, { id }) => screen.raw(`GET /files/${id}/file`);
/** What is in the folder of the shared files, whoever it is of. */
const kept = () => existsSync(join(guri.dir, "files")) ? readdirSync(join(guri.dir, "files"), { recursive: true }).filter((name) => name.includes("/")) : [];

test("without a bucket a shared file of a direct message is of its person, and comes as a download", async () => {
  const { emilia, ana } = await start();
  expect((await emilia.ask("GET /files")).rows[0].text).toContain("Ask an agent to share a file");
  await runs("printf '<script>1</script>' > \"it's ñ.html\"");
  expect((await share("it's ñ.html")).text).toContain("Everybody there sees it");
  const [row, ...others] = await rows(emilia);
  expect([row.title, others]).toEqual(["it's ñ.html", []]);
  const answer = await fileOf(emilia, row);
  expect(await answer.text()).toBe("<script>1</script>");
  expect(Object.fromEntries(["content-type", "content-disposition", "content-security-policy", "x-content-type-options"].map((name) => [name, answer.headers.get(name)]))).toEqual({
    "content-type": "application/octet-stream", "content-disposition": "attachment; filename*=UTF-8''it%27s%20%C3%B1.html", "content-security-policy": "default-src 'none'; sandbox", "x-content-type-options": "nosniff",
  });

  expect(await rows(ana)).toEqual([]);
  expect((await fileOf(ana, row)).status).toBe(404);
  expect((await fileOf(client(guri), row)).status).toBe(401);
  await expect(ana.ask(`DELETE /files/${row.id}`)).rejects.toThrow("nothing like that");
  await expect(emilia.ask(`POST /files/${row.id}/open`)).rejects.toThrow("no file");
  for (const id of ["..%2F..%2Ffiles.key", "999999"]) expect((await fileOf(emilia, { id })).status).toBe(404);

  const [folder] = readdirSync(join(guri.dir, "files"));
  expect(folder).toMatch(/^[0-9a-f]{32}$/);
  expect([join("files"), join("files", folder), join("files", folder, readdirSync(join(guri.dir, "files", folder)).sort()[0])].map((path) => statSync(join(guri.dir, path)).mode & 0o777)).toEqual([0o700, 0o700, 0o600]);
  await emilia.ask(`DELETE /files/${row.id}`);
  expect([await rows(emilia), kept()]).toEqual([[], []]);
});

test("a file of several parts arrives whole, and what the computer says of it is not believed", async () => {
  const { emilia } = await start();
  await runs("head -c 5000000 /dev/urandom > big.bin; head -c 104857601 /dev/zero > huge.bin; mkdir app; echo A=1 > app/.env; ln -s app/.env notes.txt; ln -s /etc/hosts hosts.txt");
  await share("big.bin");
  const [row] = await rows(emilia);
  const sum = new Bun.CryptoHasher("sha256").update(await (await fileOf(emilia, row)).arrayBuffer()).digest("hex");
  expect((await runs("shasum -a 256 big.bin")).output ?? await runs("shasum -a 256 big.bin")).toContain(sum);
  await emilia.ask(`DELETE /files/${row.id}`);
  for (const [path, said] of [["huge.bin", "100 MB"], ["app/.env", "is not shared"], ["notes.txt", "is not shared"], ["hosts.txt", "of the home"], ["nothing", "no file"]]) await expect(share(path)).rejects.toThrow(said);

  for (const [answer, said] of [['{"size":200000000,"data":""}', "100 MB"], ['{"size":9,"data":""}', "changed"], ['{"size":3,"data":"YWFhYWFhYWFh"}', "changed"], ['{"size":-1,"data":""}', "changed"]]) {
    boat.program("node", `#!/bin/sh\nprintf '%s' '${answer}'\n`);
    await expect(share("big.bin")).rejects.toThrow(said);
  }
  expect(kept()).toEqual([]);
});

test("bytes that did not get to be listed are not kept, and what is being written is", async () => {
  await start();
  await runs("echo one > one.txt");
  await share("one.txt");
  const folder = join(guri.dir, "files", readdirSync(join(guri.dir, "files"))[0]);
  const names = () => readdirSync(folder).sort();
  const listed = names();
  const stops = async function* () { yield Buffer.from("two"); throw new Error("it stops"); };
  await expect(folderOf({ dir: guri.dir, person: "emilia" }).add(stops())).rejects.toThrow("it stops");
  expect(names()).toEqual(listed);

  const long = new Date(Date.now() - 2 * 3_600_000);
  const old = ["a".repeat(16), `${"b".repeat(16)}.half`, `${"c".repeat(16)}.json.half`];
  const now = ["d".repeat(16), `${"e".repeat(16)}.half`];
  for (const name of [...old, ...now]) writeFileSync(join(folder, name), "x");
  for (const name of [...old, ...listed]) utimesSync(join(folder, name), long, long);
  await share("one.txt");
  expect(names()).toEqual(expect.arrayContaining([...listed, ...now]));
  expect(names()).toHaveLength(6);
});

test("what was shared before there was a bucket is still there after, and new ones go to it", async () => {
  const { emilia } = await start();
  await runs("echo one > one.txt; echo two > two.txt");
  await share("one.txt");
  expect(JSON.stringify(await emilia.ask("GET /files/settings"))).toContain("With a bucket it gets them back");
  useBucket();
  await share("two.txt");
  const [two, one] = await rows(emilia);
  expect([two.title, one.title, kept().length]).toEqual(["two.txt", "one.txt", 2]);
  expect(await (await fileOf(emilia, one)).text()).toBe("one\n");
  expect(await (await fetch((await emilia.ask(`POST /files/${two.id}/open`)).open)).text()).toBe("two\n");
});

test.each([["in the gateway", false], ["in the bucket", true]])("who gets the name of a person that was removed does not see their files, %s", async (_, inBucket) => {
  const { emilia, ana } = await start();
  if (inBucket) useBucket();
  await runs("echo private > hers.txt", "ana");
  await share("hers.txt", "ana");
  const [row] = await rows(ana);
  await emilia.ask("DELETE /agents/ana/password");
  await expect(share("hers.txt", "ana")).rejects.toThrow("no access anymore"); // from a turn that goes on
  const { code } = await emilia.ask("POST /invites", { name: "ana" });
  await client(guri).ask("PUT /agents/ana/password", { password: "another one", code });
  const next = await client(guri).login("ana", "another one");
  expect(await rows(next)).toEqual([]);
  expect((await fileOf(next, row)).status).toBe(404);
  await expect(next.ask(`POST /files/${row.id}/open`)).rejects.toThrow("nothing like that");
  await expect(share("hers.txt", "ana")).rejects.toThrow("no file"); // their computer is a new one
  await runs("echo new > hers.txt", "ana");
  await share("hers.txt", "ana");
  expect(await rows(next)).toHaveLength(1);
});

test.each([["in the gateway", false], ["in the bucket", true]])("nobody reaches what was shared before guri started from zero, %s", async (_, inBucket) => {
  const { emilia, ana } = await start();
  if (inBucket) useBucket();
  for (const [person, screen] of [["emilia", emilia], ["ana", ana]]) {
    await runs("echo private > mine.txt", person);
    await share("mine.txt", person);
    expect(await rows(screen)).toHaveLength(1);
  }
  let restarts = 0;
  guri.restart = () => restarts++;
  const typed = { BOAT_API_KEY: guri.keys["boat-api-key"], FILES_SECRET_KEY: guri.keys["files-secret-key"] }; // without them in the environment it would not open again
  Object.assign(process.env, inBucket ? typed : { BOAT_API_KEY: typed.BOAT_API_KEY });
  const { text } = await emilia.ask("POST /reset", { name: "emilia" }).finally(() => { for (const name of Object.keys(typed)) delete process.env[name]; });
  expect(text).not.toContain("A plugin kept");
  await until(() => restarts);
  const { dir, keys } = guri;
  guri.close();
  close(guri);
  guri = openGuri(dir);
  Object.assign(guri.keys, keys);
  guri.close = serve(guri);

  const { code } = await emilia.ask("POST /invites", { name: "ana" });
  await client(guri).ask("PUT /agents/ana/password", { password: "another one", code });
  for (const screen of [emilia, await client(guri).login("ana", "another one")]) expect(await rows(screen)).toEqual([]);
  expect(kept()).toEqual([]);
  if (inBucket) expect([...bucket.objects.keys()].filter((name) => name.startsWith("shared/"))).toHaveLength(2);
  else expect(readdirSync(join(dir, "before-reset", "files"))).toHaveLength(2);
});
