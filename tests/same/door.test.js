/** The same as states.test.js, for who is out: the door, an invitation, and then the accounts of a person, with a Google that is not Google. */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { URL as PAGE } from "../browser.js";
import { SECRET, createGoogle, dataWith } from "../google.js";
import { PASSWORD, addChats, createGateway } from "../setup.js";
import { LEFT, RUNS, all, click, openBoth, press, section, write } from "./both.js";

const INVITATION = `${PAGE}/#invite=${"x".repeat(43)}`;

let both;
let google;
let chats; // what the agents do, which is nothing until the last state
let answers; // what the gateway says to who logs in, when it is held

const visit = (url, button) => (page) => page.cdp("Page.navigate", { url: "about:blank" }).then(() => page.cdp("Page.navigate", { url })).then(() => page.has("#door button", button));
const say = (who, what) => [click("#door input"), all, write(who), click("#door input[type=password]"), all, write(what)];
const hold = () => {
  const { sessions } = both.guri;
  const { open } = sessions;
  answers = Promise.withResolvers();
  sessions.open = () => answers.promise.finally(() => { sessions.open = open; });
};

/** Each one goes on from the one before. */
const STATES = {
  "the door": [(page) => page.has("#door button", "Log in")],
  "the door with a name": [click("#door input"), write("emilia")],
  "the door, with a wrong password": [...say("emilia", "wrong"), press("Enter")],
  "the door while it checks": [hold, press("Enter")],
  "the door when it could not": [() => answers.reject(new Error("the disk is full"))],
  "an invitation": [visit(INVITATION, "Choose it"), async (_page, window) => { await window.hear({ act: ["focus", "name"] }); await window.key("cmd+a"); await window.write(INVITATION); await window.sees("Welcome to guri"); }],
  "an invitation that is not valid": [...say("bea", "bea's word"), press("Enter")],
  "the accounts": [visit(PAGE, "Log in"), (_page, window) => window.key("escape"), ...say("emilia", PASSWORD), press("Enter"), (page) => page.has(LEFT), section("Accounts")],
  "a link that asks for the password": [click("#page .setting button", "Link")],
  "a link with a wrong password": [write("wrong"), press("Enter")],
  "nothing needs the person": [press("Escape"), press("Escape"), () => {
    const { guri } = both;
    for (const name of ["draws", "waits"]) {
      chats[`guri/emilia/${name}`] = { agent: "guri", by: "guri", from: guri.channelId("sales"), state: name === "draws" ? "working" : "waiting", step: "", since: Date.now(), waits: [], result: "" };
      guri.dispatch({ channel: guri.channelId("sales"), author: "guri", content: { text: "opened a chat", child: guri.channelId(`guri/emilia/${name}`) } });
    }
  }, click(LEFT, "sales")],
};

describe.skipIf(!RUNS).each([["light"], ["dark"]])("in %s", (mode) => {
  beforeAll(async () => {
    google = createGoogle();
    const guri = createGateway(dataWith(google, { url: PAGE }));
    guri.keys = { "google-client-secret": SECRET };
    guri.sessions.waits.set = () => {}; // both have the same wrong password at the same time
    guri.create("sales", "emilia");
    addChats(guri, chats = {}); // before the page opens: when there is another plugin it loads again
    both = await openBoth(mode, 1440, false, guri);
  }, 30_000);
  afterAll(async () => {
    await both?.close();
    google.close();
  });

  test.each(Object.entries(STATES))("%s", async (name, steps) => {
    await both.goOnFrom(...steps);
    expect(await both.look(name)).toEqual([]);
  }, 20_000);
});
