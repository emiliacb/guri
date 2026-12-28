/** The files that an agent shares, with the computers of tests/boat.js and the S3 of tests/bucket.js. */
import { afterEach, expect, test } from "bun:test";
import { at, openBoat, turnOn } from "../boat.js";
import { openBucket } from "../bucket.js";
import { close } from "../setup.js";

let boat;
let bucket;
afterEach(() => {
  boat.close();
  bucket.close();
});

function start() {
  boat = openBoat();
  boat.program("node", `#!/bin/sh\nBUN_RUNTIME_TRANSPILER_CACHE_PATH=0 exec ${process.execPath} "$@"\n`);
  const guri = turnOn(boat);
  bucket = openBucket();
  guri.config.plugins = { ...guri.config.plugins, files: { endpoint: bucket.url, bucket: bucket.name, access_key_id: bucket.id, pause: false, seconds: 600 } };
  guri.saveConfig(guri.config);
  guri.keys["files-secret-key"] = bucket.secret;
  guri.readPaths();
  const who = { ...at(guri), host: "boat" };
  const share = (path) => guri.call("file/share", { path }, who);
  const rows = async (person = who.person) => (await guri.call("GET /files/tree", {}, { person })).rows;
  const link = async (row, person = who.person) => (await guri.call("POST /files/:id/open", row.actions[0].input, { person })).open;
  return { guri, who, share, rows, link, runs: (command) => guri.call("bash/run", { command }, who) };
}

test("a file that an agent shares is read with its link, is in the tab of its person only, and is taken back", async () => {
  const { guri, who, share, rows, link, runs } = start();
  await runs("mkdir out && printf '<h1>hi</h1>' > out/page.html");
  const { text } = await share("out/page.html");
  expect(text).toContain("1 hour");
  expect(text).not.toContain("http");
  const [row] = await rows();
  expect(row.title).toBe("page.html");
  const address = await link(row);
  const answer = await fetch(address);
  expect([await answer.text(), answer.headers.get("content-type")]).toEqual(["<h1>hi</h1>", "text/html; charset=utf-8"]);
  expect(await rows("somebody")).toEqual([]);
  await expect(link(row, "somebody")).rejects.toThrow("no file");
  await expect(guri.call("DELETE /files/:id", row.actions[1].input, { person: "somebody" })).rejects.toThrow("no file");
  expect(await rows()).toHaveLength(1);
  await guri.call("DELETE /files/:id", row.actions[1].input, { person: who.person });
  expect(await rows()).toEqual([]);
  expect((await fetch(address)).status).toBe(404);
  close(guri);
});

test("what was in the bucket before there were messages is listed, also if the bucket failed the first time", async () => {
  const { guri, who, share, rows, link, runs } = start();
  await runs("echo new > new.txt");
  const { placeOf } = await import("../../plugins/files/owners.js"); // only after guri, which says where its own package is
  const id = "0123456789abcdef";
  bucket.objects.set(`shared/${placeOf({ dir: guri.dir, person: who.person })}/${id}/guri/old notes.txt`, { bytes: Buffer.from("old"), at: new Date(0).toISOString(), type: "text/plain" });
  bucket.fail = { method: "GET", kind: "500" };
  await expect(share("new.txt")).rejects.toThrow();
  bucket.fail = undefined;
  await share("new.txt");
  const found = await rows();
  const page = await guri.call("GET /files", {}, { person: who.person });
  expect(page.rows.map(({ title, facts }) => [title, ...facts])).toEqual([["new.txt", "@guri", "4 B"], ["old notes.txt", "@guri", "3 B"]]);
  expect(await (await fetch(await link(found[1]))).text()).toBe("old");
  close(guri);
});

test("what is in the bucket is listed when it comes back, also if the person looked without it", async () => {
  const { guri, share, rows, runs } = start();
  await runs("echo new > new.txt");
  await share("new.txt");
  const { files } = guri.config.plugins;
  const use = (its) => {
    guri.saveConfig(guri.config = { ...guri.config, plugins: { ...guri.config.plugins, files: its } });
    guri.readPaths();
  };
  use({});
  expect(await rows()).toEqual([]);
  use(files);
  expect((await rows()).map(({ title }) => title)).toEqual(["new.txt"]);
  close(guri);
});

test("a file that reached the bucket, which then does not answer, is taken away", async () => {
  const { guri, share, rows, runs } = start();
  await runs("echo new > new.txt");
  await rows();
  bucket.fail = { method: "HEAD", match: "shared/", kind: "500" };
  await expect(share("new.txt")).rejects.toThrow();
  bucket.fail = undefined;
  expect([...bucket.objects.keys()].filter((name) => name.startsWith("shared/"))).toEqual([]);
  expect(await rows()).toEqual([]);
  close(guri);
});

test("a share that comes first to an empty bucket leaves it ready for the copies", async () => {
  const { guri, share, runs } = start();
  await runs("echo hi > page.txt");
  bucket.objects.clear();
  await share("page.txt");
  expect([...bucket.objects.keys()]).toContain("key");
  close(guri);
});

test("keys and logins are not shared, by their name or by the one that they lead to, nor what is out of the home", async () => {
  const { guri, share, rows, runs } = start();
  await runs("mkdir -p .ssh app && echo k > .ssh/known && echo A=1 > app/.env && echo A=1 > app/prod.env && ln -s app/.env notes.txt && ln -s /etc/hosts hosts.txt");
  await runs("cd app && touch prod.env.local secrets.json release.jks a.keystore a.ppk");
  for (const path of [".ssh/known", "app/.env", "app/prod.env", "app/prod.env.local", "app/secrets.json", "app/release.jks", "app/a.keystore", "app/a.ppk", "notes.txt"]) await expect(share(path)).rejects.toThrow("is not shared");
  await expect(share("hosts.txt")).rejects.toThrow("of the home");
  await expect(share("nothing")).rejects.toThrow("no file");
  expect(await rows()).toEqual([]);
  expect([...bucket.objects.keys()].filter((name) => name.startsWith("shared/"))).toEqual([]);
  close(guri);
});
