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
  const rows = async (person = who.person) => (await guri.call("GET /files", {}, { person })).rows.filter(({ actions }) => actions);
  return { guri, who, share, rows, runs: (command) => guri.call("bash/run", { command }, who) };
}

test("a file that an agent shares is read with its link, is in the tab of its person only, and is taken back", async () => {
  const { guri, who, share, rows, runs } = start();
  await runs("mkdir out && printf '<h1>hi</h1>' > out/page.html");
  const { text } = await share("out/page.html");
  expect(text).toContain("1 hour");
  const answer = await fetch(text.match(/\((http[^)]+)\)/)[1]);
  expect([await answer.text(), answer.headers.get("content-type")]).toEqual(["<h1>hi</h1>", "text/html; charset=utf-8"]);
  const [row] = await rows();
  expect(row.title).toBe("page.html");
  expect(await (await fetch(row.actions[0].open)).text()).toBe("<h1>hi</h1>");
  expect(await rows("somebody")).toEqual([]);
  await guri.call("DELETE /files/:id", row.actions[1].input, { person: "somebody" });
  expect(await rows()).toHaveLength(1);
  await guri.call("DELETE /files/:id", row.actions[1].input, { person: who.person });
  expect(await rows()).toEqual([]);
  expect((await fetch(row.actions[0].open)).status).toBe(404);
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
  for (const path of [".ssh/known", "app/.env", "app/prod.env", "notes.txt"]) await expect(share(path)).rejects.toThrow("is not shared");
  await expect(share("hosts.txt")).rejects.toThrow("of the home");
  await expect(share("nothing")).rejects.toThrow("no file");
  expect(await rows()).toEqual([]);
  expect([...bucket.objects.keys()].filter((name) => name.startsWith("shared/"))).toEqual([]);
  close(guri);
});
