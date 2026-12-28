/** A guest is not asked about the tasks that a message offers, in the page, in the window and in the terminal. */
import { afterAll, expect, setDefaultTimeout, test } from "bun:test";
import { createBrowser } from "../browser.js";
import { createDesktop } from "../desktop.js";
import { PASSWORD, createGateway, until } from "../setup.js";
import { createTerminal } from "../terminal.js";

const guri = createGateway();
const { cdp, close, has, open, press, value, write } = createBrowser(guri);
const terminal = createTerminal(guri);
const desktop = createDesktop(guri);
const channel = guri.enter("terminal", "emilia");
const TEXT = "I will send the contract", SAYS = "emilia: Send the contract";

setDefaultTimeout(60_000);
afterAll(() => {
  terminal.screen?.kill();
  desktop.stop();
  return close();
});

test("who sees Add and Dismiss as a member sees neither as a guest, in the three screens", async () => {
  guri.enter("terminal", "ana");
  const id = guri.dispatch({ channel, author: "emilia", content: { text: TEXT, quiet: true, offer: { to: "emilia", goal: "Send the contract" } } }).id;
  const onPage = () => value('document.querySelector("body").innerText');
  const inWindow = () => JSON.stringify(desktop.nodes());

  await open();
  await value('document.querySelector("#door input").focus()');
  await cdp("Input.insertText", { text: "ana" });
  await value('document.querySelector("#door input[type=password]").focus()');
  await write(PASSWORD);
  await until(() => value('Boolean(document.querySelector(".home"))'), "the page");
  await write("#terminal");
  await desktop.open();
  await desktop.login(PASSWORD, "ana");
  await desktop.press("#terminal");
  await terminal.start();
  await terminal.press("ana\r");
  await until(() => Bun.stripANSI(terminal.output).includes("Password"), "the password");
  await terminal.press(`${PASSWORD}\r`);
  await terminal.sees("#terminal");
  await terminal.press("#terminal\r");
  await has(".offer", SAYS);
  await has(".offer-act", "Add");
  await desktop.sees(SAYS);
  expect(inWindow()).toContain(`Add ${id}`);
  await terminal.sees("Add  Dismiss");

  guri.people.give("ana", "guest", "emilia");
  guri.members.add(channel, "ana", { person: "emilia", by: "emilia" });
  const last = guri.dispatch({ channel, author: "emilia", content: { text: "now she is a guest", quiet: true } }).id;
  expect(last).toBeGreaterThan(id);
  for (const [name, shown] of [["page", onPage], ["window", inWindow], ["terminal", () => terminal.shown()]]) {
    await until(async () => (await shown()).includes("now she is a guest"), `${name} as a guest`, 10_000);
    const all = await shown();
    expect(all).toContain(TEXT);
    expect(all).not.toContain("Dismiss");
    expect(all).not.toContain(SAYS);
  }
});
