/** A routine that is open in the page: what of its channel is beside its data, and the keys. */
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { createBrowser } from "../browser.js";
import { createGateway, provider, until } from "../setup.js";

const guri = createGateway();
const page = createBrowser(guri);
const person = { person: "emilia" };
const say = (text, author = "ana") => guri.dispatch({ channel: guri.channelId("team"), author, content: { text } });
const thread = () => page.value('document.querySelector("#thread").textContent');
const WIDE = { width: 1440, height: 800, deviceScaleFactor: 1, mobile: false }; // with room for the column
const unseen = () => guri.attention.unseen("emilia").get(guri.channelId("team")) ?? 0;

setDefaultTimeout(20_000);
beforeAll(async () => {
  guri.create("team", "emilia");
  guri.join("@ana", "emilia");
  guri.join("team", "ana");
  await guri.call("POST /routines", { first: "09:00", every: "1d", text: "@guri check the website" }, { ...person, channel: guri.channelId("team"), bot: "guri" });
  const [{ id }] = guri.find("c.path = ?", "routines");
  await page.open();
  await page.login();
  await page.cdp("Emulation.setDeviceMetricsOverride", WIDE);
  say("something older of ana");
  provider.answers = ["The website answers."];
  await guri.call("POST /routines/:id/runs", { id }, person);
  await until(() => guri.find("m.content ->> '$.text' = ?", "The website answers.").length);
  for (let i = 0; i < 510; i++) say(`talk ${i}`); // more than the messages that a screen asks for at once
});
afterAll(() => page.close());

test("in a channel that others use, only the runs are there, however old, and what is not shown stays new", async () => {
  const before = unseen();
  await page.value('location.hash = "/routines"');
  await page.click(".column .open", "website");
  await page.has("#thread", "The website answers.");
  expect(await thread()).not.toContain("something older");
  expect(await thread()).not.toContain("talk");
  await Bun.sleep(300);
  expect(unseen()).toBe(before);
});

test("the keys reach its actions, and the list stays beside it until there is no room for both", async () => {
  const focused = (name) => page.value(`document.activeElement.closest("#beside") && document.activeElement.textContent.trim() === "${name}"`);
  const tabTo = async (name) => {
    for (let i = 0; i < 60 && !await focused(name); i++) await page.press("Tab");
    expect(await focused(name)).toBe(true);
  };
  await tabTo("Pause");
  await page.press("Enter", "\r");
  await page.has("#beside", "Paused");
  await page.has(".column .current", "website");
  await page.cdp("Emulation.setDeviceMetricsOverride", { width: 390, height: 760, deviceScaleFactor: 1, mobile: false });
  await page.gone(".column");
  await page.click(".listing-button");
  await page.has(".column.over .current", "website");
  await page.press("Escape");
  await page.gone(".column");
  await page.has("#beside");
  await page.cdp("Emulation.setDeviceMetricsOverride", WIDE);
  await page.has(".column .current", "website");
});

test("it says that not all of the channel is there, and opens the whole of it", async () => {
  await page.click(".column .open", "website");
  await page.has("#beside", "Not all of this channel is shown.");
  await page.click("#beside button", "Show the whole channel");
  await page.has("#thread", "talk 509");
  expect(await page.value('document.querySelector("#beside").hidden')).toBe(true);
});

test("who does it is chosen from a list with people and agents", async () => {
  await page.value('location.hash = "/routines"');
  await page.click(".column .open", "website");
  await page.click("#beside button", "Edit");
  await page.has("ui-dialog-content", "Who does it");
  const names = await page.value('[...document.querySelectorAll("ui-dialog select option")].map((one) => one.textContent).join()');
  expect(names.split(",").sort()).toEqual(["@Ana", "@Emilia", "@Guri"]);
  expect(await page.value('document.querySelector("ui-dialog select").selectedOptions[0].textContent')).toBe("@Guri");
  await page.value('(() => { const one = document.querySelector("ui-dialog select"); one.selectedIndex = [...one.options].findIndex(({ textContent }) => textContent === "@Ana"); })()');
  await page.click("ui-dialog button", "Save");
  const routine = () => guri.find("c.path = ?", "routines").find(({ content }) => content.first);
  await until(() => routine().content.text === "@ana check the website");
  await guri.call("POST /routines/:id/runs", { id: routine().id }, person);
  await page.value('location.hash = "/routines"');
  await page.click(".column .open", "website");
  await page.has("#telling", "Waiting for ana");
  await page.has("#thread", "check the website");
});

test("a finished one is edited in a long field and a date picker, and only what was changed is sent", async () => {
  await guri.call("POST /routines", { first: "09:00", every: "once", text: "@guri call the bank" }, { ...person, bot: "guri" });
  const routine = () => guri.find("c.path = ?", "routines").findLast(({ content }) => content.every === "once");
  provider.answers = ["Called."];
  await guri.call("POST /routines/:id/runs", { id: routine().id }, person);
  await until(() => guri.find("m.content ->> '$.text' = ?", "Called.").length);
  guri.amend(routine(), "emilia", { first: "2020-01-01T09:00:00.000Z" });
  await page.value('location.hash = "/routines"');
  await page.click(".column .open", "bank");
  await page.has("#beside", "Finished");
  await page.has("#beside", "Remove");
  await page.click("#beside button", "Edit");
  await page.has("ui-dialog-content", "What it asks");
  expect(await page.value('[...document.querySelectorAll("ui-dialog textarea, ui-dialog input")].map((one) => one.type).join()')).toBe("textarea,datetime-local,text");
  await page.value('document.querySelector("ui-dialog textarea").value = "@guri call the bank\\nand the school"');
  await page.click("ui-dialog button", "Save");
  await until(() => routine().content.text === "@guri call the bank\nand the school");
  expect(routine().content.first).toBe("2020-01-01T09:00:00.000Z");
});
