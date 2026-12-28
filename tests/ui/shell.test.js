import { afterAll, beforeAll, expect, test } from "bun:test";
import { createBrowser } from "../browser.js";
import { createGateway, provider, until } from "../setup.js";

const guri = createGateway();
const { cdp, clickOn, close, errors, login, mouse, ofPart, open, opens, press, shows, still, value, write } = createBrowser(guri);
const type = (text) => cdp("Input.insertText", { text });
const has = (selector, text = "") => until(() => value(`[...document.querySelectorAll('${selector}')].some((one) => one.checkVisibility() && one.textContent.includes('${text}'))`), `${selector} with ${text}`);
const gone = (selector) => until(() => value(`![...document.querySelectorAll('${selector}')].some((one) => one.checkVisibility())`), `no ${selector}`);
const thread = () => value('document.querySelector("#thread").innerText');
const says = (text, channel = "sales") => guri.send(text, { channel: guri.channelId(channel), author: "emilia" });
async function middleOf(selector, text) {
  await has(selector, text);
  await still();
  return value(`(() => { const one = [...document.querySelectorAll('${selector}')].find((one) => one.checkVisibility() && one.textContent.includes('${text}')); one.scrollIntoView({ block: "nearest" }); const { x, y, width, height } = one.getBoundingClientRect(); return { x: x + width / 2, y: y + height / 2 }; })()`);
}
/** Goes over it first, because some buttons are seen only then, and presses it. */
async function click(selector, text = "") {
  const at = await middleOf(selector, text);
  await mouse("mouseMoved", at, "none");
  for (const type of ["mousePressed", "mouseReleased"]) await mouse(type, at);
}
async function tap(selector, text = "") {
  await cdp("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [await middleOf(selector, text)] });
  await cdp("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
}
const slow = (seconds) => { provider.answers = [[["bash", { command: `sleep ${seconds}` }]], "it is done", "and the other one"]; };

beforeAll(async () => {
  for (const path of ["sales", "terminal/trip"]) guri.create(path, "emilia");
  await open();
  await login();
}, 30_000);

afterAll(close);

test("everything can be done with only the mouse", async () => {
  await click(".find");
  await has(".places .small");
  await still();
  expect(Math.abs(await value('document.querySelector(".places").getBoundingClientRect().top - document.querySelector(".find").getBoundingClientRect().top'))).toBeLessThan(1);
  await type("new place");
  await has(".places .option", "Create #new place");
  expect(Math.abs(await value('document.querySelector(".places").getBoundingClientRect().top - document.querySelector(".find").getBoundingClientRect().top'))).toBeLessThan(1);
  await clickOn(".places .option", "Create #new place");
  await opens("#new place");
  await click("#left .channel .open", "terminal");
  await opens("#terminal");
  await click(".opened-go", "trip");
  await opens("#terminal/trip");
  await click("#header .up", "terminal");
  await until(async () => await value('document.querySelector("#header .last .said").textContent') === "terminal", "it goes up");

  provider.answers = ["hello, person"];
  await click("#field");
  await type("@");
  await click(".option", "@Guri");
  await type("hi");
  await click("#box .send");
  await until(async () => (await thread()).includes("hello, person"), "the answer");

  await click('#header [aria-label^="What to do"]');
  await click(".menu .item", "Rename");
  await has("#header .small");
  await type("console");
  await press("Enter", "\r");
  await until(() => guri.exists("console"), "it has the name");

  await gone("#header .small");
});

test("the button stops the work, and what waits can be written again or removed", async () => {
  slow(20);
  await write("@guri slow");
  await has("#thread .work", "bash");
  await write("@guri one more");
  await has("#thread .message.waiting", "one more"); // below what the agent does, and gray
  expect(await value('Boolean(document.querySelector("#thread .work").compareDocumentPosition(document.querySelector("#thread .message.waiting")) & 4)')).toBe(true);
  await click("#thread .message.waiting .take");
  await until(() => value('document.querySelector("#field").value === "@guri one more"'), "it is in the field");
  await press("Enter", "\r");
  await has("#thread .message.waiting", "one more");
  await write("@guri and another");
  await has("#thread", "and another");
  await until(() => value('document.querySelectorAll("#thread .message.waiting .message-acts:not([hidden]) .remove").length === 2'), "each one can be taken back");
  await until(() => value('document.querySelectorAll("#thread .message.waiting .unseen-text:not([hidden])").length === 2'), "a screen reader hears that they wait");
  await click("#thread .message.waiting .remove");
  await until(() => value('document.querySelectorAll("#thread .message.waiting").length === 1'), "the first one is gone");
  await click("#thread .message.waiting .remove");
  await gone("#thread .message.waiting");
  await click("#box .send");
  await gone("#thread .work");
});

test("a message that arrives changes nothing in what is open", async () => {
  await write("#sales");
  await opens("#sales");
  await click("#where .place");
  await has(".places .small");
  await value("document.activeElement.select()");
  await type("tri");
  says("while the field of the place is open");
  await until(async () => (await thread()).includes("the place is open"), "the message");
  expect(await value('document.activeElement.matches(".places .small") && document.activeElement.value')).toBe("tri");
  await press("Escape");
  await gone(".places .small");

  await click(".me");
  await has(".menu .item", "Log out");
  await value('window.menu = document.querySelector(".menu")');
  says("while the menu is open");
  await until(async () => (await thread()).includes("the menu is open"), "the message");
  expect(await value('window.menu === document.querySelector(".menu") && window.menu.checkVisibility()')).toBe(true);
  await press("Escape");
  await gone(".menu");
});

test("the conversation stays where the person reads", async () => {
  for (let i = 0; i < 40; i++) says(`line ${i}`);
  await until(async () => (await thread()).includes("line 39"), "the messages");
  await until(() => value('(({ scrollTop, clientHeight, scrollHeight }) => scrollTop + clientHeight > scrollHeight - 4)(document.querySelector("#scroll"))'), "it is at the end");
  await value('document.querySelector("#scroll").scrollTop = 300');
  await has("#latest");
  says("the new one");
  await until(async () => (await thread()).includes("the new one"), "it arrived");
  expect(await value('Math.round(document.querySelector("#scroll").scrollTop)')).toBe(300);
  await click("#latest");
  await until(() => value('(({ scrollTop, clientHeight, scrollHeight }) => scrollTop + clientHeight > scrollHeight - 4)(document.querySelector("#scroll"))'), "it goes to the end");
});

test("a letter after a click in a sidebar is for the text", async () => {
  await click("#left .channel .open", "sales");
  await press("d", "d");
  expect(await value('document.querySelector("#field").value')).toBe("d");
  await value('document.querySelector("#field").value = ""');
});

test("without messages people go before the agents, with the same shape of avatar, also the ones with nothing written, and a dot says that there is something new", async () => {
  guri.saveAgent({ name: "ana", model: null, password: "x" });
  await shows("direct", "ana,guri");
  const [person, agent] = await value('[...document.querySelectorAll("#left .list .avatar")].map((one) => (({ borderRadius, cornerShape }) => [borderRadius, cornerShape].join())(getComputedStyle(one)))');
  expect(person).toBe(agent);
  await click("#left .channel .open", "ana");
  await opens("ana");
  await write("#sales");
  await opens("#sales");
  const dots = () => value(`[...document.querySelectorAll("#left .row .news")].filter((one) => one.checkVisibility()).map((one) => one.parentNode.querySelector(".name").textContent).join()`);
  expect(await dots()).toBe("");
  guri.send("hello", { channel: guri.pathOf("@emilia", "ana"), author: "ana" });
  await until(async () => await dots() === "ana", "the dot");
  guri.join("console/trip", "ana");
  guri.send("inside", { channel: guri.channelId("console/trip"), author: "ana" });
  await until(async () => await dots() === "console,ana", "the dot of what is inside");
  await write("@ana");
  await until(async () => await dots() === "console", "it was seen");
  await ofPart("Direct messages", "Write to somebody");
  await has(".places .option", "@Ana");
  expect(await value('[...document.querySelectorAll(".places .option")].every((one) => !one.textContent.includes("sales"))')).toBe(true);
  await press("Escape");
  await gone(".places .small");
  await ofPart("Channels", "New channel");
  await has(".places .option", "sales");
  expect(await value('[...document.querySelectorAll(".places .option")].every((one) => one.textContent !== "Aana")')).toBe(true);
  await type("from the title");
  await click(".places .option", "Create #from the title");
  await opens("#from the title");
});

test("a hidden sidebar is still hidden after the page is loaded again", async () => {
  const side = () => value('((one) => [one.ariaLabel, one.querySelector(".news").checkVisibility()].join())(document.querySelector("#header .side"))');
  await write("#sales");
  await opens("#sales");
  expect(await side()).toBe("Hide the left sidebar,false"); // what is new is next to its name
  await click('#header [aria-label="Hide the left sidebar"]');
  await gone("#left");
  guri.send("are you there?", { channel: guri.pathOf("@emilia", "ana"), author: "ana" });
  await until(async () => await side() === "Show the left sidebar,true", "the dot");
  await cdp("Page.reload");
  await has("#header .side");
  await until(async () => await side() === "Show the left sidebar,true", "it is still hidden");
  expect(await value('document.querySelector("#left").checkVisibility()')).toBe(false);
  await click('#header [aria-label="Show the left sidebar"]');
  await has("#left .row", "ana");
});

test("on a phone everything to press is big enough, and nothing is out of the page", async () => {
  await cdp("Emulation.setTouchEmulationEnabled", { enabled: true });
  await cdp("Emulation.setDeviceMetricsOverride", { width: 390, height: 760, deviceScaleFactor: 2, mobile: true });
  await gone("#left");
  /** Without the options of the rows and the titles of the left sidebar, which are 1 point there because a finger holds the row: they are only for the keys and for who does not see. */
  const small = () => value('[...document.querySelectorAll("button")].filter((one) => one.checkVisibility({ visibilityProperty: true }) && !one.closest(".message") && !(one.matches("#left :is(.part-more, .extra)") && one.offsetWidth === 1 && one.offsetHeight === 1)).map((one) => [one.className, one.offsetWidth, one.offsetHeight]).filter(([, width, height]) => Math.min(width, height) < 40).join(" · ")');
  expect(await small()).toBe("");
  await tap('#header [aria-label="Show the left sidebar"]');
  await has("#left .channel");
  await still();
  expect(await small()).toBe("");
  await until(() => value('Math.round(document.querySelector("#left").getBoundingClientRect().left) === 0'), "the drawer is in its place");
  await tap("#left .channel .open", "sales");
  await opens("#sales");
  await gone("#left");
  expect(await value("document.documentElement.scrollWidth")).toBe(390);
  await cdp("Emulation.setTouchEmulationEnabled", { enabled: false });
  await cdp("Emulation.clearDeviceMetricsOverride");
  await has("#right", "No chats with a goal yet");
});

test("on a phone a button at the top opens the search, which has more room in a wide page", async () => {
  await gone('#header [aria-label="Search"]');
  await cdp("Emulation.setDeviceMetricsOverride", { width: 390, height: 760, deviceScaleFactor: 2, mobile: true });
  await cdp("Emulation.setTouchEmulationEnabled", { enabled: true });
  await tap('#header [aria-label="Search"]');
  await tap(".places .option", "from the title");
  await opens("#from the title");
  await gone(".places");
  await cdp("Emulation.setTouchEmulationEnabled", { enabled: false });
  await cdp("Emulation.clearDeviceMetricsOverride");
  await has("#left .me");
});

test("the person leaves from their menu", async () => {
  await click(".me");
  await click(".menu .item", "Log out");
  await has('input[type="password"]');
});

test("nothing failed in the page, or was stopped by its security policy", () => expect(errors).toEqual([]));
