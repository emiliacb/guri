import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { join } from "node:path";
import { imageOf, readPixels } from "../../src/stickers.js";
import { ask, close, createData, createGuri, provider, say } from "../setup.js";
import { discOf } from "../stickers.js";

const FILE = /^[0-9a-f]{16}\.webp$/;
const small = discOf(40, 40).toString("base64");
const change = (guri, name, picture, person = "emilia") => ask(guri, "PATCH /agents/:name", { name, picture }, `guri/${person}`, person);
const byGuri = async (guri, name) => {
  provider.answers = [[["profile", { name, picture: small }]], "done"];
  await say(guri, "change it", "guri/emilia");
  return JSON.stringify(provider.requests.at(-1).messages);
};

test("a picture is the square in the middle of what came, small and written again", async () => {
  const guri = createGuri();
  const [width, height] = [600, 200];
  const rows = Buffer.concat(Array.from({ length: height }, () => Buffer.concat([Buffer.alloc(1), ...Array.from({ length: width }, (_, x) => Buffer.from(x < 200 ? [255, 0, 0, 255] : x < 400 ? [0, 160, 0, 255] : [0, 0, 255, 255]))])));
  for (const [w, h, turn] of [[width, height, 0], [height, width, 90]]) {
    const bytes = await imageOf(width, height, rows).rotate(turn).png().bytes();
    expect(await new Bun.Image(bytes).metadata()).toMatchObject({ width: w, height: h });
    expect(await change(guri, "emilia", Buffer.from(bytes).toString("base64"))).toBe("emilia: it has another picture");
    const { picture } = guri.agent("emilia");
    expect(picture).toMatch(FILE);
    const kept = await Bun.file(join(guri.images, picture)).bytes();
    expect(await new Bun.Image(kept).metadata()).toEqual({ width: 256, height: 256, format: "webp" });
    const [, red, green, blue] = (await readPixels(new Bun.Image(kept).resize(1, 1, { fit: "fill" }))).pixels; // the color of all of it
    expect([green > 150, red < 10, blue < 10]).toEqual([true, true, true]);
  }
  const { picture } = guri.agent("emilia");
  expect(await (await guri.call("GET /images/:name", { name: picture }, { person: "ana" })).bytes()).toHaveLength((await Bun.file(join(guri.images, picture)).bytes()).length);
  expect(await change(guri, "emilia", "-")).toContain("little animal again");
  expect(guri.agent("emilia").picture).toBeNull();
  expect(guri.logOf("agents", "emilia").at(-1)).toMatchObject({ by: "emilia", was: { picture } });
  close(guri);
});

test("what is not an image, or is too large, is not a picture", async () => {
  const guri = createGuri();
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"><script>1</script></svg>';
  for (const given of [Buffer.from(svg).toString("base64"), "https://example.com/a.png", Buffer.alloc(5 * 1024 ** 2).toString("base64"), discOf(400, 10).toString("base64")]) expect(await change(guri, "emilia", given)).toContain("cannot be a picture");
  expect(await change(guri, "emilia", "")).toContain("that file is empty");
  expect(guri.agent("emilia").picture).toBeNull();
  close(guri);
});

test("each person changes their own, an admin the ones of the bots, and a bot its own and the ones of the bots that it created", async () => {
  const guri = createGuri();
  expect(await change(guri, "guri", small, "ana")).toContain("only an admin can");
  guri.people.give("ana", "admin", "emilia");
  expect(await change(guri, "guri", small, "ana")).toContain("another picture");
  expect(await change(guri, "emilia", small, "ana")).toContain("only emilia can change");
  await ask(guri, "POST /agents", { name: "helper", model: "sonnet" });
  provider.answers = [[["agent", { name: "chef", model: "sonnet" }]], "done"];
  await say(guri, "create a cook", "guri/emilia");
  await change(guri, "guri", "-");
  for (const name of ["guri", "chef"]) {
    expect(await byGuri(guri, name)).toContain(`${name}: it has another picture`);
    expect(guri.agent(name).picture).toMatch(FILE);
  }
  expect(await byGuri(guri, "helper")).toContain("the ones of the bots that it created");
  expect(await byGuri(guri, "emilia")).toContain("only emilia can change");
  expect([guri.agent("helper").picture, guri.agent("emilia").picture]).toEqual([null, null]);
  close(guri);
});

test("a database from before the pictures opens with them", async () => {
  const dir = createData();
  close(createGuri(dir));
  const db = new Database(join(dir, "chat.db"));
  for (const column of ["picture", "creator"]) db.exec(`ALTER TABLE agents DROP COLUMN ${column}`);
  db.close();
  const guri = createGuri(dir);
  expect(await change(guri, "guri", small)).toContain("another picture");
  close(guri);
});
