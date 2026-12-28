/** Logging in with another service in the three screens, with a Google that is not Google and a real browser. */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { URL as PAGE, createBrowser } from "../browser.js";
import { createDesktop } from "../desktop.js";
import { SECRET, createGoogle, dataWith } from "../google.js";
import { PASSWORD, createGateway, provider, until } from "../setup.js";
import { createTerminal, plain } from "../terminal.js";

const google = createGoogle();
const guri = createGateway(dataWith(google, { url: PAGE }));
const browser = createBrowser(guri);
const { cdp, isHome, login, opens, place, value, write } = browser;
const terminals = [];

guri.keys = { "google-client-secret": SECRET };
const has = (selector, text) => until(() => value(`[...document.querySelectorAll("${selector}")].some((one) => one.textContent.includes(${JSON.stringify(text)}))`), `${text} in ${selector}`);
const click = (text) => value(`[...document.querySelectorAll("button")].find((one) => one.textContent === "${text}").click()`);
/** Chooses the account, once the browser is in Google. */
async function choose() {
  await until(() => value('Boolean(document.querySelector("#choose"))'), "the page of Google");
  await value('document.querySelector("#choose").click()');
}
/** Writes in the dialog that has the keys. */
async function answer(text) {
  await cdp("Input.insertText", { text });
  await value('document.activeElement.closest("form").requestSubmit()');
}
/** As if nobody had come in yet. */
async function withoutOwner(work) {
  const { owner } = guri;
  guri.owner = () => undefined;
  try { await work(); } finally { guri.owner = owner; }
}
const linked = (person) => guri.logins.of(person, "google")?.name ?? "";

async function openTerminal(...args) {
  const terminal = createTerminal(guri);
  terminals.push(terminal);
  await terminal.start(...args);
  terminal.says = (text) => until(() => plain(terminal.output).replace(/\s+/g, " ").includes(text), () => `${text} in:\n${plain(terminal.output)}`);
  terminal.address = async () => {
    await until(() => existsSync(terminal.opened) && readFileSync(terminal.opened, "utf8"), "the browser opens");
    const address = readFileSync(terminal.opened, "utf8");
    writeFileSync(terminal.opened, "");
    return address;
  };
  return terminal;
}

beforeAll(async () => {
  guri.create("sales", "emilia");
  guri.saveAgent({ name: "helper", model: "mine", password: null });
  guri.config.defaults.bots = ["guri", "helper"];
  guri.saveConfig(guri.config);
  await browser.open();
}, 30_000);
afterAll(async () => {
  for (const { screen } of terminals) screen?.kill();
  await browser.close();
  guri.close();
  google.close();
});

test("in the page an account that nobody linked says so, and one is linked in the settings with the password", async () => {
  await has("#door button", "Log in with Google");
  await click("Log in with Google");
  await choose();
  await has("#door [role=alert]", "nobody here has linked that account");
  expect(await value("location.hash")).toBe("");

  await login();
  await value('location.hash = "#/settings/accounts"');
  await has("#page .setting", "Log in with Google");
  await value('[...document.querySelectorAll("#page .setting")].find((one) => one.textContent.includes("Log in with Google")).querySelector("button").click()');
  await has("ui-dialog-title", "Log in with Google");
  await answer("a wrong password");
  await has("ui-dialog .problem", "Wrong username or password");
  guri.sessions.waits.clear();
  await answer(PASSWORD);
  await choose();
  await has(".toasts", "emi@example.com, of Google, can log in as you now");
  await has("#page", "emi@example.com");
  expect(await value("location.hash")).toBe("#/settings/accounts");
  expect(linked("emilia")).toBe("emi@example.com");
  expect(await value("JSON.stringify(sessionStorage) + location.href")).not.toMatch(new RegExp(`${PASSWORD}|ticket|code=`));
}, 20_000);

test("then it logs in, and the accounts of the person ask for the password only once", async () => {
  await guri.connect("emilia", "mine", "token-SECRET");
  await value('location.hash = ""');
  await until(isHome, "the chat");
  await value('document.querySelector("#field").focus()');
  await write("/quit");
  await has("#door button", "Log in with Google");
  await click("Log in with Google");
  await choose();
  await until(isHome, "the chat");
  guri.unlocked.clear(); // as when the gateway opens again
  await write("#terminal");
  await opens("#terminal");
  await write("@helper hello");
  await has("ui-dialog-title", "Write your password");
  provider.answers = ["with your account"];
  await write(PASSWORD);
  await has("#thread", "with your account");
  expect(provider.requests.at(-1).account).toBe("token-SECRET");
  expect(await value('document.querySelector("ui-dialog")')).toBeNull();

  guri.unlocked.clear();
  guri.sql("UPDATE sessions SET key = ''");
  await value('location.hash = "#/settings/accounts"');
  await has("#page button", "Change");
  await click("Change");
  await has("ui-dialog-title", "Mine");
  await answer("token-OTHER");
  await has("ui-dialog-title", "Write your password");
  await answer(PASSWORD);
  await until(async () => await guri.accountOf("emilia", "mine", "helper").catch(() => "") === "token-OTHER", "the account changed");
  await value("history.back()");
  await until(() => value('location.hash.endsWith("/terminal") && (document.querySelector("#field").focus(), document.activeElement.id === "field")'), "the keys in the chat again"); // the field takes them only once the settings are gone
}, 20_000);

