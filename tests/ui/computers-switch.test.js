/** The switch of the computers of people, in the settings of the owner. */
import { expect, test } from "bun:test";
import { createBrowser } from "../browser.js";
import { createDesktop } from "../desktop.js";
import { createGateway } from "../setup.js";
import { createTerminal } from "../terminal.js";

test("the owner can turn the computers off in the three screens, and each one asks before it disconnects somebody", async () => {
  const guri = createGateway();
  const QUESTION = "are disconnected until you turn it on again";
  const { code } = await guri.call("POST /computers/codes", {}, { person: "ana" });
  await fetch(`${guri.url}/computers`, { method: "POST", body: JSON.stringify({ code, name: "ana-laptop" }) });
  const page = createBrowser(guri);
  await page.open();
  await page.login();
  await page.value('location.hash = "/settings/machines"');
  await page.has(".setting", "Computers of people");
  await page.value('[...document.querySelectorAll(".setting")].find((one) => one.textContent.startsWith("Computers of people")).querySelector("[role=switch]").click()');
  await page.has(".dialog", QUESTION);
  expect(page.errors).toEqual([]);
  await page.close();

  const desktop = createDesktop(guri);
  await desktop.open();
  await desktop.login();
  await desktop.isHome();
  await desktop.hear({ act: ["settings"] });
  await desktop.hear({ act: ["set", "section", "machines"] });
  await desktop.press("Computers of people: Computers of people");
  await desktop.sees(QUESTION);
  desktop.stop();

  guri.create("sales", "emilia"); // what the terminal waits for when it opens
  const terminal = createTerminal(guri);
  await terminal.open();
  await terminal.press("/settings\r");
  await terminal.sees("Profile");
  for (let i = 0; i < 8 && !terminal.chosen().includes("Computers"); i++) await terminal.press("\x1b[B");
  await terminal.press("\r");
  await terminal.sees("Computers of people");
  for (let i = 0; i < 12 && !terminal.chosen().includes("Computers of people"); i++) await terminal.press("\x1b[B");
  await terminal.press("\r");
  await terminal.sees("are disconnected");
  terminal.screen.kill();
  guri.close();
}, 120_000);
