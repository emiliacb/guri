/** How the owner sets up Gmail and Calendar in the browser, and how a person connects theirs. */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { createBrowser } from "../browser.js";
import { CLIENT, goThrough, useGoogle, visit, yesIn } from "../gmail.js";
import { createGateway, until } from "../setup.js";

const guri = createGateway();
const { cdp, close, errors, login, open, value } = createBrowser(guri);
let fake;
const has = (selector, text) => until(() => value(`[...document.querySelectorAll('${selector}')].some((one) => one.checkVisibility() && one.textContent.includes('${text}'))`), `${selector} with ${text}`);
/** Clicks on the button of an option, by its title. */
const press = (title) => value(`[...document.querySelectorAll("#page .setting")].find((one) => one.querySelector("b")?.textContent.includes("${title}")).querySelector(".control button").click()`);
const answer = async (label) => {
  await has(".dialog button", label);
  await value(`[...document.querySelectorAll(".dialog button")].find((one) => one.textContent === "${label}").click()`);
};
const shown = () => value('document.querySelector(".dialog code").textContent');

beforeAll(async () => {
  guri.opened = guri.config;
  guri.create("sales", "emilia");
  await open();
  await login();
}, 30_000);
afterAll(async () => {
  fake?.close();
  await close();
});

test("the owner follows the steps, and sees what is missing", async () => {
  await value('location.hash = "#/settings/plugins"');
  await has("#page button.setting", "The steps, once for everybody");
  await value('[...document.querySelectorAll("#page button.setting")].find((one) => one.textContent.includes("The steps")).click()');
  await has("#page .setting", "2 things");
  await press("1. Create a project");
  await has(".dialog code", "https://console.cloud.google.com/projectcreate");
  await answer("Done");
  await press("The address to paste in step 7");
  await has(".dialog code", "/google/callback");
  expect(await shown()).toBe(`${guri.url}/google/callback`);
  await answer("Done");
  await value('document.querySelector("#page .inside-item .line input").focus()');
  await cdp("Input.insertText", { text: CLIENT.id });
  await value('document.querySelector("#page .inside-item .line").requestSubmit()');
  await has("#page .setting", "1 thing");
  await value('location.hash = "#/settings/accounts"');
  await has("#page .setting", "Finish its setup first");
});

test("a person chooses what to give, and goes to Google with the link", async () => {
  fake = useGoogle(guri);
  guri.onRefresh("GET /settings");
  await has("#page .setting", "You choose what the agents");
  await press("Connect Gmail and Calendar");
  await has(".dialog", "Read my mail");
  expect(await value('[...document.querySelectorAll(".dialog select")].map((one) => one.selectedOptions[0].textContent).join()')).toBe("Yes,No,No,Yes,No");
  await answer("Connect");
  await has(".dialog code", "/google/login/");
  const link = await shown();
  await visit(yesIn(link, await goThrough(link)));
  await answer("Done");
  await has("#page .setting", "emilia@example.com");
  await has("#page .setting", "read your mail, see your calendar");
  expect(errors).toEqual([]);
});