test("who opens an invitation chooses a password and links their account in one step", async () => {
  google.account = { sub: "3003", email: "bea@example.com" };
  const { code } = guri.sessions.invite("bea");
  await write("/quit");
  await has("#door button", "Log in with Google");
  await withoutOwner(async () => {
    await cdp("Page.navigate", { url: "about:blank" });
    await cdp("Page.navigate", { url: `${PAGE}/#invite=${code}` });
    await has("#door p", "You are the first one here");
  });
  await cdp("Page.navigate", { url: "about:blank" });
  await cdp("Page.navigate", { url: `${PAGE}/#invite=${code}` });
  await has("#door button", "Choose it and link Google");
  for (const [i, text] of ["bea", "a password of bea"].entries()) {
    await value(`document.querySelectorAll("#door input")[${i}].focus()`);
    await cdp("Input.insertText", { text });
  }
  await click("Choose it and link Google");
  await choose();
  await has(".toasts", "bea@example.com, of Google, can log in as you now");
  expect(linked("bea")).toBe("bea@example.com");
  expect(browser.errors).toEqual([]);
}, 20_000);

test("the terminal opens the browser, which comes back to it, and it links and unlinks in its settings", async () => {
  google.account = { sub: "1001", email: "emi@example.com" };
  const terminal = await openTerminal();
  await terminal.says("write /google as your username");
  google.account = { sub: "9009", email: "nobody@example.com" };
  await terminal.press("/google\r");
  await cdp("Page.navigate", { url: await terminal.address() });
  await choose();
  await terminal.says("nobody here has linked that account of Google yet");
  google.account = { sub: "1001", email: "emi@example.com" };
  await terminal.press("\r", "/google\r"); // the first Enter ends the question that waited for the address
  await cdp("Page.navigate", { url: await terminal.address() });
  await choose();
  await has("body", "go back to guri");
  await terminal.sees("#sales");
  expect(terminal.screen.exitCode).toBeNull();

  await terminal.press("/settings accounts\r");
  await terminal.sees("Settings › Accounts");
  const down = async (text) => { for (let i = 0; i < 12 && !terminal.chosen().includes(text); i++) await terminal.press("\x1b[B"); await terminal.chooses(text); };
  await down("Stop logging in with Google");
  await terminal.press("\r", "\x1b[A", "\r");
  await until(() => linked("emilia") === "");
  await terminal.sees("Your password works as always.");
  await terminal.press("\r");
  await down("Log in with Google");
  await terminal.press("\r", `${PASSWORD}\r`);
  await terminal.sees("Choose your account in the page");
  await cdp("Page.navigate", { url: await terminal.address() });
  await choose();
  await terminal.sees("can log in as you now");
  expect(linked("emilia")).toBe("emi@example.com");
}, 40_000);

test("a terminal that logged in without the password asks for it in the conversation and in the settings", async () => {
  const [terminal] = terminals;
  const lock = () => {
    guri.unlocked.clear();
    guri.sql("UPDATE sessions SET key = ''");
  };
  lock();
  await terminal.press("\x1b", "\x1b", "\x1b", "#terminal\r", "@helper again\r");
  await terminal.sees("Write your password");
  await terminal.press("a wrong one\r");
  await terminal.sees("Wrong username or password");
  guri.sessions.waits.clear();
  provider.answers = ["from the terminal"];
  await terminal.press(`${PASSWORD}\r`);
  await terminal.sees("from the terminal");
  expect(terminal.output).not.toContain(PASSWORD);

  lock();
  await terminal.press("/settings accounts\r");
  await terminal.chooses("Mine");
  await terminal.press("\r", "\r", "token-OTHER\r");
  await terminal.sees("Your password");
  await terminal.press(`${PASSWORD}\r`);
  await until(async () => await guri.accountOf("emilia", "mine", "helper").catch(() => "") === "token-OTHER");
}, 20_000);

