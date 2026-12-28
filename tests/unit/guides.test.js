/** The guides, as the bots read them: in a turn that runs in its machine, of the false boat of tests/boat.js, and with call. */
import { afterAll, expect, test } from "bun:test";
import { mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { request } from "../../src/agent-api.js";
import { at, openBoat, turnOn } from "../boat.js";
import { ROOT, addPlugin, close, createData, provider, say } from "../setup.js";

const dir = createData();
const skills = join(dir, "plugins", "lamp", "skills");
const guide = (name, text) => {
  mkdirSync(join(skills, name), { recursive: true });
  writeFileSync(join(skills, name, "SKILL.md"), text);
};
addPlugin(dir, "lamp", "export const open = () => {};", { "lamp/ui/open": { function: "open", help: "opens it" } });
guide("use-lamp", "---\nname: use-lamp\ndescription: Turn on the lamp\n---\n\nPress it.\n");
guide("make-plugin", "---\ndescription: FORGED\n---\n");
writeFileSync(join(skills, "use-lamp", "other.md"), "SECRET");
writeFileSync(join(dir, "SKILL.md"), "description: SECRET\n");
mkdirSync(join(skills, "linked"));
symlinkSync(join(dir, "SKILL.md"), join(skills, "linked", "SKILL.md"));
symlinkSync(dir, join(skills, "folder"));
addPlugin(dir, "desk", "export const open = () => {};", { "desk/ui/open": { function: "open", help: "opens it" } });
mkdirSync(join(dir, "elsewhere", "stolen"), { recursive: true });
writeFileSync(join(dir, "elsewhere", "stolen", "SKILL.md"), "description: SECRET\n");
symlinkSync(join(dir, "elsewhere"), join(dir, "plugins", "desk", "skills"));

const boat = openBoat();
const guri = turnOn(boat, {}, dir);
afterAll(() => { close(guri); boat.close(); });

const get = async (path, method = "GET") => {
  const { status, body } = await request(guri, { method, path }, at(guri));
  return { status, ...JSON.parse(body) };
};

test("the list has the guides of guri and of its plugins, each in a line, and no link", async () => {
  const { text } = await get("/guides");
  expect(text.split("\n").map((line) => line.split(": ")[0])).toEqual(["edit-config", "make-plugin", "use-paths", "use-lamp"]);
  expect(text).toContain("use-lamp: Turn on the lamp");
  expect(text).toContain("make-plugin: Add a provider");
  expect(text).not.toMatch(/FORGED|SECRET/);
});

test("only a guide is read, and nothing is written", async () => {
  expect((await get("/guides/use-lamp")).text).toEndWith("Press it.\n");
  for (const name of ["linked", "folder", "stolen", "nothing", "..", "../..", "../../plugins/lamp/skills/use-lamp", "use-lamp/other.md", "use-lamp/../use-lamp", join(dir, "SKILL.md")]) {
    const { status, text } = await get(`/guides/${encodeURIComponent(name).replaceAll(".", "%2E")}`);
    expect([name, status, text]).toEqual([name, 404, undefined]);
  }
  for (const method of ["POST", "PUT", "PATCH", "DELETE"]) expect((await get("/guides/use-lamp", method)).status).toBe(404);
});

test("the prompt says how to read them, and a command in the machine gets a long one whole, in parts", async () => {
  const whole = readFileSync(join(ROOT, "skills", "use-paths", "SKILL.md"), "utf8");
  let read = "";
  for (let from = 0; from !== undefined;) {
    provider.answers = [[["bash", { command: `curl -s -H "Authorization: Bearer $GURI_TOKEN" "$GURI_URL/guides/use-paths?from=${from}"` }]], "done"];
    await say(guri, "@guri read it");
    const { text } = JSON.parse(provider.requests.at(-1).messages.at(-1).content[0].content);
    const [, part, next] = text.match(/^([^]*?)(?:\n\[it goes on: ask for it from (\d+) of \d+\])?$/);
    read += part;
    from = next && Number(next);
  }
  expect(read).toBe(whole);
  expect(provider.requests.at(-1).system).toContain("GET /guides lists them and GET /guides/:name reads one");
}, 30_000);
