/** The drawing of the computers of the settings: what one who is not the owner sees in the page, and how a box is opened in the three screens. */
import { afterAll, expect, test } from "bun:test";
import { createBrowser } from "../browser.js";
import { createDesktop } from "../desktop.js";
import { createGateway, until } from "../setup.js";
import { createTerminal } from "../terminal.js";

const guri = createGateway();
const { cdp, click, close, errors, has, open, value, write } = createBrowser(guri);
afterAll(async () => {
  await close();
  guri.close();
});

test("one who is not the owner sees their computers around a gateway that says nothing of it", async () => {
  guri.config.plugins = { computers: {} };
  guri.saveConfig(guri.config);
  guri.readPaths();
  const { code: invited } = guri.sessions.invite("ana");
  await guri.sessions.setPassword("ana", { name: "ana", password: "another password", code: invited }, {});
  const { code } = await guri.call("POST /computers/codes", {}, { person: "ana" });
  await fetch(`${guri.url}/computers`, { method: "POST", body: JSON.stringify({ code, name: "ana-laptop" }) });

  await open();
  await value('document.querySelector("#door input").focus()');
  await cdp("Input.insertText", { text: "ana" });
  await value('document.querySelector("#door input[type=password]").focus()');
  await write("another password");
  await has("#left .row", "");
  await value('location.hash = "/settings/machines"');
  await has(".map .node", "ana-laptop");
  await has(".map .middle .node", "Gateway computer");
  expect(await value('document.querySelector(".map .middle").textContent')).toBe("Gateway computer");
  expect(await value('document.querySelector("#page, main, body").textContent.includes("who opened guri")')).toBe(false);
  // Its button is only there once the box is opened, and the keyboard gets to it.
  const seenDisconnect = () => value('[...document.querySelectorAll(".map button")].some((one) => one.textContent === "Disconnect" && one.checkVisibility())');
  expect(await seenDisconnect()).toBe(false);
  await value('document.querySelector(".map .box-head").focus()');
  await write("");
  await until(seenDisconnect, "the box is open");
  expect(await value('document.querySelector(".map .box-head").getAttribute("aria-expanded")')).toBe("true");
  // What asks before disconnecting is cancelled after the drawing was made again, and the keys go back to the same box.
  await click(".map button", "Disconnect");
  await has(".dialog button", "Cancel");
  const { code: other } = await guri.call("POST /computers/codes", {}, { person: "ana" });
  await fetch(`${guri.url}/computers`, { method: "POST", body: JSON.stringify({ code: other, name: "ana-server" }) });
  guri.onChange();
  await has(".map .node", "ana-server");
  await cdp("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  await until(() => value('document.activeElement.textContent === "Disconnect" && document.activeElement.closest(".node").textContent.includes("ana-laptop")'), "the keys are back");
  expect(errors).toEqual([]);
}, 60_000);

test("a box is opened in the window with a click, and in the terminal with Enter", async () => {
  const desktop = createDesktop(guri);
  const disconnects = () => desktop.nodes().some(({ label }) => label === "Disconnect");
  await desktop.open();
  await desktop.login();
  await desktop.hear({ act: ["settings"] });
  await desktop.hear({ act: ["set", "section", "machines"] });
  await desktop.sees("ana-laptop of @ana");
  expect(disconnects()).toBe(false);
  await desktop.press("ana-laptop of @ana");
  await until(disconnects, "the box is open in the window");
  await desktop.press("Disconnect");
  await desktop.sees("Disconnect it"); // the question says what it does
  desktop.stop();

  guri.create("sales", "emilia"); // what the terminal waits for when it opens
  const terminal = createTerminal(guri);
  await terminal.open();
  await terminal.press("/settings\r");
  await terminal.sees("Profile");
  for (let i = 0; i < 8 && !terminal.chosen().includes("Computers"); i++) await terminal.press("\x1b[B");
  await terminal.press("\r");
  await terminal.sees("ana-laptop of @ana");
  expect(terminal.shown()).not.toContain("Disconnect");
  for (let i = 0; i < 12 && !terminal.chosen().includes("ana-laptop"); i++) await terminal.press("\x1b[B");
  await terminal.press("\r");
  await terminal.sees("Disconnect");
  terminal.screen.kill();
}, 60_000);
