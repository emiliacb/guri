import { test, expect } from "bun:test";
import { createBrowser } from "../browser.js";
import { createGateway, until } from "../setup.js";
test("two clicks on the title of a page that is read rename it", async () => {
  const guri = createGateway();
  await guri.call("POST /wiki/pages", { name: "handbook", text: "x" }, { person: "emilia" });
  const p = createBrowser(guri);
  await p.open(); await p.login(); await p.write("#wiki/handbook"); await p.opens("Handbook");
  await p.value('document.querySelector(".wiki h1").dispatchEvent(new MouseEvent("dblclick", { bubbles: true }))');
  expect(await p.value('document.activeElement.matches(".wiki h1")')).toBe(true);
  await p.cdp("Input.insertText", { text: "Manual" });
  await p.value('document.activeElement.blur()');
  await until(() => p.value('location.hash === "#/channels/wiki/manual"'), "renamed");
  await p.close(); await guri.close();
}, 30000);
