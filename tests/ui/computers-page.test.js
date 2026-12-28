/** The computers of the settings in the page, for one who is not the owner. */
import { afterAll, expect, test } from "bun:test";
import { createBrowser } from "../browser.js";
import { createGateway } from "../setup.js";

const guri = createGateway();
const { cdp, close, errors, has, open, value, write } = createBrowser(guri);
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
  expect(errors).toEqual([]);
}, 60_000);
