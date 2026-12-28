/** An open screen, when the data of the gateway is put back from a copy. */
import { expect, setSystemTime, test } from "bun:test";
import { cpSync, rmSync } from "node:fs";
import { join } from "node:path";
import { createApp } from "../../src/ui.js";
import { SOCKET } from "../../src/server.js";
import { newFolder } from "../folders.js";
import { PASSWORD, close, createGateway, until } from "../setup.js";

const FILES = ["chat.db", "chat.db-wal", "chat.db-shm"];
const move = (from, to) => {
  for (const name of FILES) rmSync(join(to, name), { force: true });
  for (const name of FILES) cpSync(join(from, name), join(to, name), { recursive: true, force: true, errorOnExist: false, filter: (path) => Bun.file(path).size > 0 });
};

test.each([["shorter", 0], ["longer", 5]])("a screen loads all again when a copy with a %s log is put back, and goes on after a plain cut", async (_, more) => {
  let guri = createGateway();
  const { dir } = guri;
  const say = (text) => guri.dispatch({ channel: guri.channelId("terminal"), author: "ana", content: { text } });
  const reopen = (between = () => {}) => {
    guri.close();
    close(guri);
    between();
    guri = createGateway(dir);
  };
  const state = {};
  let starts = 0;
  say("kept");
  const app = createApp({ unix: join(dir, SOCKET) }, { state, quit() {} });
  app.onStartOver = () => starts++;
  await app.login({ name: "emilia", password: PASSWORD });
  const channel = guri.channelId("terminal");
  const texts = () => app.messages(channel).map(({ content }) => content.text);
  await until(() => texts().includes("kept"));
  const copy = newFolder();
  reopen(() => move(dir, copy));
  say("lost");
  await until(() => texts().includes("lost"));
  say("after the cut");
  await until(() => texts().includes("after the cut"));
  expect([texts(), starts]).toEqual([["kept", "lost", "after the cut"], 0]);

  const now = Date.now();
  reopen(() => move(copy, dir));
  setSystemTime(new Date(now + 1000));
  for (let i = 0; i < more; i++) say(`new ${i}`);
  setSystemTime();
  await until(() => starts === 1);
  await until(() => texts().includes("kept"));
  expect(texts()).toEqual(["kept", ...Array.from({ length: more }, (_, i) => `new ${i}`)]);
  await app.quit();
  guri.close();
  close(guri);
});
