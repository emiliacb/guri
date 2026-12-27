/** What the owner does once, in the settings, to use Gmail and Calendar. */
import { afterAll, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { client, close, createGateway, createGuri } from "../setup.js";

const ID = "123-abc.apps.googleusercontent.com";
const guri = createGateway();
guri.opened = guri.config;
const [emilia, ana] = [await client(guri).login("emilia"), await client(guri).login("ana")];
afterAll(() => guri.close());
const config = () => JSON.parse(readFileSync(join(guri.dir, "config.json"), "utf8"));
const optionsOf = async (who = guri) => {
  const { sections } = await who.call("GET /settings", { section: "plugins" }, { person: "emilia" });
  return Object.fromEntries(sections[0].groups.find(({ title }) => title === "Gmail and Calendar").options[0].items[0].options.map((one) => [one.name.split(".").at(-1), one]));
};
const missing = async () => (await optionsOf()).missing.help;

test("the settings say each step, with its link and the exact address", async () => {
  const { missing: first, address, list, ...steps } = await optionsOf();
  expect(first).toMatchObject({ value: "2 things", help: "The client ID (step 8), and the client secret (step 9). Do the steps in order: guri cannot see what you did in Google" });
  expect(address.help).toBe(`${guri.url}/google/callback`);
  expect(await emilia.ask("GET /google/setup/address")).toMatchObject({ copy: `${guri.url}/google/callback` });
  expect(list.title).toBe("The text to paste in step 6");
  expect((await emilia.ask("GET /google/setup/list")).copy.split("\n")).toContain("https://www.googleapis.com/auth/gmail.readonly");
  for (const { name, type } of Object.values(steps).filter((one) => one.type === "action")) {
    expect(type).toBe("action");
    const { text, copy } = await emilia.ask(`GET /google/setup/${name.split(".").at(-1)}`);
    expect(copy).toStartWith("https://console.cloud.google.com/");
    expect(text).toEndWith(copy); // the terminal only shows the text
  }
  await expect(emilia.ask("GET /google/setup/none")).rejects.toMatchObject({ status: 404 });
});

test("the client ID is kept in config.json, and the secret written there by mistake is not", async () => {
  await expect(emilia.ask("PUT /google/client", { id: "GOCSPX-SECRET" })).rejects.toThrow("that is the client secret");
  await expect(emilia.ask("PUT /google/client", { id: "abc" })).rejects.toMatchObject({ status: 400 });
  expect(config()).not.toHaveProperty("plugins");
  await emilia.ask("PUT /google/client", { id: ` ${ID} ` });
  expect(config().plugins.google).toEqual({ client_id: ID });
  expect(await missing()).toBe("The client secret (step 9)");
});

test("the gateway asks for the secret when it opens again, and no answer has it", async () => {
  const keys = () => [...guri.paths.values()].flatMap(({ key }) => key?.name ?? []);
  expect(keys()).not.toContain("gmail-client-secret");
  guri.opened = guri.config;
  guri.readPaths();
  expect(keys()).toContain("gmail-client-secret");
  guri.keys["gmail-client-secret"] = "THE-SECRET";
  const options = await optionsOf();
  expect(options.missing.value).toBe("Nothing");
  expect(options.secret.value).toBe("guri has it");
  expect(JSON.stringify([options, await emilia.ask("GET /paths")])).not.toContain("THE-SECRET");
});

test("only the owner sees it and changes it", async () => {
  for (const [route, body] of [["GET /google/setup"], ["GET /google/setup/client"], ["PUT /google/client", { id: "" }]]) await expect(ana.ask(route, body)).rejects.toMatchObject({ status: 403 });
  expect(config().plugins.google).toEqual({ client_id: ID });
});

test("an address where Google does not come back is said", async () => {
  const { url } = guri;
  for (const [address, isRight] of [["https://guri.example.com", true], ["http://localhost:4821", true], ["http://guri.example.com", false], ["http://192.168.1.7:4821", false], ["https://192.168.1.7", false], ["https://server", false], ["https://guri.local", false]]) {
    guri.url = address;
    expect((await missing()).includes(`${address} is not`), address).toBe(!isRight);
  }
  guri.url = url;
  const other = createGuri();
  expect((await optionsOf(other)).missing.help).toContain("An address for the browser");
  close(other);
});
