/** A routine that is open in the page: what of its channel is beside its data, and the keys. */
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { createBrowser } from "../browser.js";
import { createGateway, provider, until } from "../setup.js";

const guri = createGateway();
const page = createBrowser(guri);
const person = { person: "emilia" };
const say = (text, author = "ana") => guri.dispatch({ channel: guri.channelId("team"), author, content: { text } });
const thread = () => page.value('document.querySelector("#thread").textContent');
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
  await page.click(".entry .open", "website");
  await page.has("#thread", "The website answers.");
  expect(await thread()).not.toContain("something older");
  expect(await thread()).not.toContain("talk");
  await Bun.sleep(300);
  expect(unseen()).toBe(before);
});

test("the keys reach its actions, and Back goes to the list", async () => {
  const focused = (name) => page.value(`document.activeElement.closest("#beside") && document.activeElement.textContent.trim() === "${name}"`);
  const tabTo = async (name) => {
    for (let i = 0; i < 60 && !await focused(name); i++) await page.press("Tab");
    expect(await focused(name)).toBe(true);
  };
  await tabTo("Pause");
  await page.press("Enter", "\r");
  await page.has("#beside", "Paused");
  await tabTo("Back");
  await page.press("Enter", "\r");
  await page.has(".entry", "website");
});
