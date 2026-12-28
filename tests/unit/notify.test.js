/** What a notification says, and how each terminal takes it. */
import { expect, test } from "bun:test";
import { alertOf } from "../../plugins/tui/alert.js";
import { createAlerts, sayOf } from "../../src/alerts.js";

const EVIL = { title: "ana named you in #sales", text: "a;b\x1b]0;broken\x07\x1b[2J\x9c\x9b31m\n\tnext\x7f" };

test("each terminal gets the sequence that it knows, and the others their bell", () => {
  const one = { title: "guri answered in #x", text: "9;4;1 done" };
  for (const env of [{ TERM_PROGRAM: "WezTerm" }, { TERM_PROGRAM: "WarpTerminal" }, { TERM: "foot" }]) expect(alertOf(one, env)).toBe("\x1b]777;notify;guri answered in #x;9,4,1 done\x07");
  for (const env of [{ TERM_PROGRAM: "iTerm.app" }, { TERM_PROGRAM: "ghostty" }, { LC_TERMINAL: "iTerm2" }]) expect(alertOf(one, env)).toBe("\x1b]9;guri answered in #x: 9,4,1 done\x07");
  for (const env of [{}, { TERM_PROGRAM: "Apple_Terminal" }, { TERM_PROGRAM: "iTerm.app", TMUX: "/tmp/x" }, { TERM: "tmux-256color", LC_TERMINAL: "iTerm2" }]) expect(alertOf(one, env)).toBe("\x07");
  const parts = [...alertOf(one, { TERM: "xterm-kitty" }).matchAll(/\x1b\]99;i=(guri-\d+-\d+):(d=[01]):e=1(:p=body)?;([\w+/=]*)\x1b\\/g)];
  expect(parts.map(([, , done, body, text]) => [done, body, atob(text)])).toEqual([["d=0", undefined, one.title], ["d=1", ":p=body", "9,4,1 done"]]);
  expect(parts[0][1]).toBe(parts[1][1]);
});

test("a message cannot write a sequence, or end the one of the notification", () => {
  for (const [env, start] of [[{ TERM_PROGRAM: "WezTerm" }, "\x1b]777;notify;"], [{ TERM_PROGRAM: "iTerm.app" }, "\x1b]9;"]]) {
    const written = alertOf(EVIL, env);
    expect(written.startsWith(start) && written.endsWith("\x07")).toBe(true);
    expect(written.slice(start.length, -1)).not.toMatch(/[\x00-\x1f\x7f-\x9f]/);
    expect(written.split(";")).toHaveLength(start.split(";").length + (start.includes("777") ? 1 : 0));
  }
});

test("one of a chat says what happened with it, in the same words for a person and an agent", () => {
  const says = (notify, place = "@ana/send the contract") => sayOf({ author: "ana", notify, place });
  expect(["asked", "done", "refused", "question", "time"].map((reason) => says(reason))).toEqual([
    "ana asks you: send the contract", "ana says it is done: send the contract", "ana cannot do it: send the contract", "ana needs an answer: send the contract", "It is time: send the contract",
  ]);
  expect(says("new")).toBe("ana wrote in @ana/send the contract");
});

test("one says who, where and the text, and several that came together are one", async () => {
  const told = [];
  const alerts = createAlerts({ call() {}, called: (name) => name, drawn: (text) => text, placeName: (channel) => `#${channel}`, notify: (one) => told.push(one) });
  const message = (channel, notify, text = "hello\n  there") => ({ channel, author: "guri", content: { text }, notify });
  alerts.add(message(1, undefined));
  await Bun.sleep(200);
  expect(told).toEqual([]);
  alerts.add(message(1, "answer", `hello\n  ${"x".repeat(300)}`));
  await Bun.sleep(200);
  expect(told.splice(0)).toEqual([{ channel: 1, title: "guri answered in #1", text: `hello ${"x".repeat(194)}…` }]);
  alerts.add(message(1, "answer", `a${"😀".repeat(200)}`));
  await Bun.sleep(200);
  expect(told.splice(0)[0].text.isWellFormed()).toBe(true); // half of an emoji is drawn as �
  alerts.look(4);
  for (const channel of [1, 2, 4, 1]) {
    alerts.add(message(channel, "new"));
    await Bun.sleep(5);
  }
  alerts.add(message(3, undefined));
  await Bun.sleep(200);
  expect(told).toEqual([{ channel: 1, title: "3 new messages", text: "#1, #2" }]);
});