test("a terminal whose browser is on another computer takes the address where it ended", async () => {
  const terminal = await openTerminal();
  await terminal.press("/google\r");
  const html = await (await fetch(google.choose(await terminal.address()))).text();
  const ended = html.match(/url=([^"]*)"/)[1].replace(/&#(\d+);/g, (_, code) => String.fromCharCode(code));
  await terminal.says("paste here the address where it ended");
  await terminal.press("\r", `${ended}\r`); // Enter alone goes on waiting
  await terminal.sees("#sales");

  // That browser may not reach the gateway either, and then it ends in the callback.
  const other = await openTerminal();
  await other.press("/google\r");
  const callback = google.choose(await other.address());
  await other.says("paste here the address where it ended");
  await other.press(`${callback}\r`);
  await other.sees("#sales");
}, 30_000);

test("who has an invitation links their account in the terminal too", async () => {
  google.account = { sub: "4004", email: "leo@example.com" };
  const terminal = await openTerminal();
  const { code } = guri.sessions.invite("leo");
  for (const [question, answer] of [["Username (emilia):", "leo"], ["Password:", ""], ["Invitation:", "nothing"], ["Paste only its link or its code. Username (emilia):", "leo"], ["code. Username (emilia): leo Password:", ""], ["Password: Invitation: That is not an invitation. Paste only its link or its code. Username (emilia): leo Password: Invitation:", `Come in: ${PAGE}/#invite=${code}.`], ["New password:", "a password of leo"], ["Again:", "a password of leo"], ["To log in with your account of Google too", "/google"]]) {
    await terminal.says(question);
    await terminal.press(`${answer}\r`);
  }
  await cdp("Page.navigate", { url: await terminal.address() });
  await choose();
  await terminal.sees("Message…");
  expect(linked("leo")).toBe("leo@example.com");
  expect(terminal.output).not.toContain("a password of leo");
}, 30_000);

test("the invitation of another gateway stays out of this one in the terminal", async () => {
  const terminal = await openTerminal("--url", PAGE);
  await terminal.press("leo\r", "\r", `http://other:4821/#invite=${"x".repeat(43)}\r`);
  await terminal.says("That link is for http://other:4821. Open guri with --url http://other:4821, or paste only its code.");
  await terminal.says("paste only its code. Username:");
  expect(plain(terminal.output)).not.toContain("New password");
});

test("an invitation is not taken as a username in the terminal", async () => {
  const terminal = await openTerminal("--url", PAGE);
  await terminal.press(`other:4821/#invite=${"x".repeat(43)}\r`);
  await terminal.says("That is not an invitation. Paste only its link or its code. Username:");
  for (const code of ["x".repeat(43), guri.sessions.invite("mia").code]) await terminal.press(`${PAGE}/#invite=${code}/\r`);
  await terminal.press("mia\r", "a password of mia\r", "a password of mia\r");
  await terminal.says("To log in with your account of Google too");
  expect(plain(terminal.output)).not.toMatch(/Password:|Invitation:/);
});

test("the desktop says to the first person that they choose their username", () => withoutOwner(async () => {
  const desktop = createDesktop(guri);
  await desktop.open();
  await desktop.hear({ act: ["focus", "name"] });
  await desktop.write(`${PAGE}/#invite=${guri.sessions.invite().code}`);
  await desktop.sees("You are the first one here");
}));

test("who has an invitation pastes it in the desktop, chooses a password and links their account", async () => {
  google.account = { sub: "5005", email: "ada@example.com" };
  const desktop = createDesktop(guri);
  const { press, sees, sent } = desktop;
  const { code } = guri.sessions.invite("ada");
  await desktop.open();
  await press("Log in");
  await sees("paste their link as your username");
  await desktop.hear({ act: ["focus", "name"] });
  await desktop.write(`${PAGE}/#invite=${"x".repeat(43)}`);
  await sees("Welcome to guri");
  expect(desktop.text("name")).toBe("");
  await desktop.login("a password of ada", "ada");
  await sees("that invitation is not valid anymore");
  await desktop.key("escape");
  await sees("Log in to guri");
  await desktop.write(`${PAGE}/#invite=${code}`);
  await sees("Choose it and link Google");
  await desktop.write("ada");
  await desktop.key("enter");
  await desktop.write("a password of ada");
  await press("Choose it and link Google");
  const { open } = await until(() => sent.findLast((line) => line.open), "the browser opens");
  await sees("Channels");
  await cdp("Page.navigate", { url: open });
  await choose();
  await sees("can log in as you now");
  expect(linked("ada")).toBe("ada@example.com");
  desktop.stop();
}, 20_000);

test("an invitation that is pasted again in the desktop gives fields to write in, and none changes while it checks", async () => {
  const desktop = createDesktop(guri);
  const { hear, press, sees, sent } = desktop;
  const link = `${PAGE}/#invite=${"x".repeat(43)}`;
  await desktop.open();
  await hear({ typed: "name", text: link, before: 0, n: 1 }); // over the username of the last time
  await sees("Welcome to guri");
  sent.length = 0;
  await desktop.write(link);
  expect(sent.filter((line) => line.forget || line.part === "root").map((line) => line.forget ?? Boolean(line.tree.t))).toEqual(["name", "password", false, true]);

  const { login } = desktop.app;
  const { promise, reject } = Promise.withResolvers();
  desktop.app.login = () => promise;
  await desktop.write("ada");
  await desktop.key("enter");
  await desktop.write("a password of ada");
  await press("Choose my password");
  sent.length = 0;
  await desktop.key("escape");
  await hear({ typed: "name", text: link.replaceAll("x", "y"), before: 0, n: 9 });
  expect(sent).toEqual([]);
  desktop.app.login = login;
  reject(new Error("it took too long"));
  await sees("it took too long");
  await sees("Welcome to guri");
  desktop.stop();
});

test("the invitation of another gateway stays out of this one in the desktop", async () => {
  const desktop = createDesktop(guri);
  const code = "x".repeat(43);
  await desktop.open({ url: PAGE });
  await desktop.write(`http://other:4821/#invite=${code}`);
  await desktop.sees("That link is for http://other:4821. Open guri with --url http://other:4821, or paste only its code.");
  await desktop.sees("Log in to guri");
  expect(desktop.text("name")).toBe("");
  await desktop.write(`${PAGE}/#invite=${code}`);
  await desktop.sees("Welcome to guri");
  await desktop.key("escape");
  await desktop.write(code);
  await desktop.sees("Welcome to guri");
  desktop.stop();
});

test("the desktop reads a link of an invitation with something around it, and never takes one as a username", async () => {
  const desktop = createDesktop(guri);
  const code = "x".repeat(43);
  await desktop.open({ url: PAGE });
  for (const text of [`${PAGE}/#invite=${code}/`, `${PAGE}/#invite=${code}.`, `${PAGE.toUpperCase()}/#INVITE=${code}`, `Come in: ${PAGE}/#invite=${code} See you`]) {
    await desktop.write(text);
    await desktop.sees("Welcome to guri");
    await desktop.key("escape");
    await desktop.sees("Log in to guri");
  }
  await desktop.write(`Come in: HTTP://other:4821/#invite=${code}.`);
  await desktop.sees("That link is for http://other:4821.");
  for (const text of [`${PAGE}/#invite=${code}x`, `${PAGE}/#invite=short`, `other:4821/#invite=${code}`]) {
    await desktop.key("escape");
    await desktop.write(text);
    await desktop.sees("That is not an invitation. Paste only its link or its code.");
    expect(desktop.text("name")).toBe("");
  }
  desktop.stop();
});

test("the desktop opens the browser, which comes back to it, and it links and unlinks in its settings", async () => {
  const desktop = createDesktop(guri);
  const { press, sees, sent } = desktop;
  const inBrowser = async (account) => {
    google.account = account;
    const { open } = await until(() => sent.findLast((line) => line.open), "the browser opens");
    sent.length = 0;
    await cdp("Page.navigate", { url: open });
    await choose();
  };
  const [emi, nobody] = [{ sub: "1001", email: "emi@example.com" }, { sub: "9009", email: "nobody@example.com" }];
  await desktop.open();
  await press("Log in with Google");
  await sees("Choose your account in the page");
  await inBrowser(nobody);
  await sees("nobody here has linked that account of Google yet");
  await press("Log in with Google");
  await until(() => sent.some((line) => line.open));
  sent.length = 0;
  await press("Checking your account of Google…"); // the page was closed
  await inBrowser(emi);
  await sees("sales");
  expect(sent).toContainEqual({ front: true });
  expect(desktop.secrets.kept.size).toBe(1);

  await desktop.hear({ act: ["settings"] });
  await press("section accounts");
  await press("Unlink: Stop logging in with Google");
  await press("save");
  await until(() => linked("emilia") === "");
  await press("Link: Log in with Google");
  await desktop.write(PASSWORD);
  await press("save");
  await sees("Choose your account in the page");
  await press("cancel");
  await Bun.sleep(50);
  expect(desktop.shown()).not.toContain("it was cancelled");
  sent.length = 0;
  await press("Link: Log in with Google");
  await desktop.write(PASSWORD);
  await press("save");
  await inBrowser(emi);
  await sees("can log in as you now");
  expect(linked("emilia")).toBe("emi@example.com");

  guri.unlocked.clear();
  guri.sql("UPDATE sessions SET key = ''");
  await press("Change: Mine");
  await desktop.write("token-DESKTOP");
  await press("save");
  await sees("Write your password");
  await desktop.write(PASSWORD);
  await press("save");
  await until(async () => await guri.accountOf("emilia", "mine", "helper").catch(() => "") === "token-DESKTOP");
  desktop.stop();
}, 40_000);
