/** The start of a phone, where no conversation is open: what waits for the person, and the channels and the team, or what to begin with. */
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { createBrowser } from "../browser.js";
import { addChats, createGateway, until } from "../setup.js";

const guri = createGateway();
const { cdp, click, close, errors, gone, has, isHome, login, open, opens, place, tap, value } = createBrowser(guri, ["--disable-frame-rate-limit", "--disable-gpu-vsync"]); // each touch waits for a frame
const chats = {};
let answers;
const rows = (at) => value(`[...document.querySelectorAll("#start .columns section")][${at}].innerText.split("\\n").slice(1).filter(Boolean).join()`);
const shows = (at, text) => until(async () => await rows(at) === text, `${text} in the column ${at}`);
const say = (text, path, author) => guri.dispatch({ channel: guri.channelId(path), author, content: { text } });

setDefaultTimeout(20_000);
beforeAll(async () => {
  answers = addChats(guri, chats);
  await open();
  await login();
}, 30_000);
afterAll(close);

test("a wide page has its sidebars in sight, and so nothing of this", async () => {
  await has("#greeting");
  expect(await value('document.querySelector("#start").hidden')).toBe(true);
  await cdp("Emulation.setTouchEmulationEnabled", { enabled: true });
  await cdp("Emulation.setDeviceMetricsOverride", { width: 390, height: 780, deviceScaleFactor: 2, mobile: true });
  await has("#start");
  await gone("#greeting");
});

test("the first time there is what to ask for, which is written for guri and waits there", async () => {
  guri.sql("DELETE FROM channels WHERE path = 'terminal'");
  guri.onChange();
  await has("#start .hello h1", "What are we working on?");
  await shows(0, "New channel");
  expect((await rows(1)).split(",").sort().join()).toBe("Invite somebody,ana,guri");
  await gone("#start .needs");
  await tap("#start .idea", "Follow some competitors");
  await until(async () => await place() === "guri", "it goes to guri");
  expect([await value('document.querySelector("#field").value'), await isHome(), guri.find("c.path LIKE 'guri/%'").length]).toEqual(["Follow the prices of our competitors and tell me what changes.", true, 0]);
  await value('{ const field = document.querySelector("#field"); field.value = ""; field.dispatchEvent(new Event("input", { bubbles: true })); field.blur(); }');
});

test("while there is no key, a card goes to where it is written", async () => {
  const path = guri.paths.get(guri.modelOf("guri").path);
  Object.assign(path, { key: { name: "the-key", title: "API key of the tests", url: "https://example.com" } });
  guri.onChange();
  await has("#start .need", "guri cannot answer yet");
  await has("#start .need", "It needs the API key of the tests.");
  await tap("#start .need button", "Add the key");
  expect(await value("location.hash")).toBe(`#/settings/plugins%2F${path.plugin}`);
  await value("history.back()");
  await has("#start");
  guri.keys["the-key"] = "secret";
  guri.onChange();
  await gone("#start .needs");
});

test("all the channels and the team are there in the order of the sidebar, and what is new is bold, with the mark of what notifies", async () => {
  for (const name of ["sales", "design", "sales/old"]) guri.create(name, "emilia");
  await until(async () => (await rows(0)).split(",").length === 2, "what is inside of a channel is not there");
  await gone("#start .hello");
  say("one is free now", "sales/news", "ana");
  say("@emilia, look", "design", "ana");
  const order = () => value('[...document.querySelectorAll("#start section:first-child .place-row")].map((one) => (one.matches(".unseen") ? "*" : "") + one.querySelector(".name").textContent + (one.querySelector(".calls").hidden ? "" : "!")).join()');
  await until(async () => (await order()).split(",").sort().join() === "*design!,*news,sales", "the three of them");
  const names = (selector) => value(`[...document.querySelectorAll(${JSON.stringify(selector)})].filter(({ row, run }) => run || !row.parent).map((one) => one.querySelector(".name").textContent).filter((name) => name !== "news").join()`);
  expect(await names("#start .place-row")).toBe(await names("#left .channel"));
  expect(await value('[...document.querySelectorAll("#header .side")].some((one) => one.matches(".called"))')).toBe(false);
  await tap("#start .place-row", "news");
  await opens("#sales/news");
  await gone("#start");
  await until(() => value('document.querySelector("#header .side").matches(".called")'), "in a conversation the button says it");
});

test("what waits for the person is over them, and one answer is given there", async () => {
  await tap("#header .side");
  await has("#left .start");
  await tap("#left .start");
  await has("#start");
  await gone("#left");
  const ask = (text, options) => ({ agent: "guri", by: "guri", from: null, state: "needs", step: "", since: options.length, result: "", needs: { id: options.length, failed: false, text, questions: [{ text, why: "", many: false, options: options.map((title) => ({ title })) }] } });
  Object.assign(chats, { "guri/emilia/prices": ask("Which price goes first?", ["Month", "Year"]), "guri/emilia/colors": ask("Which color?", ["Blue", "Green", "Red"]) });
  for (const path of Object.keys(chats)) guri.channelId(path);
  guri.onChange();
  await has("#start .need", "Which price goes first?");
  await has("#start .place-row", "Needs you");
  expect(await value('(({ scrollWidth, clientWidth }) => scrollWidth > clientWidth)(document.querySelector("#start .need-cards"))')).toBe(true);
  await tap("#start .need button", "Month");
  await until(() => answers.length === 1, "it was answered");
  expect([answers[0], await isHome()]).toEqual([{ id: 2, answers: ["Month"] }, true]);
  await click("#start .need-open", "prices");
  await opens("guri/prices");
});

test("nothing failed in the page", () => expect(errors).toEqual([]));
