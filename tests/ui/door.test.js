/** The door of the page: who logs in after another person in the same tab, and who was invited. */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { URL, createBrowser } from "../browser.js";
import { PASSWORD, createGateway, until } from "../setup.js";

const guri = createGateway();
const { cdp, click, close, errors, isHome, login, open, opens, press, value, write } = createBrowser(guri);

beforeAll(async () => {
  guri.create("terminal/trip", "emilia");
  await open();
  await login();
}, 60_000);

afterAll(close);

test("who logs in next in the tab does not get what the one before wrote", async () => {
  const kept = async () => JSON.parse(await value('dispatchEvent(new Event("pagehide")); sessionStorage.getItem("guri")'));
  const ways = {
    async "the session was closed while the page was away"() {
      await cdp("Page.navigate", { url: "about:blank" });
      guri.sql("DELETE FROM sessions");
      await cdp("Page.navigate", { url: URL });
    },
    async "the settings"() {
      await value('location.hash = "#/settings/profile"');
      await click("#page .setting:last-child button", "Log out");
      await click(".dialog button", "Log out");
    },
    async "/quit"() {
      await value('{ const field = document.querySelector("#field"); field.setSelectionRange(0, field.value.length); }');
      await write("/quit");
    },
  };
  for (const [way, leave] of Object.entries(ways)) {
    await value('document.querySelector("#field").focus()');
    await write("#terminal");
    await opens("#terminal");
    await write("the secret plan");
    await click(".message .text", "the secret plan");
    await click(".message:hover .edit");
    await cdp("Input.insertText", { text: " of wood" });
    await value('document.querySelector("#field").focus()');
    await cdp("Input.insertText", { text: "half a letter" });
    const { draft: written, history: [last], half: changed } = await kept();
    expect([written, last, ...Object.values(changed)]).toEqual(["half a letter", "the secret plan", { from: 1, written: "the secret plan of wood" }]);
    await leave();
    await until(() => value('Boolean(document.querySelector("#door input[type=password]"))'), "the door");
    for (const [selector, text] of [["#door input", "emilia"], ["#door input[type=password]", PASSWORD]]) {
      await value(`document.querySelector("${selector}").select()`);
      await cdp("Input.insertText", { text });
    }
    await press("Enter", "\r");
    await until(() => value('!document.querySelector("#door")'), "the chat");
    const { draft, history, half } = await kept();
    expect({ way, draft, history, half }).toEqual({ way, draft: "", history: [], half: undefined });
  }
}, 60_000);

test("who was invited chooses their password at the door", async () => {
  const { link } = await guri.call("POST /invites", { name: "carl" }, { person: "emilia" });
  expect(link).toStartWith(`${guri.url}/#invite=`);
  await write("/quit");
  await until(() => value('Boolean(document.querySelector("#door input[type=password]"))'), "the door");
  await value(`location.hash = "${link.split("#")[1]}"; location.reload()`);
  await until(() => value('document.querySelector("#door button")?.textContent === "Choose my password"'), "the door of who was invited");
  await value('document.querySelector("#door input").focus()');
  await cdp("Input.insertText", { text: "carl" });
  await value('document.querySelector("#door input[type=password]").focus()');
  await write("the password of carl");
  await until(isHome, "the chat");
  expect(await value("location.hash + location.search")).toBe("");
  expect((await guri.sessions.open({ name: "carl", password: "the password of carl" })).token).toHaveLength(43);

  for (const [password, isRight] of [["another password", false], ["the password of carl", true]]) { // the page closed before the answer came, and they open the link again
    await value("sessionStorage.clear()");
    await cdp("Page.navigate", { url: "about:blank" });
    await cdp("Page.navigate", { url: link });
    await until(() => value('document.querySelector("#door button")?.textContent === "Choose my password"'), "the door of who was invited");
    await value('document.querySelector("#door input").focus()');
    await cdp("Input.insertText", { text: "carl" });
    await value('document.querySelector("#door input[type=password]").focus()');
    await write(password);
    if (isRight) await until(isHome, "the chat");
    else await until(() => value('document.querySelector("#door .problem").textContent.includes("not valid anymore")'), "what is wrong");
  }
}, 60_000);

test("nothing failed in the page, or was stopped by its security policy", () => expect(errors).toEqual([]));
