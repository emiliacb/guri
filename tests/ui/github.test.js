/** An agent is connected to GitHub from the terminal, with nothing of its own there: only what the settings already know how to show. */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { goThrough, openGithub } from "../github.js";
import { createData, createGateway, until } from "../setup.js";
import { DOWN, createTerminal } from "../terminal.js";

const github = openGithub();
const dir = createData();
writeFileSync(join(dir, "github.json"), JSON.stringify(github.places));
const guri = createGateway(dir);
const terminal = createTerminal(guri);
const { chooses, chosen, copied, open, press, sees, shown } = terminal;

beforeAll(async () => {
  guri.create("sales", "emilia");
  await open();
});
afterAll(() => {
  terminal.screen.kill();
  github.close();
  guri.close();
});

test("the terminal gives the link, and shows what came of it", async () => {
  await press("/settings team\r");
  await chooses("@guri");
  await press("\r");
  await sees("How it works");
  while (!chosen().includes("Connect to GitHub")) await press(DOWN);
  await press("\r");
  await sees("The organization that has the repositories");
  await press("\r");
  await sees("on the computer of the gateway");
  const link = await until(() => existsSync(copied) && readFileSync(copied, "utf8").match(/http\S+/)?.[0]);
  expect(link).toStartWith(`${guri.url}/github/connect/`);
  expect((await goThrough(link)).status).toBe(302);
  await press("\r");
  await sees("guri-emilia[bot]");
  while (!shown().includes("Disconnect from GitHub")) await press(DOWN);
  await sees("Let @ana make it use GitHub");
  await sees("Disconnect from GitHub");
});
