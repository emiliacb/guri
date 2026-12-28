import { test, expect } from "bun:test";
import { createBrowser } from "../browser.js";
import { createGateway, until } from "../setup.js";
test("two clicks on the title of a page that is read rename it, also the first one, which keeps its address", async () => {
  const guri = createGateway();
  await guri.call("POST /wiki/pages", { name: "handbook", text: "x" }, { person: "emilia" });
  const p = createBrowser(guri);
  await p.open(); await p.login(); await p.write("#wiki/handbook"); await p.opens("Handbook");
  await p.value('for (const one of [1, 2]) document.querySelector(".wiki h1").click()');
  expect(await p.value('document.activeElement.matches(".wiki h1")')).toBe(true);
  await p.cdp("Input.insertText", { text: "Manual" });
  await p.value('document.activeElement.blur()');
  await until(() => p.value('location.hash === "#/channels/wiki/manual"'), "renamed");
  await p.value('location.hash = "#/channels/wiki"');
  await p.has(".wiki h1", "Wiki");
  await p.value('for (const one of [1, 2]) document.querySelector(".wiki h1").click()');
  await p.cdp("Input.insertText", { text: "Start" });
  await p.value('document.activeElement.blur()');
  await p.has(".wiki h1", "Start");
  expect(await p.value('location.hash')).toBe("#/channels/wiki");
  await p.close(); await guri.close();
}, 30000);

test("a redraw keeps a name that is half written, and a draft that is read is ended with Done", async () => {
  const guri = createGateway();
  await guri.call("POST /wiki/pages", { name: "handbook", text: "x" }, { person: "emilia" });
  const p = createBrowser(guri);
  await p.open(); await p.login(); await p.write("#wiki/handbook"); await p.opens("Handbook");
  await p.value('for (const one of [1, 2]) document.querySelector(".wiki h1").click()');
  await p.cdp("Input.insertText", { text: "Manu" });
  guri.create("team", "emilia"); // another thing happens, and all is drawn again
  await until(() => p.value('document.querySelector("#left").textContent.includes("team")'), "drawn");
  expect(await p.value('[document.activeElement.textContent, document.activeElement.isContentEditable]')).toEqual(["Manu", true]);
  await p.value('document.activeElement.textContent = "Handbook"; document.activeElement.blur()');
  await p.click(".turns .mode");
  await until(() => p.value('Boolean(document.querySelector(".writer .rubric")?.textContent)'), "written");
  await p.value('document.querySelector(".writer > .rubric").focus()');
  await p.cdp("Input.insertText", { text: "draft " });
  await p.click("#header .more");
  await p.click(".menu .item", "Preview");
  await until(() => p.value('document.querySelector(".wiki .text").textContent.includes("draft")'), "read");
  expect(await p.value('document.querySelector(".turns .mode").ariaLabel')).toBe("Done");
  await p.click(".turns .mode");
  await until(() => p.value('document.querySelector(".turns .mode").ariaLabel === "Edit"'), "saved");
  await p.close(); await guri.close();
}, 30000);
