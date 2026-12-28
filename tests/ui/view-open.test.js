/** A row of a view whose action opens an address: the page and the window open it, and the terminal copies it. */
import { afterAll, beforeAll, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createBrowser } from "../browser.js";
import { createDesktop } from "../desktop.js";
import { createGateway, until } from "../setup.js";
import { createTerminal } from "../terminal.js";

const ADDRESS = "https://example.test/report?of=today";
const guri = createGateway();
const page = createBrowser(guri);
const desktop = createDesktop(guri);
const terminal = createTerminal(guri);

beforeAll(() => {
  const folder = join(guri.dir, "plugins", "reports");
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, "plugin.json"), JSON.stringify({
    "GET /reports": { function: "list", by: "member", help: "reports", view: "Reports", place: "center", order: 0 },
    "GET /side": { function: "side", by: "member", help: "reports at a side", view: "Side" },
    "POST /reports/open": { function: "open", by: "member", help: "the address of a report" },
  }));
  writeFileSync(join(folder, "reports.js"), `export const list = () => ({ rows: [{ id: 1, title: "the report", actions: [{ title: "open it", open: ${JSON.stringify(ADDRESS)} }] }] });
export const side = () => ({ rows: [{ id: 1, title: "the other report", actions: [{ title: "open it", path: "POST /reports/open", open: true }] }] });
export const open = () => ({ open: ${JSON.stringify(ADDRESS)} });`);
  guri.readPaths();
  guri.create("sales", "emilia");
});

afterAll(() => {
  desktop.stop?.();
  terminal.screen?.kill();
  return page.close();
});

test("the page opens it", async () => {
  await page.open();
  await page.login();
  await page.has(".view-link", "Reports");
  await page.value("window.gone = []; window.open = () => ({ location: { replace: (address) => window.gone.push(address) } })");
  await page.value('[...document.querySelectorAll(".view-link button")].find((one) => one.textContent === "Reports").click()');
  await page.has("body", "the report");
  await page.value('[...document.querySelectorAll("b, strong, span")].find((one) => one.textContent === "the report").click()');
  await until(async () => (await page.value("window.gone.join()")) === ADDRESS);
}, 30_000);

test("the window asks its program to open it", async () => {
  await desktop.open();
  await desktop.login();
  await desktop.sees("sales");
  await desktop.press("Reports");
  await desktop.sees("the report");
  const row = desktop.nodes().find((node) => node.do?.[1] === "run");
  await desktop.hear({ act: row.do });
  await until(() => desktop.sent.some((line) => line.open === ADDRESS));
}, 30_000);

test("the terminal copies it", async () => {
  await terminal.open();
  await terminal.click("Reports");
  await terminal.sees("the report");
  await terminal.click("the report");
  await terminal.press("\r");
  await until(() => existsSync(terminal.copied) && readFileSync(terminal.copied, "utf8") === ADDRESS, () => terminal.seen());
}, 30_000);

test("a view at a side opens the address that its path answers", async () => {
  await page.value("window.gone = []");
  await page.value('[...document.querySelectorAll("button, [role=tab]")].find((one) => one.textContent === "Side" || one.ariaLabel === "Side").click()');
  await page.has("body", "the other report");
  await page.value('[...document.querySelectorAll("b, strong, span")].find((one) => one.textContent === "the other report").click()');
  await until(async () => (await page.value("window.gone.join()")) === ADDRESS);
}, 30_000);
