/** The Files tab with no bucket, in the three screens: how to get the first file, and one that an agent shares, which is downloaded and not shared anymore. */
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { at, openBoat, turnOn } from "../boat.js";
import { createBrowser } from "../browser.js";
import { createDesktop } from "../desktop.js";
import { newFolder } from "../folders.js";
import { serve } from "../../src/server.js";
import { newPort, until } from "../setup.js";
import { createTerminal } from "../terminal.js";

const boat = openBoat();
const guri = turnOn(boat);
guri.create("sales", "emilia");
guri.saveConfig(guri.config = { ...guri.config, server: { listen: `127.0.0.1:${newPort()}` } });
guri.close = serve(guri);
const browser = createBrowser(guri);
const desktop = createDesktop(guri);
const terminal = createTerminal(guri);
const who = { ...at(guri), host: "boat" };
const EMPTY = "Nothing is shared yet";
const share = () => guri.call("file/share", { path: "report.txt" }, who);

setDefaultTimeout(20_000);
beforeAll(() => guri.call("bash/run", { command: "echo 'twelve sales' > report.txt" }, who));
afterAll(async () => {
  desktop.stop?.();
  terminal.screen?.kill();
  await browser.close();
  guri.close();
  boat.close();
});

test("in the page", async () => {
  await browser.open();
  await browser.login();
  await browser.click(".view-link", "Files");
  await browser.has("#center .stop", EMPTY);
  await share();
  await browser.has("#center .stop", "report.txt");
  await browser.click("#center .stop .open", "report.txt");
  await until(() => existsSync(join(browser.downloads, "report.txt")), "it is downloaded");
  await until(() => readFileSync(join(browser.downloads, "report.txt"), "utf8") === "twelve sales\n", "it is whole");
  await browser.click("#center .thin [aria-label='What to do with it']", "");
  await browser.click(".menu .item", "Stop sharing it");
  await browser.has(".dialog.question .danger", "Stop sharing it");
  await browser.has(".dialog.question button:focus", "Cancel");
  await browser.click(".dialog.question button", "Stop sharing it");
  await browser.has("#center .stop", EMPTY);
  expect(browser.errors).toEqual([]);
});

test("in the window", async () => {
  await share();
  await desktop.open();
  await desktop.login();
  await desktop.press("Files");
  await desktop.sees("report.txt");
  await desktop.key("down");
  await desktop.key("enter");
  await until(() => desktop.downloaded, "it is downloaded");
  expect([desktop.downloaded.name, await desktop.downloaded.blob.text()]).toEqual(["report.txt", "twelve sales\n"]);
  await desktop.sees("Saved in ~/Downloads/report.txt");
  expect(desktop.said("mark")).toBe("report.txt"); // for Windows
  await desktop.key("d");
  await desktop.sees("Stop sharing report.txt?");
  await desktop.key("enter");
  await desktop.sees("report.txt");
  await desktop.press("What to do with it");
  await desktop.press("Stop sharing it");
  await desktop.sees("Stop sharing report.txt?");
  await desktop.key("right");
  await desktop.key("enter");
  await desktop.sees(EMPTY);
});

test("in the terminal, which saves it in the downloads of who has it open", async () => {
  await share();
  const home = newFolder();
  mkdirSync(join(home, "Downloads"));
  const { HOME } = process.env;
  process.env.HOME = home;
  try { await terminal.open(); } finally { process.env.HOME = HOME; }
  await terminal.click("Files");
  await terminal.chooses("report.txt");
  for (const name of ["report.txt", "report (1).txt"]) {
    await terminal.press("\r");
    await terminal.sees(`Saved in ~/Downloads/${name}`);
    expect(readFileSync(join(home, "Downloads", name), "utf8")).toBe("twelve sales\n");
  }
  await terminal.press("\x0f");
  await terminal.sees("Move to a folder");
  await terminal.press("\x1b", "d");
  await terminal.sees("Stop sharing report.txt?");
  await terminal.press("\x1b[A", "\r");
  await terminal.sees(EMPTY);
});

test("the message of the agent in the conversation gives the file, in the three screens", async () => {
  await guri.call("file/share", { path: "report.txt" }, who);
  const got = async (from) => {
    await until(() => from() === "twelve sales\n", "it is downloaded");
  };
  await browser.click("#left .row .open", "terminal");
  await browser.has("#thread .offer", "Download");
  rmSync(join(browser.downloads, "report.txt"), { force: true });
  await browser.click("#thread .offer-act", "Download");
  await got(() => existsSync(join(browser.downloads, "report.txt")) && readFileSync(join(browser.downloads, "report.txt"), "utf8"));
  expect(browser.errors).toEqual([]);

  await desktop.press("#terminal");
  desktop.downloaded = undefined;
  await desktop.press("Download");
  await until(() => desktop.downloaded, "it is downloaded in the window");
  expect(await desktop.downloaded.blob.text()).toBe("twelve sales\n");

  await terminal.press("\x1b");
  await terminal.click("terminal");
  await terminal.sees("13 B  Download");
  await terminal.click("13 B  Download");
  await terminal.sees("Saved in ~/Downloads/report");
});

test("a folder is made with the button of the page and with the menu of another one, which opens to show it", async () => {
  await desktop.press("Files");
  await desktop.press("New folder");
  await desktop.write("Trips");
  await desktop.key("enter");
  await desktop.sees("Trips");
  await desktop.press("What to do with it");
  await desktop.press("New folder inside");
  await desktop.write("lisbon");
  await desktop.key("enter");
  await desktop.sees("lisbon");
});
